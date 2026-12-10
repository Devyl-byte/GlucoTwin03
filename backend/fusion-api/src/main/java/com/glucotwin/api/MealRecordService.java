package com.glucotwin.api;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.constraints.*;
import jakarta.validation.Valid;
import com.glucotwin.api.FoodCatalog.Portion;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Immutable, explicitly entered demo meals. No nutrient inference from food weight. */
@Service
public class MealRecordService {
    public record Request(@NotBlank @Size(max=80) String requestId,
        @NotBlank @Size(max=500) String description, @NotNull Instant observedAt,
        @NotNull @DecimalMin("0") @DecimalMax("200") Double carbsGrams,
        @NotNull @DecimalMin("0") @DecimalMax("1") Double slowFraction,
        @NotNull @Pattern(regexp="planned|recorded") String kind,
        @Size(max=80) String sourceSimulationId,
        @Size(min=1,max=20) List<@NotNull @Valid Portion> ingredients) {}
    private final DemoSession sessions;
    private final TwinRepository entries;
    private final MealSimulationRepository simulations;
    private final ObjectMapper mapper;
    private final FoodCatalog catalog;
    public MealRecordService(TwinRepository entries,MealSimulationRepository simulations,ObjectMapper mapper, FoodCatalog catalog, DemoSession sessions) {
        this.catalog=catalog; this.sessions=sessions;
        this.entries=entries;this.simulations=simulations;this.mapper=mapper;
    }
    JsonNode decode(String json) {
        try{return mapper.readTree(json);}catch(Exception e){throw new IllegalStateException("Invalid saved record",e);}
    }
    public List<JsonNode> list(String patientId) {
        return entries.findByPatientIdAndKindOrderByIdAsc(sessions.storageKey(patientId),"meal").stream()
            .map(r->decode(r.recordJson)).sorted(Comparator.comparing((JsonNode r)->r.path("observedAt").asText()).reversed()).toList();
    }
    public JsonNode get(String patientId,String id) {
        return list(patientId).stream().filter(r->id.equals(r.path("mealId").asText())).findFirst()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Meal not found for this patient"));
    }
    public synchronized JsonNode add(String patientId,Request request) {
        if(!Double.isFinite(request.carbsGrams())||!Double.isFinite(request.slowFraction()))throw new IllegalArgumentException("Use finite meal values");
        if(request.observedAt().getEpochSecond()%300!=0||request.observedAt().getNano()!=0)throw new IllegalArgumentException("Use a five-minute UTC meal timestamp");
        ObjectNode input=mapper.valueToTree(request);input.put("description",request.description().strip());
        if(request.ingredients()==null) input.remove("ingredients");
        var existing=list(patientId);
        for(var old:existing) {
            if(request.requestId().equals(old.path("requestId").asText())) {
                if(input.equals(old.path("request")))return old;
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Request ID already used for a different meal");
            }
            if(request.kind().equals("recorded")&&old.path("kind").asText().equals("recorded")&&Instant.parse(old.path("observedAt").asText()).equals(request.observedAt()))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"A recorded meal already exists at this timestamp");
        }
        if(existing.size()>=5000)throw new IllegalArgumentException("Demo meal record limit reached");
        JsonNode source=null;
        if(request.sourceSimulationId()!=null&&!request.sourceSimulationId().isBlank()) {
            source=simulations.findByPatientIdOrderByIdDesc(sessions.storageKey(patientId)).stream().map(r->decode(r.recordJson))
                .filter(r->request.sourceSimulationId().equals(r.path("simulationId").asText())).findFirst()
                .orElseThrow(()->new IllegalArgumentException("Meal simulation not found for this patient"));
            if(!Instant.parse(source.path("baselineAt").asText()).equals(request.observedAt())||!source.path("meal").path("description").asText().strip().equals(request.description().strip()))
                throw new IllegalArgumentException("Linked meal score must match this description and baseline timestamp");
        }
        var record=input.deepCopy();record.put("mealId",UUID.randomUUID().toString());record.put("patientId",patientId);
        if(request.ingredients()!=null) record.set("carbEstimate", mapper.valueToTree(catalog.estimate(request.ingredients(), request.carbsGrams())));
        record.put("createdAt",Instant.now().toString());record.set("request",input);
        if(source!=null){record.set("eventPrediction",source.path("prediction"));record.set("scoredMeal",source.path("meal"));}
        var row=new TwinEntry();row.patientId=sessions.storageKey(patientId);row.kind="meal";row.recordJson=record.toString();entries.saveAndFlush(row);
        return record;
    }
}
