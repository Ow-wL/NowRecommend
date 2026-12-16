"""Daily counts for the admin dashboard (2026-11-23): how many browsers came, and what they used.

A count is one row per day (KST) and name, raised by one. Nothing that names a person, a browser or an address is kept:
the server counts its own features where they happen (`count`), and the browser tells the few that happen only on its
side through POST /api/stats (routes/stats.py), among them its first visit of the day. Counting never fails a request:
an error is logged and the request goes on.
"""
import ipaddress
import logging
from datetime import date, datetime

from sqlalchemy import text
from sqlalchemy.orm import Session

from .budget import KST

log = logging.getLogger(__name__)

# What the server counts itself.
SERVER_EVENTS = ("recommend:food", "recommend:music", "youtube", "signup", "verify", "login", "feedback", "report",
                 # Since 2026-11-26 (admin console): model calls against the day's limit, and errors browsers sent.
                 "ai", "client_error")
# What a browser may report: its first visit of the day (by its own clock, KST), and features that make no request.
# Where a visit came from (2026-11-30, src/source.ts): "from:<source>" once per tab session, "reached:<source>" when that
# visit saw a first result. Only these names: a source not on the list is counted as "other" by the browser.
SOURCES = ("kakao", "insta", "threads", "x", "everytime", "cafe", "community", "dev", "guide", "share", "search", "other")
# Since 2026-12-06 (plans-feedback §3-2, §3-4): a menu's name copied, and results shared with or without the sentence.
# Since 2026-12-08 (src/funnel.ts): how far a page load got, each step once.
# Since 2026-12-17 (src/delivery.ts): a delivery app's page opened from a menu.
DELIVERY_APPS = ("baemin", "coupangeats", "yogiyo")
STEPS = ("open", "ask", "chip", "result", "detail", "choose", "out")
CLIENT_EVENTS = ("visit", "pair", "type:food", "type:music", "copy:menu", "share:picks", "share:full") + tuple(f"step:{s}" for s in STEPS) + tuple(f"delivery:{a}" for a in DELIVERY_APPS) + tuple(f"{kind}:{s}" for kind in ("from", "reached") for s in SOURCES)
EVENTS = SERVER_EVENTS + CLIENT_EVENTS
KEEP_DAYS = 400  # a little over a year, so last year's same month can be compared (retention.py removes older days)

_BUMP = text("INSERT INTO stats_daily (day, name, count) VALUES (:day, :name, 1) "
             "ON CONFLICT (day, name) DO UPDATE SET count = stats_daily.count + 1")
_ACCESS = text("INSERT INTO access_log (address, event) VALUES (:address, :event)")
# Kept with the address for the admin page's access list (2026-11-24, access_log, 30 days): coming in, not what was done.
ACCESS_EVENTS = ("visit", "signup", "login", "recommend:food", "recommend:music")


def _is_address(value: str) -> bool:
    """An IP address or an IPv6 /64 (ratelimit.per_subscriber): whatever a proxy header held that is neither is not kept."""
    try:
        ipaddress.ip_network(value, strict=False)
        return True
    except ValueError:
        return False


def today() -> date:
    return datetime.now(KST).date()


def count(session: Session, name: str, day: date | None = None, address: str | None = None) -> None:
    """One more `name` today, on a connection of its own: the request's session (its open transaction, the objects it
    holds) is not committed, rolled back or expired by it. With `address`, a coming-in event (ACCESS_EVENTS) is also
    written to the access list. Whatever goes wrong is only logged."""
    if name not in EVENTS:
        raise ValueError(name)
    try:
        with session.get_bind().connect() as connection:
            connection.execute(_BUMP, {"day": day or today(), "name": name})
            if address and name in ACCESS_EVENTS and _is_address(address):
                connection.execute(_ACCESS, {"address": address, "event": name})
            connection.commit()
    except Exception:  # noqa: BLE001 - a lost count must not cost anyone their recommendation
        log.exception("stats: could not count %s", name)
