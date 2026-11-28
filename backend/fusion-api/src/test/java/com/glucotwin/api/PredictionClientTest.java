package com.glucotwin.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class PredictionClientTest {
    @Test
    void failedInferenceClearsAnEarlierReadyStatus() throws IOException {
        var modelReady = new AtomicBoolean(true);
        var model = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        model.createContext("/health", exchange -> reply(exchange, 200, modelReady.get()
            ? "{\"model_loaded\":true,\"model_version\":\"TEST-MODEL\"}" : "{\"model_loaded\":false}"));
        model.createContext("/predict", exchange -> reply(exchange, 503, "{}"));
        model.start();
        try {
            var client = new PredictionClient(RestClient.builder(), "http://127.0.0.1:" + model.getAddress().getPort());
            assertEquals("ready", client.health().status());
            modelReady.set(false);
            assertEquals("ready", client.health().status(), "The prior health result is still cached");
            assertThrows(RestClientException.class, () -> client.predict(Map.of()));
            assertEquals("unavailable", client.health().status());
        } finally {
            model.stop(0);
        }
    }

    private static void reply(HttpExchange exchange, int status, String json) throws IOException {
        try (exchange) {
            var body = json.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
        }
    }
}
