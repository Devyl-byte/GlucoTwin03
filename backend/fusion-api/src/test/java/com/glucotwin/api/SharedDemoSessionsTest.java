package com.glucotwin.api;

import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:shared-demo-tests;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.flyway.enabled=true", "spring.flyway.locations=classpath:db/vercel",
    "spring.flyway.placeholders.long_text=clob",
    "spring.jpa.hibernate.ddl-auto=validate", "glucotwin.public-demo.enabled=true",
    "glucotwin.public-demo.shared-store=true", "glucotwin.public-demo.origin=https://demo.example.test",
    "server.servlet.session.cookie.secure=true", "glucotwin.public-demo.max-visitors=2",
    "glucotwin.public-demo.concurrent-writes=1"
})
@AutoConfigureMockMvc
class SharedDemoSessionsTest {
    private static final String PATIENT = "/api/patients/DEMO-001";
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;
    @Autowired SharedDemoSessions sessions;
    @Autowired JournalRepository journals;
    @MockitoBean PredictionClient model;

    @Test
    void sessionsAndWriteLimitsAreSharedAcrossInstancesAndExpiryRemovesRecords() throws Exception {
        when(model.predict(anyMap())).thenReturn(new PredictionResponse(
            "available", .368, 120, .5, false, "TEST-MODEL", List.of(), null));
        Cookie first = open();
        Cookie second = open();
        mvc.perform(get(PATIENT)).andExpect(status().isServiceUnavailable());
        mvc.perform(post(PATIENT + "/refresh").cookie(first))
            .andExpect(status().isOk()).andExpect(jsonPath("$.model_score").value(.368));
        mvc.perform(get(PATIENT + "/journal").cookie(second)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(PATIENT + "/journal").cookie(first)).andExpect(jsonPath("$.length()").value(1));

        var anotherInstance = new SharedDemoSessions(jdbc, transactions, 2, 100, 1, true);
        String firstPrefix = sessions.require(request(first)).prefix();
        assertThat(anotherInstance.require(request(first)).prefix()).isEqualTo(firstPrefix).doesNotContain(first.getValue());
        Runnable release = anotherInstance.reserveWrite(request(first));
        try {
            var busy = assertThrows(ResponseStatusException.class, () -> sessions.reserveWrite(request(second)));
            assertThat(busy.getStatusCode().value()).isEqualTo(429);
        } finally {
            release.run();
        }
        mvc.perform(post(PATIENT + "/refresh").cookie(second)).andExpect(status().isOk());

        jdbc.update("update demo_visitors set expires_at = ? where session_id = ?",
            Timestamp.from(Instant.now().minusSeconds(60)), first.getValue());
        mvc.perform(get(PATIENT).cookie(first).header("X-GlucoTwin-Demo-Session", "existing"))
            .andExpect(status().isUnauthorized());
        Cookie fresh = open();
        assertThat(fresh.getValue()).isNotEqualTo(first.getValue());
        assertThat(journals.count()).isEqualTo(1);
        mvc.perform(get(PATIENT + "/journal").cookie(fresh)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(PATIENT + "/journal").cookie(second)).andExpect(jsonPath("$.length()").value(1));
    }

    private Cookie open() throws Exception {
        Cookie cookie = mvc.perform(get(PATIENT)).andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(jsonPath("$.publicDemoSession").value(true))
            .andExpect(jsonPath("$.cgmHistory.length()").value(9))
            .andReturn().getResponse().getCookie("GLUCOTWIN_DEMO");
        assertThat(cookie).isNotNull();
        assertThat(cookie.isHttpOnly()).isTrue();
        assertThat(cookie.getSecure()).isTrue();
        assertThat(cookie.getAttribute("SameSite")).isEqualTo("Strict");
        return cookie;
    }

    private MockHttpServletRequest request(Cookie cookie) {
        var request = new MockHttpServletRequest();
        request.setCookies(cookie);
        return request;
    }
}
