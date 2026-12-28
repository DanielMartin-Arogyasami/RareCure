"""Private BYOK app. Run locally with python -m web.ai_server."""

import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import time

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse
from starlette.routing import Route

from rarecure.research_report import Criteria, MODELS, evidence, synthesize
from web.build import render_page

MAX_BYTES = 120_000
LOCAL = "http://127.0.0.1:7860"
HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'; "
        "connect-src 'self' https://dgidb.org https://clinicaltrials.gov; "
        "form-action 'none'; base-uri 'none'; frame-ancestors 'self' https://huggingface.co"
    ),
}


def reply(message, status=200):
    return JSONResponse(
        message,
        status_code=status,
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


def create_app(origin=LOCAL, transport=None):
    if origin != LOCAL and not re.fullmatch(r"https://[a-z0-9.-]+", origin):
        raise ValueError("Use a single HTTPS origin for hosting.")
    signing_key = secrets.token_bytes(32)
    page = render_page(ai=True)
    slots = asyncio.Semaphore(5)

    def sign(packet):
        data = json.dumps(
            packet, sort_keys=True, ensure_ascii=False, allow_nan=False
        ).encode()
        return hmac.new(signing_key, data, hashlib.sha256).hexdigest()

    async def home(request):
        if request.headers.get("host") != origin.split("//")[1]:
            return reply({"error": "Unexpected host."}, 403)
        nonce = secrets.token_urlsafe(24)
        headers = dict(HEADERS)
        headers["Content-Security-Policy"] = headers["Content-Security-Policy"].format(
            nonce=nonce
        )
        return HTMLResponse(
            page.replace("<script>", f'<script nonce="{nonce}">'), headers=headers
        )

    async def handle(request: Request):
        if (
            request.headers.get("host") != origin.split("//")[1]
            or request.headers.get("origin") != origin
            or request.headers.get("content-type") != "application/json"
        ):
            return reply({"error": "Use the private workspace directly."}, 403)
        try:
            raw = bytearray()
            async for chunk in request.stream():
                if len(raw) + len(chunk) > MAX_BYTES:
                    return reply({"error": "Request too large."}, 413)
                raw.extend(chunk)
            body = json.loads(raw)
            if not isinstance(body, dict):
                raise ValueError
            if request.url.path == "/api/preview":
                criteria = Criteria.model_validate(body)
                async with slots, httpx.AsyncClient(
                    transport=transport,
                    trust_env=False,
                    timeout=15,
                    follow_redirects=False,
                    headers={"User-Agent": "Mozilla/5.0 (RareCure research workspace)"},
                ) as client:
                    packet = await evidence(client, criteria)
                packet["expires"] = int(time.time()) + 900
                return reply({"packet": packet, "signature": sign(packet)})
            provider = body["provider"]
            key = body["key"]
            if provider not in MODELS or not re.fullmatch(r"[!-~]{16,512}", key):
                return reply({"error": "Check your provider and API key."}, 400)
            packet = body["packet"]
            if (
                body.get("consent") is not True
                or not hmac.compare_digest(sign(packet), body["signature"])
                or packet["expires"] <= time.time()
            ):
                return reply(
                    {
                        "error": "Preview expired or changed. Prepare the evidence again."
                    },
                    400,
                )
            async with slots, httpx.AsyncClient(
                transport=transport, trust_env=False, timeout=90, follow_redirects=False
            ) as client:
                output = await synthesize(client, provider, key, packet)
            return reply(output)
        except httpx.HTTPStatusError as exc:
            code = exc.response.status_code
            if code in (401, 403):
                return reply(
                    {"error": "Provider refused the key or model. Verify access."}, 403
                )
            if code == 429:
                return reply({"error": "Provider quota or rate limit reached."}, 429)
            return reply({"error": "The upstream service rejected the request."}, 502)
        except httpx.HTTPError:
            return reply(
                {
                    "error": "Connection failed or timed out. Check usage before retrying."
                },
                502,
            )
        except (
            ValueError,
            TypeError,
            KeyError,
            IndexError,
            AttributeError,
            RecursionError,
        ):
            if request.url.path == "/api/preview":
                return reply(
                    {
                        "error": "Check the criteria. No usable evidence could be prepared."
                    },
                    422,
                )
            return reply(
                {
                    "error": "Response could not be verified. No automatic retry. A provider charge is possible."
                },
                422,
            )
        except Exception:
            # Never pass provider exceptions, request bodies or credentials to error pages or logs.
            return reply({"error": "Unable to complete this request."}, 500)

    return Starlette(
        debug=False,
        routes=[
            Route("/", home),
            Route("/api/preview", handle, methods=["POST"]),
            Route("/api/report", handle, methods=["POST"]),
        ],
    )


if __name__ == "__main__":
    import uvicorn

    public_origin = os.getenv("RARECURE_ORIGIN", LOCAL)
    uvicorn.run(
        create_app(public_origin),
        host="127.0.0.1" if public_origin == LOCAL else "0.0.0.0",
        port=7860,
        access_log=False,
        proxy_headers=False,
    )
