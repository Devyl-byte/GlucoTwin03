"""Verify two independent visitors through the public synthetic demo proxy."""
import argparse
import http.cookiejar
import json
import math
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://127.0.0.1:3000")
    origin = parser.parse_args().origin.rstrip("/")
    first, second = [build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar())) for _ in range(2)]

    def request(browser, path, payload=None, expected=200):
        content = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {} if content is None else {"Content-Type": "application/json", "Origin": origin}
        req = Request(origin + "/api" + path, data=content, headers=headers)
        try:
            with browser.open(req, timeout=30) as reply:
                assert reply.status == expected, (path, reply.status, expected)
                return json.load(reply)
        except HTTPError as failure:
            assert failure.code == expected, (path, failure.code, expected)
            return None

    patient = "/patients/DEMO-001"
    for browser in (first, second):
        case = request(browser, patient)
        assert case["publicDemoSession"], "This is not an isolated synthetic demo"
        assert case["prediction"]["status"] == "pending"
        assert len(case["cgmHistory"]) == 9
        assert request(browser, patient + "/readiness")["historyReady"]

    first_score = request(first, patient + "/refresh", {})
    assert first_score["status"] == "available"
    assert first_score["model_version"] == "shanghai-logistic-v1"
    assert math.isclose(first_score["model_score"], .3677653238267805, abs_tol=1e-6)
    saved = request(first, patient + "/journal")[0]
    assert saved["prospective"]
    record = "/journal/" + saved["predictionId"]
    assert request(second, patient + "/journal") == []
    request(second, record, expected=404)
    request(second, record + "/reviews", {"action": "reviewed", "note": "Synthetic session check"}, expected=404)

    replay = request(first, "/demo/patients/DEMO-001/follow-up", {"stage": "complete"})
    assert replay["accepted"] == 8
    reviewed = request(first, record + "/reviews", {"action": "reviewed", "note": "Synthetic follow-up checked"})
    assert reviewed["outcome"]["receivedSamples"] == 8
    assert reviewed["outcome"]["observedMaxMgDl"] == 161
    assert reviewed["reviewState"] == "reviewed"
    assert reviewed["inputHash"] == saved["inputHash"]
    assert reviewed["inputChanged"] is False
    assert reviewed["outcome"]["predictionMatched"] is True
    assert len(request(second, patient + "/cgm")) == 9
    assert request(second, "/worklist")[0]["reviewState"] == "awaiting_review"

    custom = {
        "description": "2 rotis with dal and a cup of curd",
        "categories": ["bread", "dairy"],
        "portionGrams": 250,
        "minutesSincePreviousMeal": 180,
    }
    result = request(first, patient + "/meal-simulations", custom)
    assert result["prediction"]["status"] == "available"
    assert request(second, patient + "/meal-simulations") == []

    start = case["currentMeal"]["baselineAt"]
    request(first, patient + "/twin/context", {"observedAt": start, "slowFraction": .5, "carbsGrams": 10})
    forecast = request(first, patient + "/twin/forecasts", {
        "origin": start,
        "scenario": {"carbsGrams": 20, "slowFraction": .5, "walkMinutes": 10},
    })
    assert forecast["result"]["status"] == "available"
    assert len(forecast["input"]["readings"]) == 9
    assert len(forecast["input"]["context"]) == 1
    assert request(second, patient + "/twin/context") == []
    assert request(second, patient + "/twin/forecasts") == []

    other_patient = "/patients/DEMO-002"
    request(second, other_patient)
    second_score = request(second, other_patient + "/refresh", {})
    assert math.isclose(second_score["model_score"], .9887812722077698, abs_tol=1e-6)
    assert request(first, other_patient + "/journal") == []
    print("Public synthetic demo verified: real inference, independent fixture histories, journal access, "
          "readings, notes, custom meals, recorded context and forecasts.")


if __name__ == "__main__":
    main()
