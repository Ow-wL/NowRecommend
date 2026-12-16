"""Error reports: anyone can send one; only an account marked admin can read or settle them."""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.ai_items import persist_picks
from app.auth import TokenSigner
from app.catalog import load_seed, seed_items
from app.db import get_session
from app.llm.free import FreePick
from app.main import create_app
from app.models import Item, Report, User
from app.ratelimit import LIMITED_PATHS
from app.routes.auth import get_signer
from app.vocab import get_vocab
from tests.conftest import needs_db

pytestmark = needs_db
SIGNER = TokenSigner("test-secret", ttl_seconds=3600)


@pytest.fixture
def client(db_session):
    seed_items(db_session, get_vocab(), load_seed())
    app = create_app()
    app.dependency_overrides[get_session] = lambda: db_session
    app.dependency_overrides[get_signer] = lambda: SIGNER
    with TestClient(app) as c:
        yield c


def account(session, admin=False) -> dict:
    user = User(email=f"{uuid.uuid4().hex}@example.com", name="n", password_hash="x", is_admin=admin)
    session.add(user)
    session.commit()
    return {"Authorization": f"Bearer {SIGNER.issue(str(user.id))}"}


def test_anyone_can_report_and_the_name_comes_from_the_server(client, db_session):
    answer = client.post("/api/reports", json={"itemId": "f13", "kind": "wrong_image", "note": "  다른 사진이에요 ", "itemName": "가짜 이름", "image": "https://evil.example/x.png"})
    assert answer.status_code == 201
    row = db_session.get(Report, uuid.UUID(answer.json()["id"]))
    assert row.item_name == "치킨" and row.note == "다른 사진이에요" and row.user_id is None and row.status == "open"


def test_bad_reports_are_refused(client):
    assert client.post("/api/reports", json={"itemId": "no-such-item", "kind": "other"}).status_code == 404
    assert client.post("/api/reports", json={"itemId": "f13", "kind": "made_up"}).status_code == 422
    assert client.post("/api/reports", json={"itemId": "f13", "kind": "other", "note": "가" * 301}).status_code == 422
    assert "/api/reports" in LIMITED_PATHS


def test_a_bad_token_only_makes_it_a_guests_report_and_a_member_is_remembered(client, db_session):
    assert client.post("/api/reports", json={"itemId": "f13", "kind": "other"}, headers={"Authorization": "Bearer junk"}).status_code == 201
    member = client.post("/api/reports", json={"itemId": "f13", "kind": "other"}, headers=account(db_session)).json()["id"]
    assert db_session.get(Report, uuid.UUID(member)).user_id is not None


def test_only_an_admin_reads_and_settles(client, db_session):
    report = client.post("/api/reports", json={"itemId": "f13", "kind": "wrong_image"}).json()["id"]
    member, admin = account(db_session), account(db_session, admin=True)
    for headers, code in (({}, 401), ({"Authorization": "Bearer junk"}, 401), (member, 403)):
        assert client.get("/api/admin/reports", headers=headers).status_code == code
        assert client.post(f"/api/admin/reports/{report}", json={"status": "resolved"}, headers=headers).status_code == code
    assert db_session.get(Report, uuid.UUID(report)).status == "open"
    listed = client.get("/api/admin/reports", headers=admin).json()
    assert listed["counts"]["open"] >= 1 and any(r["id"] == report and r["item"]["name"] == "치킨" and r["byMember"] is False for r in listed["reports"])
    settled = client.post(f"/api/admin/reports/{report}", json={"status": "resolved"}, headers=admin).json()
    assert settled["status"] == "resolved" and settled["resolvedAt"]
    assert report not in [r["id"] for r in client.get("/api/admin/reports", headers=admin).json()["reports"]]
    assert report in [r["id"] for r in client.get("/api/admin/reports?status=resolved", headers=admin).json()["reports"]]
    assert client.post(f"/api/admin/reports/{report}", json={"status": "open"}, headers=admin).json()["resolvedAt"] is None
    assert client.post(f"/api/admin/reports/{uuid.uuid4()}", json={"status": "open"}, headers=admin).status_code == 404


def test_signing_up_cannot_make_an_admin(client, db_session):
    answer = client.post("/api/auth/signup", json={"email": f"{uuid.uuid4().hex}@example.com", "password": "password1", "name": "n", "isAdmin": True, "is_admin": True})
    assert answer.status_code == 201 and "isAdmin" not in answer.json()["user"]
    assert not db_session.scalar(select(User).where(User.email == answer.json()["user"]["email"])).is_admin


def test_dropping_a_borrowed_picture_lasts_through_the_next_pick_and_only_applies_to_ai_picks(client, db_session):
    pick = FreePick("간장 반반 콤보", "교촌 · 치킨", "t", "c", "high", [], [], "치킨")
    row = persist_picks(db_session, "food", [pick])[0]
    assert row.parent_id == "f13"
    report = client.post("/api/reports", json={"itemId": row.id, "kind": "wrong_image"}).json()["id"]
    admin = account(db_session, admin=True)
    assert next(r for r in client.get("/api/admin/reports", headers=admin).json()["reports"] if r["id"] == report)["canDropImage"] is True
    done = client.post(f"/api/admin/reports/{report}", json={"status": "resolved", "dropImage": True}, headers=admin).json()
    assert done["canDropImage"] is False and "parentId" not in done["item"]
    assert persist_picks(db_session, "food", [pick])[0].parent_id == ""
    assert "parentId" not in client.post("/api/recommend", json={"category": "food", "engine": "catalog"}).json()["results"][0]["item"]
    plain = client.post("/api/reports", json={"itemId": "f13", "kind": "wrong_image"}).json()["id"]
    assert client.post(f"/api/admin/reports/{plain}", json={"dropImage": True}, headers=admin).status_code == 409


def test_deleting_an_account_keeps_the_report_without_its_author(client, db_session):
    user = User(email=f"{uuid.uuid4().hex}@example.com", name="n", password_hash="x")
    db_session.add(user)
    db_session.commit()
    headers = {"Authorization": f"Bearer {SIGNER.issue(str(user.id))}"}
    report = uuid.UUID(client.post("/api/reports", json={"itemId": "f13", "kind": "other"}, headers=headers).json()["id"])
    db_session.delete(user)
    db_session.commit()
    db_session.expire_all()
    assert db_session.get(Report, report).user_id is None
    assert db_session.get(Item, "f13") is not None


def test_a_repeated_report_and_a_pile_on_one_item_add_no_rows(client, db_session):
    """2026-11-17: the same thing said again answers with the report already open; one item holds at most OPEN_PER_ITEM open."""
    from app.routes.reports import OPEN_PER_ITEM

    from app.config import Settings, get_settings
    client.app.dependency_overrides[get_settings] = lambda: Settings(report_daily_per_address=100)  # one place says it all here
    item = db_session.scalars(select(Item.id).where(Item.status == "reviewed")).first()
    first = client.post("/api/reports", json={"itemId": item, "kind": "wrong_info", "note": "재료가 달라요"})
    again = client.post("/api/reports", json={"itemId": item, "kind": "wrong_info", "note": "재료가 달라요"})
    assert first.status_code == again.status_code == 201 and first.json()["id"] == again.json()["id"]
    assert client.post("/api/reports", json={"itemId": item, "kind": "wrong_image"}).json()["id"] != first.json()["id"]  # another complaint is another report
    for n in range(OPEN_PER_ITEM + 5):
        assert client.post("/api/reports", json={"itemId": item, "kind": "other", "note": f"다른 말 {n}"}).status_code == 201
    assert db_session.scalar(select(func.count()).select_from(Report).where(Report.item_id == item)) == OPEN_PER_ITEM


def test_a_borrowed_picture_must_show_the_same_food(db_session):
    # Reports of 2026-12-08: the model's "closest dish" lent 선지해장국's picture to 돼지국밥.
    from app.ai_items import borrows_from
    assert borrows_from("뿌링클", "BHC · 치킨", "치킨") and borrows_from("들기름 막국수", "한식 · 차가운 면", "막국수")
    assert not borrows_from("돼지국밥", "한식 · 국밥", "선지해장국") and not borrows_from("소고기 샤브샤브", "담백함 · 국물", "볶음밥")
    # The same food under another name or with more words keeps its picture (115 menus of 2026-12-16)
    for menu, dish in [("치즈버거 세트", "햄버거"), ("안심 스테이크", "소고기 스테이크"), ("차돌 평양냉면", "물냉면"),
                       ("모둠 스시 세트", "연어 초밥"), ("모둠 소바 정식", "메밀국수"), ("제육덮밥", "제육볶음"),
                       ("뼈해장국", "감자탕"), ("모둠 꼬치구이", "양꼬치"), ("모둠 감자튀김", "모둠 튀김"),
                       ("버섯 크림 리조토", "버섯 리조토")]:
        assert borrows_from(menu, "", dish), menu
    # ...but a look-alike does not
    for menu, dish in [("모둠 생선구이 정식", "보쌈"), ("토마토 해물 리조토", "버섯 리조토"), ("봉골레 파스타", "토마토 파스타"),
                       ("두부구이 정식", "두부 덮밥"), ("백숙", "삼계탕"), ("소고기 수육", "보쌈"), ("소고기 버섯 샤브샤브", "갈비탕")]:
        assert not borrows_from(menu, "", dish), menu
    pick = FreePick("모듬 생선구이 정식", "한식 · 생선구이", "t", "c", "high", [], [], "치킨")
    row = persist_picks(db_session, "food", [pick])[0]
    assert row.parent_id is None
    row.parent_id = "f13"  # a link saved before the rule
    db_session.commit()
    assert persist_picks(db_session, "food", [pick])[0].parent_id is None
