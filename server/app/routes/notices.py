"""Notices (2026-12-18): what the operator posts from the admin console's 공지 section, and the list everyone reads.

The body is plain text: the app turns blank lines into paragraphs and lines starting with "- " into a list, and shows it as
text, never as markup. A draft is seen by admins only; a published notice shows from `show_from` on. The banner line goes on
the home screen until `banner_until` (none: as long as the notice shows). Each change is written to admin_audit.
"""
import uuid
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Notice
from .admin import Admin, AdminWrite, audit

router = APIRouter()
Title = Annotated[str, StringConstraints(min_length=1, max_length=80, strip_whitespace=True)]
Body = Annotated[str, StringConstraints(min_length=1, max_length=5000, strip_whitespace=True)]
Banner = Annotated[str, StringConstraints(max_length=100, strip_whitespace=True)]
PUBLIC_LIMIT = 30


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def _public(n: Notice) -> dict:
    return {"id": str(n.id), "title": n.title, "body": n.body, "banner": n.banner, "pinned": n.pinned,
            "postedAt": _iso(n.show_from), "bannerUntil": _iso(n.banner_until)}


def _admin(n: Notice) -> dict:
    return {**_public(n), "state": n.state, "updatedAt": _iso(n.updated_at)}


@router.get("/api/notices")
def list_notices(response: Response, session: Session = Depends(get_session)):
    """Published notices that have started, pinned first, then the newest. Anyone may read them."""
    now = datetime.now(timezone.utc)
    rows = session.scalars(select(Notice).where(Notice.state == "published", Notice.show_from <= now)
                           .order_by(Notice.pinned.desc(), Notice.show_from.desc()).limit(PUBLIC_LIMIT)).all()
    response.headers["Cache-Control"] = "no-cache"  # no CDN in front: caching would only delay a new notice
    return {"notices": [_public(n) for n in rows]}


@router.get("/api/admin/notices")
def admin_notices(admin: Admin, session: Session = Depends(get_session)):
    """Every notice, drafts and those yet to start included, the newest first."""
    rows = session.scalars(select(Notice).order_by(Notice.pinned.desc(), Notice.show_from.desc()).limit(200)).all()
    return {"notices": [_admin(n) for n in rows]}


class Draft(BaseModel):
    title: Title
    body: Body
    banner: Banner = ""
    state: Literal["draft", "published"] = "draft"
    pinned: bool = False
    showFrom: datetime | None = None    # none: now, also when an edit clears it (the console sends the old time otherwise)
    bannerUntil: datetime | None = None

    @field_validator("showFrom", "bannerUntil")
    @classmethod
    def _zoned(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("시각에 시간대가 필요해요.")
        return value


def _apply(notice: Notice, draft: Draft) -> None:
    show_from = draft.showFrom or datetime.now(timezone.utc)
    if draft.bannerUntil is not None and draft.bannerUntil <= show_from:
        raise HTTPException(422, "배너 끝 시각은 게시 시각보다 뒤여야 해요.")
    notice.title, notice.body, notice.banner, notice.state, notice.pinned = draft.title, draft.body, draft.banner, draft.state, draft.pinned
    notice.show_from, notice.banner_until = show_from, draft.bannerUntil if draft.banner else None


@router.post("/api/admin/notices")
def add_notice(draft: Draft, admin: AdminWrite, session: Session = Depends(get_session)):
    notice = Notice(id=uuid.uuid4())
    _apply(notice, draft)
    session.add(notice)
    audit(session, admin, "notice_add", "notice", str(notice.id), title=notice.title, state=notice.state)
    session.commit()
    return _admin(notice)


def _find(session: Session, notice_id: uuid.UUID) -> Notice:
    notice = session.get(Notice, notice_id, with_for_update=True)
    if notice is None:
        raise HTTPException(404, "공지를 찾지 못했어요.")
    return notice


@router.post("/api/admin/notices/{notice_id}")
def edit_notice(notice_id: uuid.UUID, draft: Draft, admin: AdminWrite, session: Session = Depends(get_session)):
    notice = _find(session, notice_id)
    _apply(notice, draft)
    audit(session, admin, "notice_edit", "notice", str(notice.id), title=notice.title, state=notice.state)
    session.commit()
    session.refresh(notice)
    return _admin(notice)


@router.post("/api/admin/notices/{notice_id}/delete", status_code=204)
def delete_notice(notice_id: uuid.UUID, admin: AdminWrite, session: Session = Depends(get_session)):
    notice = _find(session, notice_id)
    audit(session, admin, "notice_delete", "notice", str(notice.id), title=notice.title)
    session.delete(notice)
    session.commit()
    return Response(status_code=204)
