import json
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main as service


@pytest.fixture
def artifacts(tmp_path, monkeypatch):
    artifacts = Path(service.__file__).parent / "artifacts"
    metadata = artifacts.joinpath("model_metadata.json").read_text(encoding="utf-8")
    path = tmp_path / "metadata.json"
    path.write_text(metadata, encoding="utf-8")
    monkeypatch.setattr(service, "MODEL_PATH", artifacts / "logistic_regression.joblib")
    monkeypatch.setattr(service, "METADATA_PATH", path)
    for name in ("model", "metadata", "load_error"):
        monkeypatch.setattr(service, name, getattr(service, name))
    return path, metadata


@pytest.mark.parametrize("fault", ["array", "empty_version", "unsupported_threshold"])
def test_invalid_metadata_marks_model_unavailable_and_allows_recovery(artifacts, fault):
    path, original = artifacts
    document = json.loads(original)
    if fault == "array":
        document = []
    elif fault == "empty_version":
        document["modelVersion"] = " "
    else:
        document["decision_threshold"] = 0.8

    with TestClient(service.app, raise_server_exceptions=False) as client:
        assert client.get("/health").json()["model_loaded"] is True
        path.write_text(json.dumps(document), encoding="utf-8")
        service.load_model()
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json()["model_loaded"] is False
        assert response.json()["model_version"] is None
        assert response.json()["reason"]
        assert client.post("/predict", json={"features": {}}).status_code == 503
        path.write_text(original, encoding="utf-8")
        service.load_model()
        recovered = client.get("/health").json()
        assert recovered["model_loaded"] is True
        assert recovered["model_version"] == json.loads(original)["modelVersion"]
        assert recovered["reason"] is None
