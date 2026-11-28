package com.glucotwin.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import java.util.Map;

public record PatientView(
    Map<String, Object> patient,
    Map<String, Object> currentMeal,
    List<CgmReadingView> cgmHistory,
    PredictionResponse prediction,
    JournalView journal,
    @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean publicDemoSession
) {}
