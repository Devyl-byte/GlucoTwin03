package com.glucotwin.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:public-demo-tests;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=create-drop", "glucotwin.public-demo.enabled=true",
    "glucotwin.public-demo.origin=https://demo.example.test",
    "glucotwin.public-demo.max-visitors=2", "glucotwin.public-demo.writes-per-visitor=8"
})
@AutoConfigureMockMvc
class PublicDemoSessionTest {
    private static final String PATIENT = "/api/patients/DEMO-001";
    private static final String REPLAY = "/api/demo/patients/DEMO-001/follow-up";
    private static final String MEAL = PATIENT + "/meal-simulations";
    private static final String FORECAST = PATIENT + "/twin/forecasts";
    private static final String CONTEXT = PATIENT + "/twin/context";
    private static final String START = "2026-10-30T12:00:00Z";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired CgmReadingRepository readings;
    @Autowired JournalRepository journals;
    @Autowired JournalService journal;
    @Autowired JdbcTemplate database;
    @Autowired ReviewRepository reviews;
    @Autowired MealSimulationRepository meals;
    @Autowired TwinRepository twins;
    @MockitoBean PredictionClient model;
    @MockitoBean TwinClient twin;

    @Test
    void eachVisitorHasIndependentSyntheticDataAndExpiredRecordsAreRemoved() throws Exception {
        when(model.predict(anyMap())).thenReturn(new PredictionResponse(
            "available", .368, 120, .5, false, "TEST-MODEL", List.of(), null));
        when(twin.forecast(any())).thenReturn(mapper.createObjectNode().put("status", "insufficient_data"));
        mvc.perform(post(PATIENT + "/refresh")).andExpect(status().isUnauthorized());

        var first = open();
        var second = open();
        mvc.perform(get(PATIENT)).andExpect(status().isServiceUnavailable());
        mvc.perform(get(PATIENT + "/readiness").session(first))
            .andExpect(jsonPath("$.receivedExpectedSamples").value(9));

        mvc.perform(post(PATIENT + "/refresh").session(first).header("Origin", "https://other.example.test"))
            .andExpect(status().isForbidden());
        mvc.perform(post(PATIENT + "/refresh").session(first).header("Origin", "https://demo.example.test"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.model_score").value(.368));
        var response = mvc.perform(get(PATIENT + "/journal").session(first))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].prospective").value(true))
            .andReturn().getResponse();
        String id = mapper.readTree(response.getContentAsByteArray()).get(0).path("predictionId").asText();
        String record = "/api/journal/" + id;

        // Earlier releases stamped built-in observations when each API instance booted.
        var legacy = journals.findAll().getFirst();
        var snapshot = (ObjectNode) mapper.readTree(legacy.snapshotJson);
        for (var reading : snapshot.path("cgmHistory")) {
            ((ObjectNode) reading).put("receivedAt", "2025-01-01T00:00:00Z");
        }
        legacy.snapshotJson = mapper.writeValueAsString(snapshot);
        var input = snapshot.deepCopy();
        input.remove("prediction");
        legacy.inputHash = journal.hash(input);
        database.update("UPDATE prediction_journal SET snapshot_json = ?, input_hash = ? WHERE prediction_id = ?",
            legacy.snapshotJson, legacy.inputHash, id);
        mvc.perform(get(record).session(first))
            .andExpect(jsonPath("$.inputChanged").value(false))
            .andExpect(jsonPath("$.inputHash").value(legacy.inputHash))
            .andExpect(jsonPath("$.snapshot.cgmHistory[0].receivedAt").value("2025-01-01T00:00:00Z"));

        mvc.perform(get(PATIENT + "/journal").session(second)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(record).session(second)).andExpect(status().isNotFound());
        mvc.perform(post(record + "/reviews").session(second).contentType("application/json")
                .content("{\"action\":\"reviewed\",\"note\":\"Synthetic cross-session check\"}"))
            .andExpect(status().isNotFound());
        mvc.perform(post(REPLAY).session(first).contentType("application/json").content("{\"stage\":\"complete\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(8));
        mvc.perform(get(record).session(first)).andExpect(jsonPath("$.outcome.predictionMatched").value(true));
        mvc.perform(get(PATIENT + "/cgm").session(first)).andExpect(jsonPath("$.length()").value(17));
        mvc.perform(get(PATIENT + "/cgm").session(second)).andExpect(jsonPath("$.length()").value(9));
        mvc.perform(post(record + "/reviews").session(first).contentType("application/json")
                .content("{\"action\":\"reviewed\",\"note\":\"Checked fictional follow-up\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.reviewState").value("reviewed"))
            .andExpect(jsonPath("$.patientId").value("DEMO-001"));

        mvc.perform(post(MEAL).session(first).contentType("application/json").content(
                "{\"description\":\"Rice\",\"categories\":[\"rice\"],\"portionGrams\":100,\"minutesSincePreviousMeal\":240}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.patientId").value("DEMO-001"));
        mvc.perform(get(MEAL).session(second)).andExpect(jsonPath("$.length()").value(0));

        mvc.perform(post(CONTEXT).session(first).contentType("application/json")
                .content(mapper.writeValueAsString(Map.of("observedAt", START, "slowFraction", .5, "carbsGrams", 10))))
            .andExpect(status().isOk());
        mvc.perform(post(FORECAST).session(first).contentType("application/json").content(mapper.writeValueAsString(
                Map.of("origin", START, "scenario", Map.of("carbsGrams", 10, "slowFraction", .5, "walkMinutes", 0)))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.input.context.length()").value(1));
        mvc.perform(get(CONTEXT).session(second)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(FORECAST).session(second)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/worklist").session(second))
            .andExpect(jsonPath("$[0].prediction.status").value("pending"));

        mvc.perform(post("/api/cgm/events").session(first).contentType("application/json")
                .content(mapper.writeValueAsString(new CgmEventRequest("DEMO-001", "synthetic-test", java.time.Instant.parse(START), 142., "test"))))
            .andExpect(status().isNotFound());
        mvc.perform(post(PATIENT + "/refresh").session(first)).andExpect(status().isOk());
        mvc.perform(post(PATIENT + "/refresh").session(first)).andExpect(status().isTooManyRequests());
        mvc.perform(post(PATIENT + "/refresh").session(second)).andExpect(status().isOk());

        first.invalidate();
        assertEquals(1, journals.count());
        assertEquals(0, reviews.count());
        assertEquals(0, meals.count());
        assertEquals(0, twins.count());
        assertEquals(0, readings.count());
        var fresh = open();
        mvc.perform(get(PATIENT + "/journal").session(fresh)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(PATIENT + "/journal").session(second)).andExpect(jsonPath("$.length()").value(1));
        fresh.invalidate();
        second.invalidate();
    }

    private MockHttpSession open() throws Exception {
        return (MockHttpSession) mvc.perform(get(PATIENT))
            .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(jsonPath("$.publicDemoSession").value(true))
            .andExpect(jsonPath("$.cgmHistory.length()").value(9))
            .andReturn().getRequest().getSession(false);
    }
}
