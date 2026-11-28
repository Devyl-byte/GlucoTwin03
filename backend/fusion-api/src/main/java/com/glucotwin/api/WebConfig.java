package com.glucotwin.api;

import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final String[] origins;
    private final DemoSession sessions;
    private final String publicOrigin;
    public WebConfig(@Value("${CORS_ALLOWED_ORIGINS:http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5175,http://127.0.0.1:5175}") String origins,
                     DemoSession sessions, @Value("${glucotwin.public-demo.origin:}") String publicOrigin) {
        this.sessions = sessions;
        this.publicOrigin = publicOrigin;
        this.origins = java.util.Arrays.stream(origins.split(",")).map(String::trim).toArray(String[]::new);
    }
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        var api = registry.addMapping("/api/**").allowedMethods("GET", "POST", "OPTIONS");
        if (sessions.enabled()) api.allowedOrigins(publicOrigin).allowCredentials(true);
        else api.allowedOrigins(origins);
    }
}
