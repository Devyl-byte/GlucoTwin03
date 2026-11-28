package com.glucotwin.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Semaphore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UrlPathHelper;
import org.springframework.web.server.ResponseStatusException;

/** Bounds anonymous writes and prevents shared caching of visitor-specific API responses. */
@Component
public class DemoSessionFilter extends OncePerRequestFilter {
    private static final Set<String> READ_METHODS = Set.of("GET", "HEAD", "OPTIONS");
    private final DemoSession sessions;
    private final ObjectMapper mapper;
    private final String origin;
    private final Semaphore writes;

    public DemoSessionFilter(DemoSession sessions, ObjectMapper mapper,
                             @Value("${glucotwin.public-demo.origin:}") String origin,
                             @Value("${glucotwin.public-demo.concurrent-writes:4}") int concurrentWrites) {
        if (concurrentWrites < 1) throw new IllegalArgumentException("The demo write concurrency limit must be positive");
        if (sessions.enabled() && !origin.matches("https?://[A-Za-z0-9.-]+(?::[0-9]+)?")) {
            throw new IllegalArgumentException("Set GLUCOTWIN_PUBLIC_ORIGIN to the demo's exact HTTP or HTTPS origin");
        }
        this.sessions = sessions;
        this.mapper = mapper;
        this.origin = origin;
        this.writes = new Semaphore(concurrentWrites);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !sessions.enabled() || !UrlPathHelper.defaultInstance.getPathWithinApplication(request).startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        response.setHeader("Cache-Control", "private, no-store");
        if (READ_METHODS.contains(request.getMethod())) {
            chain.doFilter(request, response);
            return;
        }
        String suppliedOrigin = request.getHeader("Origin");
        if ((suppliedOrigin != null && !origin.equals(suppliedOrigin))
                || "cross-site".equals(request.getHeader("Sec-Fetch-Site"))
                || "same-site".equals(request.getHeader("Sec-Fetch-Site"))) {
            reject(response, HttpStatus.FORBIDDEN, "Open the demo directly before making changes.");
            return;
        }
        if (!writes.tryAcquire()) {
            response.setHeader("Retry-After", "3");
            reject(response, HttpStatus.TOO_MANY_REQUESTS, "The demo is busy. Wait a few seconds and try again.");
            return;
        }
        try {
            Runnable releaseVisitor;
            try {
                releaseVisitor = sessions.reserveWrite(request);
            } catch (ResponseStatusException error) {
                reject(response, HttpStatus.valueOf(error.getStatusCode().value()), error.getReason());
                return;
            }
            try {
                chain.doFilter(request, response);
            } finally {
                releaseVisitor.run();
            }
        } finally {
            writes.release();
        }
    }

    private void reject(HttpServletResponse response, HttpStatus status, String reason) throws IOException {
        response.setStatus(status.value());
        response.setContentType("application/json");
        mapper.writeValue(response.getOutputStream(), Map.of("error", reason));
    }
}
