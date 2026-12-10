package com.glucotwin.api;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

@Service
public class CgmService {
    private final CgmReadingRepository repository;
    private final DemoPatientService demo;
    private final DemoSession sessions;
    private final Clock clock;

    public CgmService(CgmReadingRepository repository, DemoPatientService demo, DemoSession sessions, Clock clock) {
        this.repository = repository;
        this.demo = demo;
        this.sessions = sessions;
        this.clock = clock;
    }

    public CgmIngestResponse ingest(CgmEventRequest request) {
        if (!demo.isKnownPatient(request.patientId())) {
            throw new IllegalArgumentException("Unknown synthetic demo patient");
        }
        if (request.glucoseMgDl() == null || !Double.isFinite(request.glucoseMgDl()) || request.glucoseMgDl() < 40 || request.glucoseMgDl() > 500.0) {
            throw new IllegalArgumentException("glucoseMgDl must be finite and between 40 and 500");
        }
        if (request.eventId() == null || request.eventId().isBlank() || request.eventId().length() > 120
            || request.source() == null || request.source().isBlank() || request.source().length() > 80 || request.observedAt() == null) {
            throw new IllegalArgumentException("Invalid event ID, source or observation timestamp");
        }
        String eventKey = sessions.storageKey(request.eventId());
        String patientKey = sessions.storageKey(request.patientId());
        var existing = repository.findByEventId(eventKey);
        if (existing.isPresent()) return duplicate(existing.get(), request, patientKey);
        try {
            // saveAndFlush owns its transaction. A racing duplicate can roll back
            // there without poisoning an outer transaction after we return 202.
            repository.saveAndFlush(new CgmReading(eventKey, patientKey, request.observedAt(), request.glucoseMgDl(), request.source(), clock.instant()));
            return new CgmIngestResponse("accepted", request.eventId());
        } catch (DataIntegrityViolationException duplicateRace) {
            var winner = repository.findByEventId(eventKey);
            if (winner.isPresent()) return duplicate(winner.get(), request, patientKey);
            throw duplicateRace; // A different storage failure must not be reported as a duplicate.
        }
    }

    private CgmIngestResponse duplicate(CgmReading saved, CgmEventRequest request, String patientKey) {
        if (!saved.getPatientId().equals(patientKey) || !saved.getObservedAt().equals(request.observedAt())
            || Double.compare(saved.getGlucoseMgDl(), request.glucoseMgDl()) != 0 || !saved.getSource().equals(request.source())) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                "event_id_conflict: an existing event ID has different content; original reading preserved");
        }
        return new CgmIngestResponse("duplicate_ignored", request.eventId());
    }

    public List<CgmReading> readings(String patientId) {
        if (!demo.isKnownPatient(patientId)) throw new IllegalArgumentException("Unknown synthetic patient");
        var stored = repository.findByPatientIdOrderByObservedAtAsc(sessions.storageKey(patientId));
        var readings = new ArrayList<CgmReading>();
        if (sessions.enabled()) readings.addAll(demo.startingReadings(patientId));
        readings.addAll(stored);
        readings.sort(Comparator.comparing(CgmReading::getObservedAt)
            .thenComparing(CgmReading::getId, Comparator.nullsFirst(Comparator.naturalOrder())));
        return readings;
    }

    public CgmReadingView readingView(CgmReading reading) {
        return new CgmReadingView(eventId(reading), reading.getObservedAt(), reading.getGlucoseMgDl(),
            reading.getSource(), reading.getReceivedAt());
    }

    String eventId(CgmReading reading) {
        return reading.getId() == null ? reading.getEventId() : sessions.localValue(reading.getEventId());
    }
}
