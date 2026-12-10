import signal
import subprocess
import sys
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools import start_vercel_demo as launcher


def run_with_shutdown(monkeypatch, stop_after, waits):
    monkeypatch.setenv("DATABASE_URL", "postgresql://demo:demo@localhost/test")
    monkeypatch.setenv("GLUCOTWIN_PUBLIC_ORIGIN", "https://demo.example.test")
    handlers = {}
    monkeypatch.setattr(signal, "signal", lambda number, handler: handlers.update({number: handler}))
    now = [50.]
    monkeypatch.setattr(launcher.time, "monotonic", lambda: now[0])
    children = []
    def spawn(*args, **kwargs):
        child = Mock()
        child.poll.return_value = None
        children.append(child)
        def wait(timeout=None):
            assert all(proc.terminate.called for proc in children)
            if timeout is None:
                return 0
            duration = waits[children.index(child)]
            now[0] += min(timeout, duration)
            if timeout < duration:
                raise subprocess.TimeoutExpired("test-service", timeout)
            return 0
        child.wait.side_effect = wait
        if len(children) == stop_after:
            handlers[signal.SIGTERM](signal.SIGTERM, None)
        return child
    monkeypatch.setattr(subprocess, "Popen", spawn)
    assert launcher.main() == 0
    return children


def test_shutdown_during_first_spawn_skips_second_service(monkeypatch):
    children = run_with_shutdown(monkeypatch, stop_after=1, waits=[0, 0])
    assert len(children) == 1
    children[0].terminate.assert_called_once()
    children[0].wait.assert_called_once()


def test_services_share_shutdown_deadline(monkeypatch):
    first, second = run_with_shutdown(monkeypatch, stop_after=2, waits=[7, 3])
    assert first.wait.call_args.kwargs["timeout"] == 8
    assert second.wait.call_args_list[0].kwargs["timeout"] == 1
    second.kill.assert_called_once()
    assert second.wait.call_count == 2
