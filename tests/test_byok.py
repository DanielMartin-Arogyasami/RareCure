"""No live AI requests. Install web/ai-requirements.txt to run this suite."""

import json
from unittest.mock import patch

import httpx
import pytest
from starlette.testclient import TestClient

from web.ai_server import LOCAL, create_app
from web.build import package_ai, render_page


def test_docker_package_has_only_application_inputs(tmp_path):
    dest = tmp_path / "private"
    package_ai(dest)
    assert (dest / "Dockerfile").is_file()
    assert (dest / "web" / "ai_server.py").is_file()
    assert (dest / "rarecure" / "research_report.py").is_file()
    assert not (dest / "results").exists()
    assert not (dest / ".env").exists()
    assert not (dest / "data").exists()
    with pytest.raises(FileExistsError):
        package_ai(dest)


NCT = "NCT00000001"
PROFILE = {
    "condition": "gastrointestinal stromal tumor",
    "genes": ["KIT"],
    "trials": [NCT],
    "drugs": ["Agent A"],
    "age": 54,
}
QUOTE = "A fictional research study for a software test."
KEY = "fake-not-a-real-provider-key"


def fake_api(request):
    if request.url.host == "clinicaltrials.gov":
        return httpx.Response(
            200,
            json={
                "protocolSection": {
                    "identificationModule": {
                        "nctId": NCT,
                        "briefTitle": "Synthetic trial",
                    },
                    "descriptionModule": {"briefSummary": QUOTE},
                    "conditionsModule": {"conditions": ["GIST"]},
                }
            },
        )
    if request.url.host == "www.ebi.ac.uk":
        return httpx.Response(
            200,
            json={
                "resultList": {
                    "result": [
                        {
                            "pmid": "123456",
                            "title": "Test paper",
                            "abstractText": "Example abstract for testing.",
                        }
                    ]
                }
            },
        )
    if request.url.host == "dgidb.org":
        return httpx.Response(
            200,
            json={
                "data": {
                    "genes": {
                        "nodes": [
                            {
                                "name": "KIT",
                                "interactions": [{"drug": {"name": "Agent A"}}],
                            }
                        ]
                    }
                }
            },
        )
    report = json.dumps(
        {
            "findings": [
                {
                    "topic": "trial",
                    "observation": "Illustrative finding",
                    "source": NCT,
                    "quote": QUOTE,
                    "limitation": "This is a synthetic test.",
                }
            ],
            "questions": ["What is missing?"],
        }
    )
    if request.url.host == "api.openai.com":
        return httpx.Response(
            200,
            json={
                "choices": [{"finish_reason": "stop", "message": {"content": report}}]
            },
        )
    if request.url.host == "api.anthropic.com":
        return httpx.Response(
            200,
            json={
                "stop_reason": "end_turn",
                "content": [{"type": "text", "text": report}],
            },
        )
    raise AssertionError("Unexpected service")


@pytest.fixture
def app():
    requests = []

    def handle(request):
        requests.append(request)
        return fake_api(request)

    with TestClient(
        create_app(transport=httpx.MockTransport(handle)),
        base_url=LOCAL,
        headers={"origin": LOCAL},
    ) as client:
        yield client, requests


def test_private_server_only(app):
    client, _ = app
    assert "aiKey" not in render_page()
    response = client.get("/")
    assert response.status_code == 200 and 'id="aiKey"' in response.text
    assert response.headers["cache-control"] == "no-store"
    assert (
        client.post(
            "/api/preview", json=PROFILE, headers={"origin": "https://example.org"}
        ).status_code
        == 403
    )
    assert client.get("/", headers={"host": "example.org"}).status_code == 403
    assert (
        client.post(
            "/api/preview", json={**PROFILE, "patient_name": "ignored"}
        ).status_code
        == 422
    )
    assert client.post("/api/preview", json={"condition": "test"}).status_code == 422
    assert (
        client.post("/api/preview", json={"condition": "a" * 130000}).status_code == 413
    )


def test_users_and_providers_are_isolated(app, caplog):
    client, requests = app
    response = client.post("/api/preview", json=PROFILE)
    assert response.status_code == 200
    preview = response.json()
    assert len(requests) == 3 and len(preview["packet"]["sources"]) == 3
    for req in requests:
        assert "authorization" not in req.headers and "x-api-key" not in req.headers
    for provider in ["openai", "anthropic"]:
        token = KEY + provider
        response = client.post(
            "/api/report",
            json={**preview, "provider": provider, "key": token, "consent": True},
        )
        assert response.status_code == 200
        assert KEY not in response.text and KEY not in caplog.text
        assert response.json()["report"]["findings"][0]["quote"] == QUOTE
        sent = requests[-1]
        assert KEY.encode() not in sent.content
        if provider == "openai":
            assert (
                sent.headers["authorization"] == "Bearer " + token
                and "x-api-key" not in sent.headers
            )
            assert json.loads(sent.content)["store"] is False
        else:
            assert (
                sent.headers["x-api-key"] == token
                and "authorization" not in sent.headers
            )
    assert len(requests) == 5


def test_invalid_preview_cannot_trigger_billable_call(app):
    client, requests = app
    data = client.post("/api/preview", json=PROFILE).json()
    body = dict(data, provider="openai", key=KEY, consent=True)
    for update in [
        {"consent": False},
        {"signature": "bad"},
        {"provider": "custom"},
        {"key": ""},
    ]:
        assert client.post("/api/report", json={**body, **update}).status_code == 400
    with patch("web.ai_server.time.time", return_value=data["packet"]["expires"]):
        assert client.post("/api/report", json=body).status_code == 400
    body["packet"]["context"]["age"] = 42
    assert client.post("/api/report", json=body).status_code == 400
    assert len(requests) == 3


@pytest.mark.parametrize(
    "failure", ["bad_source", "bad_quote", "key_echo", "refused", "redirect", "quota"]
)
def test_fail_closed_no_retries(failure, caplog):
    calls = []

    def handle(req):
        if req.url.host != "api.openai.com":
            return fake_api(req)
        calls.append(req)
        if failure == "refused":
            return httpx.Response(401, text=KEY)
        if failure == "redirect":
            return httpx.Response(
                307, headers={"location": "https://elsewhere.invalid"}
            )
        if failure == "quota":
            return httpx.Response(429, text=KEY)
        body = fake_api(req).json()
        message = body["choices"][0]["message"]
        message["content"] = message["content"].replace(
            NCT if failure == "bad_source" else QUOTE,
            KEY if failure == "key_echo" else "invented",
        )
        return httpx.Response(200, json=body)

    with TestClient(
        create_app(transport=httpx.MockTransport(handle)),
        base_url=LOCAL,
        headers={"origin": LOCAL},
    ) as client:
        preview = client.post("/api/preview", json=PROFILE).json()
        response = client.post(
            "/api/report",
            json={**preview, "provider": "openai", "key": KEY, "consent": True},
        )
        assert response.status_code in (403, 422, 429, 502)
        assert len(calls) == 1 and KEY not in response.text and KEY not in caplog.text


def test_no_sources_blocks_preview():
    with TestClient(
        create_app(transport=httpx.MockTransport(lambda r: httpx.Response(503))),
        base_url=LOCAL,
        headers={"origin": LOCAL},
    ) as client:
        assert client.post("/api/preview", json=PROFILE).status_code == 422
        assert client.post("/api/preview", json={"trials": [NCT]}).status_code == 422
