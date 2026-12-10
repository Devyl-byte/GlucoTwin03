import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "data/sample/demo_patient_001.json"


class PublisherDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.posts = []
        self.responses = []

        class Receiver(BaseHTTPRequestHandler):
            def do_POST(handler):
                body = handler.rfile.read(int(handler.headers["Content-Length"]))
                self.posts.append(body)
                event_id = json.loads(body)["eventId"]
                code, status, ack_id = self.responses.pop(0) if self.responses else (202, "accepted", event_id)
                if code is None:  # Lose the response after receiving the complete request.
                    return
                handler.send_response(code)
                handler.end_headers()
                handler.wfile.write(json.dumps({"eventId": ack_id, "status": status}).encode())

            def log_message(handler, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Receiver)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.url = f"http://127.0.0.1:{server.server_port}/api/cgm/events"

    def replay(self, *args, **settings):
        env = dict(os.environ, SPRING_API_URL=self.url, REPLAY_INTERVAL_SECONDS="0",
                   FIXTURE_PATHS=str(FIXTURE), SIMULATED_MEAL_TIME="2026-10-30T12:00:00Z")
        env.update(settings)
        return subprocess.run([sys.executable, "-B", str(ROOT / "cgm-publisher/app.py"), *args],
                              env=env, capture_output=True, text=True, timeout=20)

    def test_transient_service_error_retries_same_reading_then_continues(self):
        self.responses = [(503, None, None)]
        result = self.replay()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(self.posts), 10)
        self.assertEqual(self.posts[0], self.posts[1])
        self.assertEqual(len(set(self.posts)), 9)

    def test_lost_ack_retries_same_reading_and_accepts_duplicate_confirmation(self):
        self.responses = [(None, None, None), (202, "duplicate_ignored", "DEMO-001-HISTORY-01")]
        result = self.replay()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(self.posts), 10)
        self.assertEqual(self.posts[0], self.posts[1])
        self.assertIn("duplicate_ignored", result.stdout)

    def test_persistent_service_failure_stops_at_retry_limit(self):
        self.responses = [(503, None, None)] * 6
        result = self.replay()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(self.posts), 3)
        self.assertEqual(len(set(self.posts)), 1)

    def test_conflict_fails_without_retrying(self):
        self.responses = [(409, None, None)]
        result = self.replay()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("409", result.stderr)
        self.assertEqual(len(self.posts), 1)

    def test_unconfirmed_response_stops_replay(self):
        for status, ack_id in (("accepted", "another-id"), ("unknown", "DEMO-001-HISTORY-01")):
            with self.subTest(status=status, ack_id=ack_id):
                self.posts.clear()
                self.responses = [(202, status, ack_id)]
                result = self.replay()
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(len(self.posts), 1)


if __name__ == "__main__":
    unittest.main()
