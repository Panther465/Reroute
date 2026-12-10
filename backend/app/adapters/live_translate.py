"""Live translation through Gemini: two people talking, each heard in the other's language as they speak.

Google's translation model (gemini-3.5-live-translate-preview) takes a stream of speech and gives back speech in one
language, in a voice modelled on the speaker's own, with both sides written out. Speech already in that language
it leaves silent. So a two-way conversation is two sessions over the same microphone: one into each language, each
silent while its own language is spoken.

The Gemini key stays on the server. For each session the app gets a one-use pass that starts one session within a
minute, with the model, the language to speak and the two languages to listen for locked in, so the page can't
turn it into anything else.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

log = logging.getLogger("reroute.translate")

TOKENS_URL = "https://generativelanguage.googleapis.com/v1beta/auth_tokens"
#: The app connects here with the pass as ?access_token= (the endpoint for passes whose setup is locked).
LIVE_URL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"
#: The pass must be used this soon...
START_WITHIN = timedelta(minutes=1)
#: ...and is good this long. Google moves a connection on every ten minutes or so with a warning first (goAway);
#: the app then asks for a fresh pass and carries on where it was (session resumption).
GOOD_FOR = timedelta(minutes=30)
TIMEOUT_SECONDS = 10.0

#: Every language Google's translation model speaks (BCP-47, as its documentation lists them). The app offers the
#: ones a traveller in India is likeliest to need; the server takes any of these.
LANGUAGES = frozenset(
    {
        "af", "ak", "am", "ar", "az", "be", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "et", "eu", "fa",
        "fi", "fil", "fr", "gl", "gu", "ha", "he", "hi", "hr", "hu", "hy", "id", "is", "it", "ja", "jv", "ka", "kk",
        "km", "kn", "ko", "lo", "lt", "lv", "mk", "ml", "mn", "mr", "ms", "my", "nb", "ne", "nl", "no", "pa", "pl",
        "pt-BR", "pt-PT", "ro", "ru", "rw", "sd", "si", "sk", "sl", "sq", "sr", "su", "sv", "sw", "ta", "te", "th",
        "tr", "uk", "ur", "uz", "vi", "zh-Hans", "zh-Hant", "zu",
    }
)  # fmt: skip


#: The languages the app offers, by English name, in its order (frontend/src/lib/translate/languages.ts; a test keeps
#: the two the same): what Rico names when asked for one it doesn't offer.
OFFERED = {
    "en": "English", "hi": "Hindi", "bn": "Bengali", "ta": "Tamil", "te": "Telugu", "kn": "Kannada", "ml": "Malayalam",
    "mr": "Marathi", "gu": "Gujarati", "pa": "Punjabi", "ur": "Urdu", "ne": "Nepali", "ar": "Arabic", "zh-Hans": "Chinese",
    "fr": "French", "de": "German", "id": "Indonesian", "it": "Italian", "ja": "Japanese", "ko": "Korean",
    "pt-BR": "Portuguese", "ru": "Russian", "es": "Spanish", "th": "Thai",
}  # fmt: skip
OFFERED_NAMES = ", ".join(list(OFFERED.values())[:-1]) + " and " + list(OFFERED.values())[-1]


@dataclass(frozen=True)
class TranslatePass:
    token: str
    model: str
    into: str
    expires_at: datetime


class TranslateUnavailable(Exception):
    """Google made no pass. `quota` when the key's quota is used up (Google said 429), so the app can say so."""

    def __init__(self, quota: bool = False):
        super().__init__("quota" if quota else "unavailable")
        self.quota = quota


def _iso(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def session_setup(model: str, into: str, pair: tuple[str, str], resume: str | None = None) -> dict[str, Any]:
    """One direction of the conversation, as the pass locks it: speech in either language of the pair comes in; what
    isn't already in `into` comes out spoken in `into`. Both sides are written out for the captions, the listening
    side told which two languages to expect (left to guess, it heard Tamil as Marathi). Google sends a resumption
    handle as it goes; `resume` carries on from one after a reconnect. The sliding window lets a conversation run
    past Google's 15 minutes of audio."""
    return {
        "model": f"models/{model}",
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "translationConfig": {"targetLanguageCode": into, "echoTargetLanguage": False},
        },
        "inputAudioTranscription": {"languageCodes": list(pair)},
        "outputAudioTranscription": {},
        "sessionResumption": {"handle": resume} if resume else {},
        "contextWindowCompression": {"slidingWindow": {}},
    }


async def create_pass(
    api_key: str,
    model: str,
    into: str,
    pair: tuple[str, str],
    resume: str | None = None,
    now: datetime | None = None,
    client: httpx.AsyncClient | None = None,
) -> TranslatePass:
    """A one-use pass for one translation session into `into`. Raises TranslateUnavailable when Google won't make one."""
    now = now or datetime.now(UTC)
    body = {
        "uses": 1,
        "expireTime": _iso(now + GOOD_FOR),
        "newSessionExpireTime": _iso(now + START_WITHIN),
        "bidiGenerateContentSetup": session_setup(model, into, pair, resume),
    }
    # In a header, so the key never lands in a URL, an access log or an error message.
    headers = {"x-goog-api-key": api_key}
    try:
        if client is None:
            async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as own:
                res = await own.post(TOKENS_URL, json=body, headers=headers)
        else:
            res = await client.post(TOKENS_URL, json=body, headers=headers)
        res.raise_for_status()
        token = res.json()["name"]
        if not isinstance(token, str) or not token:
            raise ValueError("no pass in Google's answer")
    except httpx.HTTPStatusError as err:
        log.warning("Gemini answered %s for a translation pass", err.response.status_code)
        raise TranslateUnavailable(quota=err.response.status_code == 429) from err
    except (httpx.HTTPError, ValueError, LookupError, TypeError) as err:
        log.warning("Gemini translation pass failed", exc_info=True)
        raise TranslateUnavailable from err
    return TranslatePass(token=token, model=model, into=into, expires_at=now + GOOD_FOR)
