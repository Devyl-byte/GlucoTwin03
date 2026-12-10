package com.glucotwin.api;

import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class GlucoTwinApplication {
    @Bean
    Clock clock() { return Clock.systemUTC(); }

    public static void main(String[] args) {
        SpringApplication.run(GlucoTwinApplication.class, args);
    }
}
