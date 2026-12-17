"""Notices (2026-12-18): an admin writes them in the console; everyone reads the published ones that have started."""
from datetime import datetime, timedelta, timezone

import pytest

from app.models import AdminAudit, Notice, User
from app.routes.reports import require_admin, require_admin_write
from tests.test_ai_engine import client_for


@pytest.fixture
def board(db_session):
    db_session.query(Notice).delete()
    admin = User(email="notice-op@example.com", password_hash="x", name="운영자", is_admin=True)
    db_session.add(admin)
    db_session.commit()
    yield db_session, admin
    db_session.rollback()
    db_session.query(Notice).delete()
    db_session.query(AdminAudit).delete()
    db_session.query(User).filter(User.email == "notice-op@example.com").delete()
    db_session.commit()


def at(days: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def test_only_an_admin_writes_and_everyone_reads_what_is_published(board):
    session, admin = board
    with client_for(session, None) as client:
        assert client.post("/api/admin/notices", json={"title": "t", "body": "b"}).status_code in (401, 503)
        assert client.get("/api/notices").json() == {"notices": []}
        client.app.dependency_overrides[require_admin] = lambda: admin
        client.app.dependency_overrides[require_admin_write] = lambda: admin

        draft = client.post("/api/admin/notices", json={"title": "임시 글", "body": "아직 비공개"}).json()
        live = client.post("/api/admin/notices", json={"title": "점검 안내", "body": "첫 문단\n\n- 하나\n- 둘", "banner": "오늘 밤 점검해요",
                                                       "state": "published", "showFrom": at(-1), "bannerUntil": at(1)}).json()
        later = client.post("/api/admin/notices", json={"title": "예약 글", "body": "내일 보여요", "state": "published", "showFrom": at(1)}).json()
        pinned = client.post("/api/admin/notices", json={"title": "고정 글", "body": "맨 위", "state": "published", "pinned": True, "showFrom": at(-3)}).json()
        assert draft["state"] == "draft" and live["bannerUntil"] and pinned["pinned"]

        public = client.get("/api/notices")
        assert public.headers["cache-control"] == "no-cache"
        assert [n["title"] for n in public.json()["notices"]] == ["고정 글", "점검 안내"]  # no draft, nothing yet to come
        assert "state" not in public.json()["notices"][0]
        assert {n["title"] for n in client.get("/api/admin/notices").json()["notices"]} == {"임시 글", "점검 안내", "예약 글", "고정 글"}

        edited = client.post(f"/api/admin/notices/{draft['id']}", json={"title": "이제 공개", "body": "고쳤어요", "state": "published"}).json()
        assert edited["state"] == "published" and edited["title"] == "이제 공개"
        now_live = client.post(f"/api/admin/notices/{later['id']}", json={"title": "예약 글", "body": "지금 보여요", "state": "published"}).json()
        assert now_live["postedAt"] < at(0)  # clearing the time publishes now, not at the old schedule
        assert "예약 글" in [n["title"] for n in client.get("/api/notices").json()["notices"]]
        assert client.post(f"/api/admin/notices/{later['id']}/delete").status_code == 204
        assert client.post(f"/api/admin/notices/{later['id']}/delete").status_code == 404
        assert len(client.get("/api/admin/notices").json()["notices"]) == 3
    assert [a.action for a in session.query(AdminAudit).order_by(AdminAudit.id)][-2:] == ["notice_edit", "notice_delete"]


def test_what_a_notice_must_hold(board):
    session, admin = board
    with client_for(session, None) as client:
        client.app.dependency_overrides[require_admin_write] = lambda: admin
        post = lambda **body: client.post("/api/admin/notices", json={"title": "제목", "body": "본문", **body}).status_code  # noqa: E731
        assert post(title="  ") == 422 and post(body="") == 422 and post(title="가" * 81) == 422 and post(banner="가" * 101) == 422
        assert post(state="hidden") == 422
        assert post(showFrom="2027-01-18T00:00:00") == 422  # a time with no zone is refused, not guessed
        assert post(banner="배너", showFrom=at(0), bannerUntil=at(-1)) == 422
        assert post(showFrom="2027-01-18T00:00:00+09:00") == 200
        without = client.post("/api/admin/notices", json={"title": "배너 없음", "body": "본문", "bannerUntil": at(2)}).json()
        assert without["bannerUntil"] is None  # an end for a banner that is not there is dropped
        assert client.post("/api/admin/notices/not-a-uuid", json={"title": "t", "body": "b"}).status_code == 422
