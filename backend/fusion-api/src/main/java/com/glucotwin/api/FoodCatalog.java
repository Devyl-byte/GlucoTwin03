package com.glucotwin.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.constraints.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.*;

@RestController
public class FoodCatalog {
    public record Food(int id, String label, String description, double gramsPer100, String source, String url) {}
    public record Portion(@Positive int foodId, @DecimalMin("0.1") @DecimalMax("2000") double grams) {}
    private final List<Food> foods;
    FoodCatalog(ObjectMapper mapper) throws IOException {
        try (var in = new ClassPathResource("food-carbs.json").getInputStream()) {
            foods = List.of(mapper.readValue(in, Food[].class));
        }
    }
    @GetMapping("/api/foods")
    public List<Food> foods() { return foods; }

    public Map<String,Object> estimate(List<Portion> items, double entered) {
        double total = 0;
        var components = new ArrayList<Map<String,Object>>();
        for (var item : items) {
            var food = foods.stream().filter(f -> f.id() == item.foodId()).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown catalog food"));
            if (!Double.isFinite(item.grams())) throw new IllegalArgumentException("Use finite portion weights");
            double carb = item.grams() * food.gramsPer100() / 100;
            total += carb;
            components.add(Map.of("food", food, "portionGrams", item.grams(), "carbsGrams", carb));
        }
        double rounded = Math.round(total * 10) / 10.0;
        return Map.of("items", components, "estimatedGrams", rounded, "enteredGrams", entered,
            "source", Math.abs(rounded - entered) < 0.00001 ? "catalog estimate" : "edited catalog estimate");
    }
}
