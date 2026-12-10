"""Live translation: the server hands the app a one-use pass per direction (Gemini's translation model, the
languages locked in); the Gemini key never leaves it. Google itself is faked throughout."""

from __future__ import annotations

import asyncio
import json
import re
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

from app.adapters import live_translate
from app.config import get_settings

from .conftest import key

NOW = datetime(2026, 12, 10, 3, 0, tzinfo=UTC)


def google(answer: httpx.Response, seen: list[httpx.Request]) -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return answer

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def make_pass(answer: httpx.Response, seen: list[httpx.Request], resume: str | None = None) -> live_translate.TranslatePass:
    return asyncio.run(live_translate.create_pass("secret-key", "translate-test", "hi", ("en", "hi"), resume, now=NOW, client=google(answer, seen)))


# ---------- the pass ----------


def test_the_pass_locks_the_languages_in_and_keeps_the_key_out_of_the_url():
    seen: list[httpx.Request] = []
    found = make_pass(httpx.Response(200, json={"name": "auth_tokens/one-use"}), seen)
    assert found == live_translate.TranslatePass("auth_tokens/one-use", "translate-test", "hi", datetime(2026, 12, 10, 3, 30, tzinfo=UTC))
    [request] = seen
    assert str(request.url) == live_translate.TOKENS_URL and "secret-key" not in str(request.url)
    assert request.headers["x-goog-api-key"] == "secret-key"
    body = json.loads(request.content)
    # One session, started within a minute.
    assert body["uses"] == 1 and body["newSessionExpireTime"] == "2026-12-10T03:01:00Z" and body["expireTime"] == "2026-12-10T03:30:00Z"
    setup = body["bidiGenerateContentSetup"]
    assert setup["model"] == "models/translate-test"
    # Spoken in Hindi; Hindi itself stays silent (the other direction's session speaks English).
    assert setup["generationConfig"] == {"responseModalities": ["AUDIO"], "translationConfig": {"targetLanguageCode": "hi", "echoTargetLanguage": False}}
    # Both sides written out, the listening side told which two languages to expect.
    assert setup["inputAudioTranscription"] == {"languageCodes": ["en", "hi"]} and setup["outputAudioTranscription"] == {}
    # Google sends resumption handles; the window slides, so a long conversation isn't cut at 15 minutes.
    assert setup["sessionResumption"] == {} and setup["contextWindowCompression"] == {"slidingWindow": {}}
    # No voice, no instructions: the model speaks in a natural voice modelled on the speaker's (no pitch shift).
    assert "speechConfig" not in setup["generationConfig"] and "systemInstruction" not in setup


def test_a_resumed_session_carries_its_handle():
    seen: list[httpx.Request] = []
    make_pass(httpx.Response(200, json={"name": "auth_tokens/two"}), seen, resume="27643f9b-80c7-44e4")
    assert json.loads(seen[0].content)["bidiGenerateContentSetup"]["sessionResumption"] == {"handle": "27643f9b-80c7-44e4"}


@pytest.mark.parametrize(
    ("answer", "quota"),
    [
        (httpx.Response(400, json={"error": {"status": "INVALID_ARGUMENT"}}), False),
        (httpx.Response(429, json={"error": {"status": "RESOURCE_EXHAUSTED"}}), True),
        (httpx.Response(500), False),
        (httpx.Response(200, json={"no": "name"}), False),
        (httpx.Response(200, json={"name": ""}), False),
        (httpx.Response(200, text="not json"), False),
    ],
)
def test_no_pass_when_google_refuses_or_answers_oddly(answer, quota):
    with pytest.raises(live_translate.TranslateUnavailable) as caught:
        make_pass(answer, [])
    assert caught.value.quota is quota


def test_no_pass_when_google_cannot_be_reached():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no network", request=request)

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    with pytest.raises(live_translate.TranslateUnavailable):
        asyncio.run(live_translate.create_pass("k", "m", "en", ("en", "hi"), now=NOW, client=client))


def test_every_language_the_app_offers_is_one_google_speaks():
    indian = {"en", "hi", "bn", "ta", "te", "kn", "ml", "mr", "gu", "pa", "ur", "ne"}
    foreign = {"ar", "zh-Hans", "fr", "de", "ja", "ko", "ru", "es", "pt-BR", "it", "th", "id"}
    offered = indian | foreign
    assert offered <= live_translate.LANGUAGES
    assert set(live_translate.OFFERED) == offered
    assert live_translate.OFFERED_NAMES.startswith("English, Hindi, Bengali, ") and live_translate.OFFERED_NAMES.endswith(", Spanish and Thai")


def test_the_server_names_the_languages_as_the_app_does():
    app = Path(__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "translate" / "languages.ts"
    if not app.exists():
        pytest.skip("the app isn't beside the server here")
    listed = dict(re.findall(r"\{ code: '([^']+)', name: '([^']+)'", app.read_text(encoding="utf-8")))
    assert list(listed.items()) == list(live_translate.OFFERED.items())


# ---------- the route ----------


@pytest.fixture
def translate_on(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_helper_enabled", True)
    monkeypatch.setattr(s, "gemini_api_key", "secret-key")
    asked: list[dict] = []

    async def fake_pass(api_key, model, into, pair, resume=None, now=None, client=None):
        asked.append({"key": api_key, "model": model, "into": into, "pair": pair, "resume": resume})
        return live_translate.TranslatePass(f"auth_tokens/{into}", model, into, NOW)

    monkeypatch.setattr(live_translate, "create_pass", fake_pass)
    return asked


def _live(client, **body):
    return client.post("/v1/translate/live", json={"idempotencyKey": key(), **body})


@pytest.mark.db
def test_off_without_the_ai_helper_or_a_key(client, monkeypatch):
    res = _live(client, pair=["en", "hi"], into="hi")
    assert res.status_code == 404 and res.json()["error"]["message"] == "Live translation isn't switched on for this server."
    assert client.get("/v1/me").json()["features"]["translate"] is False
    # The AI helper alone isn't enough: Google needs the key.
    monkeypatch.setattr(get_settings(), "ai_helper_enabled", True)
    assert _live(client, pair=["en", "hi"], into="hi").status_code == 404
    monkeypatch.setattr(get_settings(), "roo_fake_llm", "script.json")
    assert client.get("/v1/me").json()["features"]["translate"] is False


@pytest.mark.db
def test_a_pass_for_each_direction(client, translate_on):
    assert client.get("/v1/me").json()["features"]["translate"] is True
    into_hindi = _live(client, pair=["en", "hi"], into="hi")
    into_english = _live(client, pair=["en", "hi"], into="en")
    assert into_hindi.status_code == 200, into_hindi.text
    assert into_hindi.json() == {
        "token": "auth_tokens/hi",
        "url": live_translate.LIVE_URL,
        "model": get_settings().translate_live_model,
        "into": "hi",
        "expiresAt": "2026-12-10T03:00:00Z",
    }
    assert into_english.json()["into"] == "en"
    assert translate_on == [
        {"key": "secret-key", "model": "gemini-3.5-live-translate-preview", "into": "hi", "pair": ("en", "hi"), "resume": None},
        {"key": "secret-key", "model": "gemini-3.5-live-translate-preview", "into": "en", "pair": ("en", "hi"), "resume": None},
    ]


@pytest.mark.db
def test_a_reconnect_resumes_where_it_was(client, translate_on):
    assert _live(client, pair=["ta", "en"], into="en", resume="5a937e26-da19-4ec1-8e34-232c3e51d848").status_code == 200
    assert translate_on[0]["resume"] == "5a937e26-da19-4ec1-8e34-232c3e51d848" and translate_on[0]["pair"] == ("ta", "en")


@pytest.mark.db
@pytest.mark.parametrize(
    "body",
    [
        {"pair": ["en", "en"], "into": "en"},
        {"pair": ["en", "hi"], "into": "ta"},
        {"pair": ["en"], "into": "en"},
        {"pair": ["en", "hi", "ta"], "into": "en"},
        {"pair": ["en", "HINDI"], "into": "en"},
        {"pair": ["en", "hi"], "into": "hi", "resume": "not a handle!"},
        {"pair": ["en", "hi"]},
    ],
)
def test_odd_requests_are_refused(client, translate_on, body):
    assert _live(client, **body).status_code == 422
    assert translate_on == []


@pytest.mark.db
def test_a_language_google_does_not_speak_is_refused(client, translate_on):
    res = _live(client, pair=["en", "xx"], into="en")
    assert res.status_code == 422 and "xx" in res.json()["error"]["message"]
    assert translate_on == []


@pytest.mark.db
def test_signed_out_gets_no_pass(client, translate_on):
    del client.headers["Authorization"]
    assert _live(client, pair=["en", "hi"], into="hi").status_code == 401


@pytest.mark.db
def test_a_traveller_gets_only_so_many_passes(client, translate_on, monkeypatch):
    monkeypatch.setattr(get_settings(), "translate_per_minute", 2)
    assert [_live(client, pair=["en", "hi"], into=into).status_code for into in ("hi", "en")] == [200, 200]
    res = _live(client, pair=["en", "hi"], into="hi")
    assert res.status_code == 429 and res.headers["Retry-After"] == "60" and res.json()["error"]["code"] == "RATE_LIMITED"
    assert len(translate_on) == 2


@pytest.mark.db
@pytest.mark.parametrize(("quota", "code"), [(True, "QUOTA_EXHAUSTED"), (False, "UNAVAILABLE")])
def test_google_saying_no_is_told_plainly(client, translate_on, monkeypatch, quota, code):
    async def refused(*args, **kwargs):
        raise live_translate.TranslateUnavailable(quota=quota)

    monkeypatch.setattr(live_translate, "create_pass", refused)
    res = _live(client, pair=["en", "hi"], into="hi")
    assert res.status_code == 503 and res.json()["error"]["code"] == code
    assert "secret-key" not in res.text
