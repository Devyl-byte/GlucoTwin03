package com.glucotwin.api;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** Recorded context and immutable simulations stay separate from meal scores. */
@RestController
@RequestMapping("/api/patients/{patientId}/twin")
public class TwinController {
    public record Scenario(@NotNull @DecimalMin("0") @DecimalMax("200") Double carbsGrams,
        @NotNull @DecimalMin("0") @DecimalMax("1") Double slowFraction,
        @NotNull @Min(0) @Max(120) Integer walkMinutes) {}
    public record ForecastRequest(@NotNull Instant origin,@NotNull @Valid Scenario scenario,@Size(max=80) String mealId) {}
    public record ContextRequest(@NotNull Instant observedAt,
        @DecimalMin("0") @DecimalMax("200") Double carbsGrams,
        @NotNull @DecimalMin("0") @DecimalMax("1") Double slowFraction,
        @DecimalMin("0") @DecimalMax("1500") Double stepsPer5Min,
        @DecimalMin("25") @DecimalMax("250") Double heartRateBpm,
        @DecimalMin("0") @DecimalMax("400") Double hrvMs,
        @DecimalMin("0") @DecimalMax("24") Double sleepHours) {}
    private final DemoPatientService demo;
    private final CgmService cgm;
    private final TwinClient client;
    private final TwinRepository entries;
    private final ObjectMapper mapper;
    private final DemoSession sessions;
    private final MealRecordService meals;
    public TwinController(DemoPatientService demo,CgmService cgm,TwinClient client,TwinRepository entries,
                          ObjectMapper mapper,DemoSession sessions,MealRecordService meals) {
        this.demo=demo;this.cgm=cgm;this.client=client;this.entries=entries;this.mapper=mapper;
        this.sessions=sessions;this.meals=meals;
    }
    private void requireKnown(String id) {
        if(!demo.isKnownPatient(id))throw new IllegalArgumentException("Unknown synthetic patient");
    }
    private JsonNode decode(TwinEntry row) {
        try{return mapper.readTree(row.recordJson);}catch(Exception e){throw new IllegalStateException("Invalid saved twin record",e);}
    }
    private void save(String id,String kind,JsonNode record) {
        var row=new TwinEntry();row.patientId=sessions.storageKey(id);row.kind=kind;row.recordJson=record.toString();entries.saveAndFlush(row);
    }
    @GetMapping("/forecasts")
    public List<JsonNode> list(@PathVariable String patientId) {
        requireKnown(patientId);
        return entries.findTop20ByPatientIdAndKindOrderByIdDesc(sessions.storageKey(patientId),"forecast").stream().map(this::decode).toList();
    }
    @GetMapping("/meals")
    public List<JsonNode> meals(@PathVariable String patientId) { requireKnown(patientId);return meals.list(patientId); }
    @PostMapping("/meals")
    public JsonNode addMeal(@PathVariable String patientId,@Valid @RequestBody MealRecordService.Request request) {
        requireKnown(patientId);return meals.add(patientId,request);
    }
    @GetMapping("/forecasts/{forecastId}")
    public JsonNode saved(@PathVariable String patientId,@PathVariable String forecastId) {
        requireKnown(patientId);
        return entries.findByPatientIdAndKindOrderByIdAsc(sessions.storageKey(patientId),"forecast").stream().map(this::decode)
            .filter(r->forecastId.equals(r.path("forecastId").asText())).findFirst()
            .orElseThrow(()->new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND,"Forecast not found for this patient"));
    }
    @GetMapping("/context")
    public List<JsonNode> context(@PathVariable String patientId) {
        requireKnown(patientId);
        return entries.findByPatientIdAndKindOrderByIdAsc(sessions.storageKey(patientId),"context").stream().map(this::decode).toList();
    }
    @PostMapping("/context")
    public synchronized JsonNode addContext(@PathVariable String patientId,@Valid @RequestBody ContextRequest request) {
        requireKnown(patientId);
        var values=Arrays.asList(request.carbsGrams(),request.stepsPer5Min(),request.heartRateBpm(),request.hrvMs(),request.sleepHours());
        if(values.stream().allMatch(Objects::isNull)||values.stream().anyMatch(v->v!=null&&!Double.isFinite(v))||!Double.isFinite(request.slowFraction()))
            throw new IllegalArgumentException("Provide at least one finite context value");
        if(request.observedAt().getEpochSecond()%300!=0||request.observedAt().getNano()!=0)
            throw new IllegalArgumentException("Use a five-minute UTC timestamp");
        var old=context(patientId);
        if(old.size()>=1000)throw new IllegalArgumentException("Context limit reached for this demo patient");
        var node=mapper.valueToTree(request);
        for(var row:old)if(Instant.parse(row.path("observedAt").asText()).equals(request.observedAt())) {
            if(row.equals(node))return row;
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,"Context already recorded at this time");
        }
        save(patientId,"context",node);return node;
    }
    @PostMapping("/forecasts")
    public JsonNode forecast(@PathVariable String patientId,@Valid @RequestBody ForecastRequest request) {
        requireKnown(patientId);
        if(request.scenario().walkMinutes()%5!=0||!Double.isFinite(request.scenario().carbsGrams())||!Double.isFinite(request.scenario().slowFraction()))
            throw new IllegalArgumentException("Use finite scenario values and five-minute walking intervals");
        var origin=request.origin();
        JsonNode meal=request.mealId()==null?null:meals.get(patientId,request.mealId());
        if(meal!=null&&(!Instant.parse(meal.path("observedAt").asText()).equals(origin)
            ||Double.compare(meal.path("carbsGrams").asDouble(),request.scenario().carbsGrams())!=0
            ||Double.compare(meal.path("slowFraction").asDouble(),request.scenario().slowFraction())!=0))
            throw new IllegalArgumentException("Linked forecast must use the saved meal timestamp, carbohydrate and absorption fraction");
        var history=cgm.readings(patientId).stream().filter(r->!r.getObservedAt().isAfter(origin)&&!r.getObservedAt().isBefore(origin.minus(Duration.ofDays(14)))).toList();
        var input=mapper.createObjectNode();input.put("patientId",patientId);input.put("origin",origin.toString());
        input.put("referenceGlucose",demo.patientNode(patientId).path("fastingPlasmaGlucoseMgDl").asDouble());
        input.put("hba1c",demo.patientNode(patientId).path("hba1cPercent").asDouble(7));
        var readings=input.putArray("readings");var seen=new HashMap<Instant,Double>();
        for(var r:history) {
            var previous = seen.putIfAbsent(r.getObservedAt(), r.getGlucoseMgDl());
            if (previous != null) {
                if (previous.doubleValue() == r.getGlucoseMgDl()) continue;
                return unavailable("Conflicting reading timestamps; resolve before forecasting.");
            }
            if(Duration.between(r.getObservedAt(),origin).toSeconds()%300!=0)return unavailable("Readings must align to a five-minute grid.");
            readings.addObject().put("observedAt",r.getObservedAt().toString()).put("glucoseMgDl",r.getGlucoseMgDl());
        }
        var context=input.putArray("context");
        var byTime=new TreeMap<Instant,ObjectNode>();
        for(var row:context(patientId)) {
            var t=Instant.parse(row.path("observedAt").asText());
            if(!t.isAfter(origin)&&!t.isBefore(origin.minus(Duration.ofDays(14))))byTime.put(t,((ObjectNode)row).deepCopy());
        }
        // Recorded meals enter historical context once. The linked origin meal is
        // added only by the scenario rollout, never also by the Kalman history.
        for(var historical:meals.list(patientId)) {
            if(!historical.path("kind").asText().equals("recorded"))continue;
            var t=Instant.parse(historical.path("observedAt").asText());
            if(t.isAfter(origin)||t.isBefore(origin.minus(Duration.ofDays(14))))continue;
            if(meal!=null&&t.equals(origin)) {
                if(!historical.path("mealId").asText().equals(request.mealId()))throw new IllegalArgumentException("Another recorded meal already exists at this origin");
                continue;
            }
            var old=byTime.computeIfAbsent(t,k->mapper.createObjectNode().put("observedAt",t.toString()));
            if(old.hasNonNull("carbsGrams")&&(Double.compare(old.path("carbsGrams").asDouble(),historical.path("carbsGrams").asDouble())!=0||Double.compare(old.path("slowFraction").asDouble(),historical.path("slowFraction").asDouble())!=0))
                throw new IllegalArgumentException("Conflicting carbohydrate context and recorded meal at "+t);
            old.set("carbsGrams",historical.path("carbsGrams"));old.set("slowFraction",historical.path("slowFraction"));
        }
        if(meal!=null&&byTime.containsKey(origin)&&byTime.get(origin).hasNonNull("carbsGrams"))throw new IllegalArgumentException("Carbohydrate context already exists at this origin; use an unlinked forecast to avoid double counting");
        byTime.values().forEach(context::add);
        input.set("scenario",mapper.valueToTree(request.scenario()));
        JsonNode result;
        try {
            result=client.forecast(input);
            if(result==null||!List.of("available","insufficient_data").contains(result.path("status").asText()))return unavailable("Twin service returned an invalid result.");
            if(result.path("status").asText().equals("available")&&!valid(result,patientId,origin))return unavailable("Twin service returned an invalid forecast.");
        }catch(Exception e){return unavailable("Twin service unavailable. No browser forecast substituted.");}
        var record=mapper.createObjectNode();record.put("forecastId",UUID.randomUUID().toString());record.put("patientId",patientId);
        var issuedAt=Instant.now();record.put("createdAt",issuedAt.toString());record.set("input",input);record.set("result",result);
        if(meal!=null){record.put("mealId",request.mealId());record.set("meal",meal);}
        record.put("prospective",cgm.readings(patientId).stream().noneMatch(r->r.getObservedAt().isAfter(origin)&&!r.getObservedAt().isAfter(origin.plusSeconds(7200))&&!r.getReceivedAt().isAfter(issuedAt)));
        save(patientId,"forecast",record);return record;
    }
    @GetMapping("/forecasts/{forecastId}/comparison")
    public JsonNode comparison(@PathVariable String patientId,@PathVariable String forecastId) {
        var record=saved(patientId,forecastId);var origin=Instant.parse(record.path("input").path("origin").asText());
        var result=record.path("result");var observations=cgm.readings(patientId);
        var latest=observations.stream().map(CgmReading::getObservedAt).max(Comparator.naturalOrder()).orElse(origin);
        boolean eligible=result.path("status").asText().equals("available")&&record.path("prospective").asBoolean(false)
            &&record.path("meal").path("kind").asText().equals("recorded")&&record.path("input").path("scenario").path("walkMinutes").asInt()==0;
        var out=mapper.createObjectNode();out.put("forecastId",forecastId);out.put("patientId",patientId);out.put("origin",origin.toString());out.put("asOf",Instant.now().toString());
        out.put("prospective",record.path("prospective").asBoolean(false));out.put("comparisonEligible",eligible);
        out.put("note",eligible?"Descriptive errors for this saved forecast only. Synthetic observations do not establish model accuracy or meal effects.":"Descriptive observation view only: error metrics require a prospective forecast linked to a recorded meal with no hypothetical walk. Older forecasts without timing evidence are not treated as prospective.");
        var nextMeal = meals.list(patientId).stream().filter(m -> m.path("kind").asText().equals("recorded"))
            .map(m -> Instant.parse(m.path("observedAt").asText())).filter(t -> t.isAfter(origin))
            .min(Comparator.naturalOrder());
        var rows=out.putArray("horizons");int matched=0;double totalError=0,totalPersistence=0;
        var prefix=record.path("input").path("readings");double persistence=prefix.isEmpty()?Double.NaN:prefix.get(prefix.size()-1).path("glucoseMgDl").asDouble();
        for(int minutes:List.of(30,60,120)) {
            var target=origin.plusSeconds(minutes*60L);var row=rows.addObject();row.put("minutes",minutes);row.put("observedAt",target.toString());
            JsonNode projected=null;for(var point:result.path("curve"))if(point.path("minutes").asInt()==minutes)projected=point;
            if(projected==null){row.putNull("projected");row.putNull("baseline");}else{row.set("projected",projected.path("scenario"));row.set("baseline",projected.path("baseline"));}
            var matching=observations.stream().filter(r->r.getObservedAt().equals(target)).toList();
            boolean conflict=matching.stream().map(CgmReading::getGlucoseMgDl).distinct().count()>1;
            row.put("status",conflict?"conflicting":matching.isEmpty()?(latest.isBefore(target)?"awaiting":"missing"):"observed");
            row.putNull("actual");row.putNull("signedError");row.putNull("absoluteError");row.putNull("persistenceError");
            var sources=row.putArray("sources");matching.forEach(r->sources.addObject().put("eventId",r.getEventId()).put("source",r.getSource()).put("receivedAt",r.getReceivedAt().toString()));
            if(!conflict&&!matching.isEmpty()) {
                double actual=matching.get(0).getGlucoseMgDl();row.put("actual",actual);
                boolean overlap = nextMeal.filter(t -> !t.isAfter(target)).isPresent();
                if (overlap) row.put("status","overlapping meal");
                if(eligible&&!overlap&&projected!=null&&Double.isFinite(persistence)) {
                    double error=projected.path("scenario").asDouble()-actual;double flatError=Math.abs(persistence-actual);
                    row.put("signedError",error);row.put("absoluteError",Math.abs(error));row.put("persistenceError",flatError);matched++;totalError+=Math.abs(error);totalPersistence+=flatError;
                }
            }
        }
        out.put("evaluatedPairs",matched);if(matched>0){out.put("mae",totalError/matched);out.put("persistenceMae",totalPersistence/matched);}else{out.putNull("mae");out.putNull("persistenceMae");}
        return out;
    }
    private boolean valid(JsonNode r,String id,Instant origin) {
        if(!id.equals(r.path("patientId").asText())||!origin.equals(Instant.parse(r.path("origin").asText()))||r.path("curve").size()!=24||r.path("state").size()!=6||r.path("modelVersion").asText().isBlank())return false;
        int i=1;
        for(var point:r.path("curve")) {
            if(point.path("minutes").asInt()!=i++*5)return false;
            for(String key:List.of("baseline","scenario","lower","upper","scenarioLower","scenarioUpper"))if(!point.path(key).isNumber()||!Double.isFinite(point.path(key).asDouble()))return false;
            if(point.path("lower").asDouble()>point.path("upper").asDouble()||point.path("scenarioLower").asDouble()>point.path("scenarioUpper").asDouble())return false;
        }
        return true;
    }
    private JsonNode unavailable(String reason) {
        return mapper.createObjectNode().put("status","unavailable").put("reason",reason);
    }
}
