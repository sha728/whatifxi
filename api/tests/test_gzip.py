"""Big answers go out compressed, so the API stays inside Render's free bandwidth."""

from fastapi.testclient import TestClient

from gully_api.main import app

_PATH = "/api/v1/_test_big_answer"


@app.get(_PATH, include_in_schema=False)
def _big() -> dict:
    return {"rows": [{"player": f"p{i}", "runs": i, "average": 41.5} for i in range(2000)]}


def test_big_answer_is_gzipped():
    r = TestClient(app).get(_PATH, headers={"accept-encoding": "gzip"})
    assert r.status_code == 200
    assert r.headers["content-encoding"] == "gzip"
    assert len(r.json()["rows"]) == 2000          # the client undoes it


def test_small_answer_is_sent_plain():
    r = TestClient(app).get("/api/v1/health", headers={"accept-encoding": "gzip"})
    assert "content-encoding" not in r.headers
    assert r.json() == {"status": "ok"}


def test_no_gzip_unless_asked():
    r = TestClient(app).get(_PATH, headers={"accept-encoding": "identity"})
    assert "content-encoding" not in r.headers
