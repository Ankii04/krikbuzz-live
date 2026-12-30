"""Opt-in wicket alerts. Push endpoints are capabilities and stay in SQLite."""

import asyncio
import base64
import json
import re
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization
from pywebpush import webpush, WebPushException
from requests import RequestException, Session


def encode(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def setup(db):
    row = db.execute("SELECT secret FROM signing WHERE id=1").fetchone()
    if row:
        key = serialization.load_der_private_key(row[0], password=None)
    else:
        key = ec.generate_private_key(ec.SECP256R1())
        with db:
            db.execute(
                "INSERT INTO signing VALUES(1,?)",
                (
                    key.private_bytes(
                        serialization.Encoding.DER,
                        serialization.PrivateFormat.PKCS8,
                        serialization.NoEncryption(),
                    ),
                ),
            )
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return encode(public), encode(
        key.private_numbers().private_value.to_bytes(32, "big")
    )


def register(db, uid, sub, enabled):
    try:
        endpoint = sub["endpoint"]
        if (
            not isinstance(endpoint, str)
            or len(endpoint) > 1200
            or type(enabled) != bool
        ):
            return False
        url = urlsplit(endpoint)
        if (
            url.scheme != "https"
            or url.netloc
            not in {
                "fcm.googleapis.com",
                "updates.push.services.mozilla.com",
                "web.push.apple.com",
            }
            or not url.path.startswith(
                ("/fcm/send/", "/wp/", "/wpush/", "/push/", "/Q", "/v1/")
            )
            and url.netloc != "web.push.apple.com"
        ):
            return False
        keys = sub["keys"]
        if not re.fullmatch(r"[\w-]{87}", keys["p256dh"]) or not re.fullmatch(
            r"[\w-]{22}", keys["auth"]
        ):
            return False
        ec.EllipticCurvePublicKey.from_encoded_point(
            ec.SECP256R1(), base64.urlsafe_b64decode(keys["p256dh"] + "=")
        )
    except (TypeError, ValueError, KeyError, AttributeError):
        return False
    with db:
        owner = db.execute(
            "SELECT uid FROM subscriptions WHERE endpoint=?", (endpoint,)
        ).fetchone()
        if owner and owner[0] != uid:
            return False
        db.execute(
            "DELETE FROM subscriptions WHERE endpoint=? AND uid=?", (endpoint, uid)
        )
        if enabled:
            if (
                db.execute(
                    "SELECT count(*) FROM subscriptions WHERE uid=?", (uid,)
                ).fetchone()[0]
                >= 4
            ):
                return False
            db.execute(
                "INSERT INTO subscriptions VALUES(?,?,?) ON CONFLICT(endpoint) DO NOTHING",
                (endpoint, uid, json.dumps(sub)),
            )
    return True


def deliver(sub, key, body):
    try:
        with Session() as transport:
            transport.max_redirects = 0
            webpush(
                subscription_info=json.loads(sub),
                data=body,
                vapid_private_key=key,
                vapid_claims={"sub": "https://github.com/Ankii04/krikbuzz-live"},
                timeout=4,
                ttl=45,
                requests_session=transport,
            )
    except WebPushException as exc:
        return exc.response is not None and exc.response.status_code in (404, 410)
    except (RequestException, ValueError, TypeError):
        return False
    return False


async def send_loop(db, queue, key):
    while True:
        ball = await queue.get()
        body = json.dumps(
            {k: ball[k] for k in ("team", "batter", "score", "wickets", "overs", "seq")}
        )
        targets = list(db.execute("SELECT endpoint,sub FROM subscriptions"))
        for start in range(0, len(targets), 8):
            chunk = targets[start : start + 8]
            results = await asyncio.gather(
                *(asyncio.to_thread(deliver, sub, key, body) for _, sub in chunk),
                return_exceptions=True,
            )
            with db:
                for (endpoint, _), gone in zip(chunk, results):
                    if gone is True:
                        db.execute(
                            "DELETE FROM subscriptions WHERE endpoint=?", (endpoint,)
                        )
