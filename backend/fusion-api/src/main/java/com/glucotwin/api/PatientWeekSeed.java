package com.glucotwin.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.ArrayList;

@Component
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name="glucotwin.public-demo.enabled", havingValue="false", matchIfMissing=true)
public class PatientWeekSeed implements ApplicationRunner {
    private final ObjectMapper mapper;
    private final CgmReadingRepository readings;
    private final MealRecordService meals;
    public PatientWeekSeed(ObjectMapper mapper, CgmReadingRepository readings, MealRecordService meals) {
        this.mapper=mapper; this.readings=readings; this.meals=meals;
    }
    @Override @Transactional
    public void run(ApplicationArguments args) throws Exception {
        if (readings.findByEventId("WEEK-001-replay-0").isPresent()) return;
        try (var in = new ClassPathResource("patient-week.json").getInputStream()) {
            var fixture=mapper.readTree(in);
            var start=Instant.parse(fixture.required("start").asText());
            var batch=new ArrayList<CgmReading>();
            for (var value : fixture.required("glucose")) {
                int index=batch.size();
                batch.add(new CgmReading("WEEK-001-replay-"+index,"WEEK-001",start.plusSeconds(300L*index),
                    value.asDouble(),"synthetic-week-replay"));
            }
            readings.saveAll(batch);
            for (var meal : fixture.required("meals")) {
                var at=Instant.parse(meal.required("at").asText());
                meals.add("WEEK-001",new MealRecordService.Request("week-"+at,meal.required("description").asText(),
                    at,meal.required("grams").asDouble(),0.5,"recorded",null,null));
            }
        }
    }
}
