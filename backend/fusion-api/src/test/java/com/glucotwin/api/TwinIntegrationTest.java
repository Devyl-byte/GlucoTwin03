package com.glucotwin.api;
import com.fasterxml.jackson.databind.*;
import java.time.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:twin-tests;DB_CLOSE_DELAY=-1","spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
class TwinIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired CgmService cgm;
    @Autowired CgmReadingRepository readings;
    @Autowired TwinRepository entries;
    @Autowired DemoPatientService demo;
    @MockitoBean TwinClient client;
    final String base="/api/patients/DEMO-001/twin";
    String body(){return "{\"origin\":\""+demo.baselineAt()+"\",\"scenario\":{\"carbsGrams\":30,\"slowFraction\":0.5,\"walkMinutes\":20}}";}
    @BeforeEach void setup(){
        entries.deleteAll();readings.deleteAll();reset(client);
        cgm.ingest(new CgmEventRequest("DEMO-001","twin-before",demo.baselineAt().minusSeconds(900),136.,"test"));
        cgm.ingest(new CgmEventRequest("DEMO-001","twin-origin",demo.baselineAt(),142.,"test"));
        cgm.ingest(new CgmEventRequest("DEMO-001","twin-future",demo.baselineAt().plusSeconds(900),400.,"test"));
        when(client.forecast(any())).thenAnswer(call->{
            JsonNode input=call.getArgument(0);
            var out=mapper.createObjectNode();out.put("status","available");out.put("patientId",input.path("patientId").asText());out.put("origin",input.path("origin").asText());out.put("modelVersion","TEST");
            var state=out.putArray("state");for(int i=0;i<6;i++)state.add(0);
            var curve=out.putArray("curve");for(int i=1;i<=24;i++)curve.addObject().put("minutes",i*5).put("baseline",140).put("scenario",150).put("lower",120).put("upper",160).put("scenarioLower",130).put("scenarioUpper",170);
            return out;
        });
    }
    @Test void prefixOnlyPersistenceAndPatientIsolation() throws Exception {
        var response=mvc.perform(post(base+"/forecasts").contentType("application/json").content(body())).andExpect(status().isOk()).andReturn().getResponse();
        var record=mapper.readTree(response.getContentAsString());
        assertEquals(2,record.path("input").path("readings").size());
        assertEquals(30,record.path("input").path("scenario").path("carbsGrams").asInt());
        mvc.perform(get(base+"/forecasts")).andExpect(jsonPath("$[0].forecastId").value(record.path("forecastId").asText()));
        mvc.perform(get(base.replace("DEMO-001","DEMO-002")+"/forecasts")).andExpect(jsonPath("$.length()").value(0));
        assertEquals(3,readings.count());assertEquals(1,entries.count());
    }
    @Test void contextIsIdempotentAndFutureContextExcluded() throws Exception {
        String context="{\"observedAt\":\""+demo.baselineAt().plusSeconds(900)+"\",\"carbsGrams\":40,\"slowFraction\":0.5}";
        for(int i=0;i<2;i++)mvc.perform(post(base+"/context").contentType("application/json").content(context)).andExpect(status().isOk());
        assertEquals(1,entries.count());
        mvc.perform(post(base+"/context").contentType("application/json").content(context.replace(":40",":50"))).andExpect(status().isConflict());
        mvc.perform(post(base+"/forecasts").contentType("application/json").content(body())).andExpect(jsonPath("$.input.context.length()").value(0));
    }
    @Test void rejectsUnknownInvalidAndUnreachable() throws Exception {
        mvc.perform(post(base.replace("DEMO-001","UNKNOWN")+"/forecasts").contentType("application/json").content(body())).andExpect(status().isBadRequest());
        mvc.perform(post(base+"/forecasts").contentType("application/json").content(body().replace("\"walkMinutes\":20","\"walkMinutes\":7"))).andExpect(status().isBadRequest());
        verify(client,never()).forecast(any());
        doThrow(new RuntimeException("offline")).when(client).forecast(any());
        mvc.perform(post(base+"/forecasts").contentType("application/json").content(body())).andExpect(jsonPath("$.status").value("unavailable"));
        assertEquals(0,entries.count());
    }
    @Test void rejectsMalformedModelOutputBeforeSave() throws Exception {
        doReturn(mapper.readTree("{\"status\":\"available\",\"patientId\":\"OTHER\"}")).when(client).forecast(any());
        mvc.perform(post(base+"/forecasts").contentType("application/json").content(body())).andExpect(jsonPath("$.status").value("unavailable"));
        assertEquals(0,entries.count());
    }
    JsonNode addMeal(String kind,String key,Instant time,double carbs) throws Exception {
        var input=mapper.createObjectNode().put("requestId",key).put("description","Synthetic lunch").put("observedAt",time.toString()).put("carbsGrams",carbs).put("slowFraction",0.5).put("kind",kind);
        return mapper.readTree(mvc.perform(post(base+"/meals").contentType("application/json").content(input.toString())).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }
    String linked(JsonNode meal) throws Exception {var input=(com.fasterxml.jackson.databind.node.ObjectNode)mapper.readTree(body());input.put("mealId",meal.path("mealId").asText());((com.fasterxml.jackson.databind.node.ObjectNode)input.path("scenario")).put("walkMinutes",0);return input.toString();}
    JsonNode run(String input) throws Exception {return mapper.readTree(mvc.perform(post(base+"/forecasts").contentType("application/json").content(input)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());}
    JsonNode compare(JsonNode forecast) throws Exception {return mapper.readTree(mvc.perform(get(base+"/forecasts/"+forecast.path("forecastId").asText()+"/comparison")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());}
    @Test void mealsAreIdempotentPatientScopedAndBoundToExactForecastInputs() throws Exception {
        var meal=addMeal("recorded","one",demo.baselineAt(),30);
        assertEquals(meal,addMeal("recorded","one",demo.baselineAt(),30));assertEquals(1,entries.count());
        var input=(com.fasterxml.jackson.databind.node.ObjectNode)meal.path("request").deepCopy();input.put("carbsGrams",31);
        mvc.perform(post(base+"/meals").contentType("application/json").content(input.toString())).andExpect(status().isConflict());
        mvc.perform(post(base.replace("DEMO-001","DEMO-002")+"/forecasts").contentType("application/json").content(linked(meal))).andExpect(status().isNotFound());
        mvc.perform(post(base+"/forecasts").contentType("application/json").content(linked(meal).replace("\"carbsGrams\":30","\"carbsGrams\":40"))).andExpect(status().isBadRequest());
        var forecast=run(linked(meal));assertEquals(meal,forecast.path("meal"));assertEquals(0,forecast.path("input").path("context").size());
        mvc.perform(get(base.replace("DEMO-001","DEMO-002")+"/forecasts/"+forecast.path("forecastId").asText()+"/comparison")).andExpect(status().isNotFound());
    }
    @Test void identicalInputSamplesCoalesceAndSecondMealOnlyExcludesLaterHorizons() throws Exception {
        readings.findAll().stream().filter(r->r.getObservedAt().isAfter(demo.baselineAt())).forEach(readings::delete);
        cgm.ingest(new CgmEventRequest("DEMO-001","same-baseline",demo.baselineAt(),142.,"other"));
        var forecast=run(linked(addMeal("recorded","first",demo.baselineAt(),30)));
        assertEquals(2,forecast.path("input").path("readings").size());
        addMeal("recorded","snack",demo.baselineAt().plusSeconds(2700),15);
        for(int minute:java.util.List.of(30,60,120))
            cgm.ingest(new CgmEventRequest("DEMO-001","target-"+minute,demo.baselineAt().plusSeconds(minute*60L),152.,"test"));
        var result=compare(forecast);
        assertEquals(1,result.path("evaluatedPairs").asInt());
        assertEquals("overlapping meal",result.path("horizons").get(1).path("status").asText());
        assertTrue(result.path("horizons").get(2).path("absoluteError").isNull());
        assertEquals(152,result.path("horizons").get(2).path("actual").asDouble());
    }
    @Test void recordedHistoricalMealsEnterContextOnceAndPlannedMealsDoNot() throws Exception {
        addMeal("recorded","history",demo.baselineAt().minusSeconds(900),20);
        addMeal("planned","planned",demo.baselineAt().minusSeconds(600),50);
        addMeal("recorded","future-meal",demo.baselineAt().plusSeconds(900),50);
        var meal=addMeal("recorded","now",demo.baselineAt(),30);
        var forecast=run(linked(meal));assertEquals(1,forecast.path("input").path("context").size());
        assertEquals(20,forecast.path("input").path("context").get(0).path("carbsGrams").asInt());
        assertEquals(30,forecast.path("input").path("scenario").path("carbsGrams").asInt());
    }
    @Test void prospectiveComparisonUsesExactLaterSamplesAndPreservesFrozenForecast() throws Exception {
        readings.findAll().stream().filter(r->r.getObservedAt().isAfter(demo.baselineAt())).forEach(readings::delete);
        var meal=addMeal("recorded","prospective",demo.baselineAt(),30);var forecast=run(linked(meal));
        assertTrue(forecast.path("prospective").asBoolean());assertTrue(compare(forecast).path("mae").isNull());
        cgm.ingest(new CgmEventRequest("DEMO-001","after-30",demo.baselineAt().plusSeconds(1800),160.,"synthetic-test"));
        cgm.ingest(new CgmEventRequest("DEMO-001","after-65",demo.baselineAt().plusSeconds(3900),200.,"synthetic-test"));
        var comparison=compare(forecast);assertEquals(1,comparison.path("evaluatedPairs").asInt());assertEquals(10,comparison.path("mae").asDouble());assertEquals(18,comparison.path("persistenceMae").asDouble());
        assertEquals("missing",comparison.path("horizons").get(1).path("status").asText());assertTrue(comparison.path("horizons").get(1).path("actual").isNull());
        assertEquals("awaiting",comparison.path("horizons").get(2).path("status").asText());
        var stored=mapper.readTree(mvc.perform(get(base+"/forecasts/"+forecast.path("forecastId").asText())).andReturn().getResponse().getContentAsString());assertEquals(forecast,stored);
        cgm.ingest(new CgmEventRequest("DEMO-001","conflict-30",demo.baselineAt().plusSeconds(1800),170.,"synthetic-test"));
        comparison=compare(forecast);assertEquals("conflicting",comparison.path("horizons").get(0).path("status").asText());assertTrue(comparison.path("mae").isNull());
    }
    @Test void retrospectiveAndHypotheticalComparisonsDoNotClaimForecastErrorEvidence() throws Exception {
        var meal=addMeal("recorded","retrospective",demo.baselineAt(),30);var forecast=run(linked(meal));
        assertFalse(forecast.path("prospective").asBoolean());assertFalse(compare(forecast).path("comparisonEligible").asBoolean());
        readings.findAll().stream().filter(r->r.getObservedAt().isAfter(demo.baselineAt())).forEach(readings::delete);
        forecast=run(body());assertTrue(forecast.path("prospective").asBoolean());assertFalse(compare(forecast).path("comparisonEligible").asBoolean());
    }
}
