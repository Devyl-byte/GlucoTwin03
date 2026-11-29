package com.glucotwin.api;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** One session namespace and set of write limits shared by all demo instances. */
@Component
@ConditionalOnProperty(name = "glucotwin.public-demo.shared-store", havingValue = "true")
class SharedDemoSessions {
    private static final Logger LOG = LoggerFactory.getLogger(SharedDemoSessions.class);
    private static final String COOKIE = "GLUCOTWIN_DEMO";
    private static final String VISITOR = SharedDemoSessions.class.getName();
    private static final Duration IDLE_TIMEOUT = Duration.ofMinutes(30);
    private static final Duration WRITE_TIMEOUT = Duration.ofMinutes(3);
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final int maxVisitors;
    private final int writeBudget;
    private final int maxConcurrentWrites;
    private final boolean secureCookie;

    record Visitor(String sessionId, String prefix, Instant expiresAt) {}

    SharedDemoSessions(JdbcTemplate jdbc, TransactionTemplate transactions,
        @Value("${glucotwin.public-demo.max-visitors:64}") int maxVisitors,
        @Value("${glucotwin.public-demo.writes-per-visitor:100}") int writeBudget,
        @Value("${glucotwin.public-demo.concurrent-writes:4}") int maxConcurrentWrites,
        @Value("${server.servlet.session.cookie.secure:false}") boolean secureCookie) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.maxVisitors = maxVisitors;
        this.writeBudget = writeBudget;
        this.maxConcurrentWrites = maxConcurrentWrites;
        this.secureCookie = secureCookie;
    }

    void open(HttpServletRequest request, HttpServletResponse response) {
        Visitor visitor = fromCookie(request);
        if (visitor == null) {
            if ("existing".equals(request.getHeader("X-GlucoTwin-Demo-Session"))) throw missingSession();
            visitor = admit();
            var cookie = ResponseCookie.from(COOKIE, visitor.sessionId()).httpOnly(true)
                .secure(secureCookie).sameSite("Strict").path("/").build();
            response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        }
        request.setAttribute(VISITOR, visitor);
    }

    Visitor require(HttpServletRequest request) {
        if (request.getAttribute(VISITOR) instanceof Visitor existing) return existing;
        Visitor visitor = fromCookie(request);
        if (visitor == null) throw missingSession();
        request.setAttribute(VISITOR, visitor);
        return visitor;
    }

    private Visitor fromCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        for (Cookie cookie : cookies) {
            if (!COOKIE.equals(cookie.getName()) || !cookie.getValue().matches("[0-9a-f-]{36}")) continue;
            Instant now = Instant.now();
            var rows = jdbc.query("select session_id, storage_prefix, expires_at from demo_visitors "
                    + "where session_id = ? and expires_at > ?",
                (row, index) -> new Visitor(row.getString(1), row.getString(2), row.getTimestamp(3).toInstant()),
                cookie.getValue(), at(now));
            if (rows.isEmpty()) return null;
            Visitor visitor = rows.getFirst();
            // Batch lease extensions while the dashboard is polling.
            Instant next = now.plus(IDLE_TIMEOUT);
            if (visitor.expiresAt().isBefore(next.minus(Duration.ofMinutes(1)))) {
                jdbc.update("update demo_visitors set expires_at = ? where session_id = ? and expires_at < ?",
                    at(next), visitor.sessionId(), at(next));
            }
            return visitor;
        }
        return null;
    }

    private Visitor admit() {
        Visitor visitor = transactions.execute(status -> {
            lockAdmission();
            Instant now = Instant.now();
            var expired = jdbc.query("select session_id, storage_prefix from demo_visitors "
                    + "where expires_at <= ? and (write_until is null or write_until <= ?) for update",
                (row, index) -> new Visitor(row.getString(1), row.getString(2), now), at(now), at(now));
            for (Visitor old : expired) {
                DemoSession.purgeRecords(jdbc, old.prefix());
                jdbc.update("delete from demo_visitors where session_id = ?", old.sessionId());
            }
            if (jdbc.queryForObject("select count(*) from demo_visitors", Integer.class) >= maxVisitors) return null;
            var created = new Visitor(UUID.randomUUID().toString(), UUID.randomUUID() + ":", now.plus(IDLE_TIMEOUT));
            jdbc.update("insert into demo_visitors (session_id, storage_prefix, expires_at, remaining_writes) "
                + "values (?, ?, ?, ?)", created.sessionId(), created.prefix(), at(created.expiresAt()), writeBudget);
            return created;
        });
        if (visitor == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "The demo is full. Try again later.");
        return visitor;
    }

    Runnable reserveWrite(HttpServletRequest request) {
        Visitor visitor = require(request);
        String lease = UUID.randomUUID().toString();
        transactions.executeWithoutResult(status -> {
            lockAdmission();
            Instant now = Instant.now();
            if (jdbc.queryForObject("select count(*) from demo_visitors where write_until > ?", Integer.class, at(now))
                    >= maxConcurrentWrites) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "The demo is busy. Wait a few seconds and try again.");
            }
            int changed = jdbc.update("update demo_visitors set remaining_writes = remaining_writes - 1,"
                    + " write_token = ?, write_until = ?, expires_at = ? where session_id = ?"
                    + " and expires_at > ? and remaining_writes > 0 and (write_until is null or write_until <= ?)",
                lease, at(now.plus(WRITE_TIMEOUT)), at(now.plus(IDLE_TIMEOUT)), visitor.sessionId(), at(now), at(now));
            if (changed == 1) return;
            var budgets = jdbc.queryForList("select remaining_writes from demo_visitors where session_id = ? and expires_at > ?",
                Integer.class, visitor.sessionId(), at(now));
            if (budgets.isEmpty()) throw missingSession();
            String reason = budgets.getFirst() == 0
                ? "This demo session has reached its action limit. Open a new private window to begin again."
                : "Finish the current demo action first.";
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, reason);
        });
        return () -> {
            try {
                jdbc.update("update demo_visitors set write_token = null, write_until = null "
                    + "where session_id = ? and write_token = ?", visitor.sessionId(), lease);
            } catch (RuntimeException error) {
                LOG.warn("Could not release the synthetic demo write lease. The lease will expire.");
            }
        };
    }

    private void lockAdmission() {
        jdbc.queryForObject("select id from demo_visitor_gate where id = 1 for update", Integer.class);
    }

    private static Timestamp at(Instant value) {
        return Timestamp.from(value);
    }

    private static ResponseStatusException missingSession() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Open Patient workspace to start a demo session.");
    }
}
