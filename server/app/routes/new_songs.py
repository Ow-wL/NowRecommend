"""The admin console's 신곡 section (2026-12-03): listen to a new song elsewhere, say how it sounds, or leave it out."""
import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import NewSong
from ..new_songs import today_kst
from ..vocab import get_vocab
from .admin import Admin, AdminWrite, _like, audit

router = APIRouter()
SongId = Annotated[str, StringConstraints(pattern=r"^(?:mb|own)-[a-z0-9-]{8,40}$")]
Name = Annotated[str, StringConstraints(min_length=1, max_length=120, strip_whitespace=True)]
Tags = Annotated[list[Annotated[str, StringConstraints(max_length=30)]], Field(max_length=12)]


def _row(s: NewSong) -> dict:
    return {"id": s.id, "title": s.title, "artist": s.artist, "released": s.released.isoformat(), "established": s.established, "state": s.state,
            "tags": s.tags, "source": s.source}


def _known_tags(tags: list[str]) -> list[str]:
    allowed = get_vocab().music.tags
    if unknown := sorted(set(tags) - allowed):
        raise HTTPException(422, f"모르는 특징이에요: {', '.join(unknown)}")
    if {"보컬", "연주곡"} <= set(tags):
        raise HTTPException(422, "보컬과 연주곡은 함께 고를 수 없어요.")
    return list(dict.fromkeys(tags))


class SongSearch(BaseModel):
    q: Annotated[str, StringConstraints(max_length=80, strip_whitespace=True)] = ""
    state: Literal["new", "ready", "skip"] = "new"
    known: bool = False  # only artists with earlier releases
    page: int = Field(1, ge=1, le=10_000)
    size: int = Field(30, ge=5, le=100)


@router.post("/api/admin/new-songs/search")
def search_songs(search: SongSearch, admin: Admin, session: Session = Depends(get_session)):
    query = select(NewSong).where(NewSong.state == search.state)
    if search.known:
        query = query.where(NewSong.established)
    if search.q:
        query = query.where(or_(NewSong.title.ilike(_like(search.q), escape="\\"), NewSong.artist.ilike(_like(search.q), escape="\\")))
    total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = session.scalars(query.order_by(NewSong.released.desc(), NewSong.id).offset((search.page - 1) * search.size).limit(search.size)).all()
    counts = dict(session.execute(select(NewSong.state, func.count()).group_by(NewSong.state)).all())
    return {"songs": [_row(s) for s in rows], "total": total, "page": search.page, "size": search.size,
            "counts": {s: counts.get(s, 0) for s in ("new", "ready", "skip")}, "tags": get_vocab().music.conditionTags}


class Heard(BaseModel):
    state: Literal["new", "ready", "skip"]
    tags: Tags = []


@router.post("/api/admin/new-songs/{song_id}")
def set_song(song_id: SongId, heard: Heard, admin: AdminWrite, session: Session = Depends(get_session)):
    """`ready`: an admin listened and says how it sounds (one trait at least). `skip`: never recommended. `new`: undecided again."""
    song = session.get(NewSong, song_id, with_for_update=True)
    if song is None:
        raise HTTPException(404, "곡을 찾지 못했어요.")
    tags = _known_tags(heard.tags)
    if heard.state == "ready" and not tags:
        raise HTTPException(422, "들어 본 느낌을 하나 이상 골라 주세요.")
    song.state, song.tags = heard.state, tags if heard.state == "ready" else []
    audit(session, admin, f"song_{heard.state}", "new_song", song.id, name=f"{song.title} - {song.artist}", tags=song.tags)
    session.commit()
    return _row(song)


class NewEntry(BaseModel):
    title: Name
    artist: Name
    released: date
    tags: Tags = Field(min_length=1)


@router.post("/api/admin/new-songs")
def add_song(entry: NewEntry, admin: AdminWrite, session: Session = Depends(get_session)):
    """A song the data lacks, typed in by the admin who listened to it."""
    if not date(1900, 1, 1) <= entry.released <= today_kst():
        raise HTTPException(422, "발매일은 오늘까지만 넣을 수 있어요.")
    song = NewSong(id=f"own-{uuid.uuid4()}", title=entry.title, artist=entry.artist, released=entry.released, established=True, state="ready",
                   tags=_known_tags(entry.tags), source="own")
    session.add(song)
    audit(session, admin, "song_add", "new_song", song.id, name=f"{song.title} - {song.artist}", tags=song.tags)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "이미 있는 곡이에요. 목록에서 찾아 주세요.") from None
    return _row(song)
