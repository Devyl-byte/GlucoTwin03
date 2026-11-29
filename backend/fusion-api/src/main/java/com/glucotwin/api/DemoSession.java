package com.glucotwin.api;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSessionBindingEvent;
import jakarta.servlet.http.HttpSessionBindingListener;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;

/** Anonymous synthetic workspaces. The browser never chooses a storage key. */
@Component
public class DemoSession {
    private static final Logger LOG = LoggerFactory.getLogger(DemoSession.class);
    private static final String VISITOR = DemoSession.class.getName();
    private final boolean enabled;
    private final int writeBudget;
    private final Semaphore visitors;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final SharedDemoSessions shared;

    public DemoSession(@Value("${glucotwin.public-demo.enabled:false}") boolean enabled,
                       @Value("${glucotwin.public-demo.max-visitors:64}") int maxVisitors,
                       @Value("${glucotwin.public-demo.writes-per-visitor:100}") int writeBudget,
                       JdbcTemplate jdbc, TransactionTemplate transactions, ObjectProvider<SharedDemoSessions> shared) {
        if (maxVisitors < 1 || writeBudget < 1) {
            throw new IllegalArgumentException("Public demo limits must be positive");
        }
        this.enabled = enabled;
        this.writeBudget = writeBudget;
        this.visitors = new Semaphore(maxVisitors);
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.shared = shared.getIfAvailable();
    }

    public boolean enabled() { return enabled; }

    // Only a successful lookup of a known case can begin a visitor workspace.
    public void open(HttpServletRequest request, HttpServletResponse response) {
        if (!enabled) return;
        if (shared != null) {
            shared.open(request, response);
            return;
        }
        if ("existing".equals(request.getHeader("X-GlucoTwin-Demo-Session"))) {
            requireVisitor(request);
            return;
        }
        var session = request.getSession(true);
        synchronized (session) {
            if (session.getAttribute(VISITOR) != null) return;
            if (!visitors.tryAcquire()) {
                session.invalidate();
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "The demo is full. Try again later.");
            }
            try {
                session.setAttribute(VISITOR, new Visitor());
            } catch (RuntimeException failure) {
                visitors.release();
                throw failure;
            }
        }
    }

    public String storageKey(String value) {
        return enabled ? currentPrefix() + value : value;
    }

    public String localValue(String key) {
        if (!enabled) return key;
        String prefix = currentPrefix();
        return key.startsWith(prefix) ? key.substring(prefix.length()) : null;
    }

    Runnable reserveWrite(HttpServletRequest request) {
        if (shared != null) return shared.reserveWrite(request);
        var visitor = requireVisitor(request);
        if (!visitor.action.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Finish the current demo action first.");
        }
        if (visitor.remainingWrites == 0) {
            visitor.action.release();
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "This demo session has reached its action limit. Open a new private window to begin again.");
        }
        visitor.remainingWrites--;
        return visitor.action::release;
    }

    private String currentPrefix() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes request) {
            return shared != null ? shared.require(request.getRequest()).prefix() : requireVisitor(request.getRequest()).prefix;
        }
        throw new IllegalStateException("Public demo storage requires a visitor request");
    }

    private Visitor requireVisitor(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null && session.getAttribute(VISITOR) instanceof Visitor visitor) return visitor;
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Open Patient workspace to start a demo session.");
    }

    static void purgeRecords(JdbcTemplate jdbc, String prefix) {
        String scope = prefix + "%";
        jdbc.update("delete from journal_reviews where prediction_id in "
            + "(select prediction_id from prediction_journal where patient_id like ?)", scope);
        jdbc.update("delete from prediction_journal where patient_id like ?", scope);
        jdbc.update("delete from cgm_readings where patient_id like ?", scope);
        jdbc.update("delete from meal_simulations where patient_id like ?", scope);
        jdbc.update("delete from twin_entries where patient_id like ?", scope);
    }

    private class Visitor implements HttpSessionBindingListener {
        private final String prefix = UUID.randomUUID() + ":";
        private int remainingWrites = writeBudget;
        private final Semaphore action = new Semaphore(1);

        @Override
        public void valueUnbound(HttpSessionBindingEvent event) {
            try {
                transactions.executeWithoutResult(status -> purgeRecords(jdbc, prefix));
            } catch (RuntimeException failure) {
                LOG.warn("Could not remove an expired synthetic demo workspace", failure);
            } finally {
                visitors.release();
            }
        }
    }
}
