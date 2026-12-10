"""Live translation: two people talking, each heard in the other's language (adapters/live_translate.py).

The app asks for one pass per direction; each starts one Gemini Live session with the languages locked in. On only
with AI_HELPER_ENABLED and a Gemini key, like everything else that calls Gemini.
"""

from __future__ import annotations

import time

from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool

from app.adapters import live_translate
from app.config import get_settings
from app.deps import CurrentUser
from app.errors import ApiError
from app.redis_client import get_redis
from app.schemas import TranslateLiveIn, TranslateLiveOut

router = APIRouter(prefix="/v1/translate", tags=["translate"])


def translate_on() -> bool:
    s = get_settings()
    return s.ai_helper_enabled and bool(s.gemini_api_key)


def _within_limits(user_id: str) -> None:
    """Each pass starts a session on the server's Gemini key, so a traveller may ask for only so many."""
    s = get_settings()
    r = get_redis()
    minute, day = f"translate:m:{user_id}:{int(time.time() // 60)}", f"translate:d:{user_id}:{time.strftime('%Y-%m-%d')}"
    used_minute, used_day = r.incr(minute), r.incr(day)
    if used_minute == 1:
        r.expire(minute, 70)
    if used_day == 1:
        r.expire(day, 25 * 3600)
    if used_minute > s.translate_per_minute or used_day > s.translate_per_day:
        raise ApiError(429, "That's a lot of translating for one minute. Try again in a moment.", code="RATE_LIMITED", headers={"Retry-After": "60"})


@router.post(
    "/live",
    response_model=TranslateLiveOut,
    response_model_by_alias=True,
    summary="Live translation: a pass for one realtime voice session into one language (Gemini Live, AI helper)",
)
async def live(body: TranslateLiveIn, user: CurrentUser) -> TranslateLiveOut:
    """The model and the languages are locked into the pass, so the page can't use it for anything else; the
    Gemini key stays here."""
    s = get_settings()
    if not translate_on():
        raise ApiError(404, "Live translation isn't switched on for this server.")
    unknown = [code for code in body.pair if code not in live_translate.LANGUAGES]
    if unknown:
        raise ApiError(422, f"Live translation doesn't speak {', '.join(unknown)}.", code="VALIDATION_ERROR")
    await run_in_threadpool(_within_limits, user.user_id)
    pair = (body.pair[0], body.pair[1])
    try:
        found = await live_translate.create_pass(s.gemini_api_key, s.translate_live_model, body.into, pair, body.resume)
    except live_translate.TranslateUnavailable as exc:
        if exc.quota:
            raise ApiError(503, "The translator has used up its Google quota for now. Try again later.", code="QUOTA_EXHAUSTED") from exc
        raise ApiError(503, "The translator can't reach Google right now. Try again in a moment.", code="UNAVAILABLE") from exc
    return TranslateLiveOut(token=found.token, url=live_translate.LIVE_URL, model=found.model, into=found.into, expires_at=found.expires_at)
