"""New songs (2026-12-03): what the extractor keeps of a MusicBrainz dump, which requests get them, and what an admin decides."""
from datetime import date, timedelta

import pytest

from app import ai_engine
from app.cli.new_songs import TABLES, abroad, extract, load
from app.models import AdminAudit, Item, NewSong, RecommendationLog, User
from app.new_songs import find_new, nothing_else, today_kst, wants_new
from app.routes.reports import require_admin, require_admin_write
from app.schemas import RecommendRequest
from app.song_store import FOUND, MISSING, UNKNOWN
from tests.test_ai_engine import FakeModel, catalog, client_for, pick  # noqa: F401 - `catalog` is a fixture


@pytest.mark.parametrize("text", ["최신 노래 추천해줘", "신곡 알려줘", "새로 나온 한국 노래", "요즘 나온 노래 5곡 추천해줘", "이번 달에 나온 곡 있어?", "최신 K-POP 추천", "최신곡 틀어줘", "최신 가요 좀 들려줘", "이번 주 신곡", "올해 신곡 추천해줘"])
def test_a_sentence_asking_only_for_new_songs(text):
    assert wants_new(text) and nothing_else(text)


@pytest.mark.parametrize("text", ["최신 댄스곡", "잔잔한 신곡", "아이유 신곡", "요즘 나온 노래 중에 운동할 때 들을 거", "비 오는 날 최신 노래"])
def test_words_left_over_are_not_ignored(text):
    assert wants_new(text) and not nothing_else(text)


@pytest.mark.parametrize("text", ["요즘 유행하는 노래 들려줘", "최신 팝송", "최신곡 말고 옛날 노래", "일본 신곡", "비 오는 밤 노래", "2000년대 발라드"])
def test_other_requests_stay_with_the_ai(text):
    assert not wants_new(text)


TODAY = today_kst()


class Listed:
    """A store that lists everything."""
    def check(self, asked):
        return [FOUND] * len(asked)

    def rank(self, picks):
        return picks


def song(n, *, state="new", tags=(), days=5, established=True, title=None, artist=None):
    return NewSong(id=f"mb-00000000-{n:04d}", title=title or f"신곡{n}", artist=artist or f"가수{n}", released=TODAY - timedelta(days=days), established=established,
                   state=state, tags=list(tags), source="musicbrainz")


@pytest.fixture
def songs(catalog, monkeypatch):  # noqa: F811
    catalog.query(NewSong).delete()
    catalog.commit()
    monkeypatch.setattr(ai_engine, "song_store", lambda: Listed())
    yield catalog
    catalog.query(NewSong).delete()
    catalog.commit()


def ask(raw="최신 노래 추천해줘", **more):
    return RecommendRequest(category="music", raw=raw, **more)


def test_listened_songs_come_first_then_the_newest_by_artists_with_earlier_releases(songs):
    songs.add_all([song(1, days=1), song(2, days=2, established=False), song(3, days=3, state="skip"), song(4, days=200, state="ready", tags=["차분함"]), song(5, days=9),
                   song(6, days=-3), song(7, days=10, artist="가수1"), song(8, days=300)])
    songs.commit()
    assert [s.title for s in find_new(songs, ask(), 5, Listed())] == ["신곡4", "신곡1", "신곡5"]  # one per artist, nothing unheard past 120 days, nothing from the future


def test_an_unheard_song_the_store_does_not_list_is_left_out(songs):
    songs.add_all([song(1, days=1), song(2, days=2)])
    songs.commit()

    class Store:
        def check(self, asked):
            return [MISSING if title == "신곡1" else FOUND for title, _ in asked]
    assert [s.title for s in find_new(songs, ask(), 5, Store())] == ["신곡2"]
    Store.check = lambda self, asked: [UNKNOWN] * len(asked)
    assert find_new(songs, ask(), 5, Store()) == [] and find_new(songs, ask(), 5, None) == []  # nobody confirmed them


def test_a_mood_or_an_exclusion_takes_only_listened_songs(songs):
    songs.add_all([song(1), song(2, state="ready", tags=["차분함", "보컬"]), song(3, state="ready", tags=["활기참"]), song(4, state="ready", tags=["차분함", "연주곡"])])
    songs.commit()
    calm = {"tags": ["차분함"], "excluded": []}
    assert {s.title for s in find_new(songs, ask("잔잔한 최신곡", conditions=calm), 5)} == {"신곡2", "신곡4"}
    assert [s.title for s in find_new(songs, ask("보컬 없는 신곡", conditions={"tags": [], "excluded": ["보컬"]}), 5)] == ["신곡4"]
    assert find_new(songs, ask("최신 댄스곡"), 5, Listed()) == []  # a word nobody read: the AI answers
    assert find_new(songs, ask("아이유의 잔잔한 최신곡", conditions=calm), 5) == []
    assert find_new(songs, ask("잔잔한 최신 댄스곡", conditions=calm), 5) == []


def test_this_month_is_this_month(songs):
    middle = TODAY.replace(day=15)
    songs.add_all([NewSong(id="mb-00000000-0001", title="이달", artist="가", released=middle.replace(day=2), established=True, state="new", tags=[], source="musicbrainz"),
                   NewSong(id="mb-00000000-0002", title="지난달", artist="나", released=middle.replace(day=1) - timedelta(days=1), established=True, state="new", tags=[], source="musicbrainz")])
    songs.commit()
    assert [s.title for s in find_new(songs, ask("이번 달에 나온 노래 추천해줘"), 5, Listed(), middle)] == ["이달"]


def test_a_song_left_out_does_not_come_back_from_the_ai(songs):
    songs.add(song(1, state="skip", title="뺀 곡", artist="가"))
    songs.commit()
    with client_for(songs, FakeModel({"picks": [pick("뺀  곡!", "가"), pick("다른 곡", "나")]})) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "비 오는 밤 노래", "count": 1}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["다른 곡"]


def test_the_route_answers_without_a_model_and_seen_songs_do_not_return(songs):
    songs.add_all([song(n, days=n) for n in range(1, 8)])
    songs.commit()
    model = FakeModel({"picks": [pick("AI 곡")]})
    body = {"category": "music", "raw": "최신 노래 추천해줘", "years": {"from": TODAY.year - 2}}
    with client_for(songs, model) as client:
        first = client.post("/api/recommend", json=body).json()
        ids = [r["item"]["id"] for r in first["results"]]
        again = client.post("/api/recommend", json={**body, "seenIds": ids}).json()
    assert [r["item"]["name"] for r in first["results"]] == [f"신곡{n}" for n in range(1, 6)] and model.payloads == []
    assert first["meta"]["fresh"] == 5 and first["results"][0]["item"]["released"] == (TODAY - timedelta(days=1)).isoformat()
    assert "나온 곡이에요" in first["results"][0]["contextReason"] and "aiPick" not in first["results"][0]
    assert [r["item"]["name"] for r in again["results"]] == ["신곡6", "신곡7"] and model.payloads == []  # short, but the AI's songs would be old
    assert songs.get(Item, ids[0]).source == "open_data"


def test_the_ai_fills_what_listened_songs_do_not_when_something_is_excluded(songs):
    songs.add(song(1, state="ready", tags=["차분함", "연주곡"]))
    songs.commit()
    model = FakeModel({"picks": [pick("AI 곡 하나", "가"), pick("AI 곡 둘", "나")]})
    with client_for(songs, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "보컬 없는 신곡", "count": 3, "conditions": {"tags": [], "excluded": ["보컬"]}}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["신곡1", "AI 곡 하나", "AI 곡 둘"]
    assert answer["meta"]["fresh"] == 1 and answer["meta"]["engine"] == "ai" and answer["results"][0]["item"]["tags"] == ["차분함", "연주곡"]
    assert songs.query(RecommendationLog).one().result_ids == [r["item"]["id"] for r in answer["results"]] and "complete" not in answer


class Guess:
    model = "fake-llm"

    def __init__(self, ids):
        self.ids, self.payloads = ids, []

    def generate_json(self, system, payload, schema):
        self.payloads.append(payload)
        titles = {c["title"]: c["id"] for c in payload["candidates"]}
        return {"picks": [{"id": titles[t] if t in titles else 99, "reason": "평소 밝은 댄스곡"} for t in self.ids]}


def test_a_mood_with_too_few_listened_songs_takes_what_the_model_guesses_from_the_recent_list(songs):
    """2026-12-06: "최신 노래 중에 신나는 노래" had no listened song, and the AI answered with 2024's songs."""
    songs.add_all([song(1, state="ready", tags=["활기참"]), song(2, days=2), song(3, days=3), song(4, days=4, established=False), song(5, days=200), song(6, days=6, state="skip")])
    songs.commit()
    lively = {"tags": ["활기참"], "excluded": []}
    model = Guess(["신곡3", "신곡2", "없는 곡"])
    guessed: set[str] = set()
    found = find_new(songs, ask("최신 노래 중에 신나는 노래", conditions=lively), 5, Listed(), model=model, guessed=guessed)
    assert [s.title for s in found] == ["신곡1", "신곡3", "신곡2"]
    assert {c["title"] for c in model.payloads[0]["candidates"]} == {"신곡2", "신곡3"}  # not listened again, nobody unknown, nothing old or left out
    assert guessed == {found[1].id, found[2].id}
    with client_for(songs, Guess(["신곡3"])) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "최신 노래 중에 신나는 노래", "count": 5, "conditions": lively}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["신곡1", "신곡3"]  # fewer, not old songs
    assert "AI가 짐작" in answer["results"][1]["contextReason"] and "AI가 짐작" not in answer["results"][0]["contextReason"]


def test_an_artist_the_sentence_names_keeps_the_choice_to_that_artist(songs):
    songs.add_all([song(1, days=2, artist="정승환"), song(2, days=200, artist="정승환"), song(3, days=1, artist="다른 가수"), song(4, days=400, artist="정승환")])
    songs.commit()
    model = Guess(["신곡1", "신곡2"])
    found = find_new(songs, ask("정승환 최신곡 추천해줘"), 5, Listed(), model=model)
    assert [s.title for s in found] == ["신곡1", "신곡2"] and {c["title"] for c in model.payloads[0]["candidates"]} == {"신곡1", "신곡2"}
    assert find_new(songs, ask("최신 댄스곡"), 5, Listed(), model=Guess([])) == []  # nothing fits: the AI answers


def test_the_guess_keeps_listened_songs_when_the_model_fails_and_unheard_ones_need_the_store(songs):
    songs.add_all([song(1, state="ready", tags=["활기참"]), song(2, days=2), song(3, days=3, artist="노을")])
    songs.commit()
    lively = ask("노을 질 때 듣는 신나는 최신곡", conditions={"tags": ["활기참"], "excluded": []})
    assert [s.title for s in find_new(songs, lively, 5, Listed(), model=FakeModel(TimeoutError()))] == ["신곡1"]
    assert [s.title for s in find_new(songs, lively, 5, Listed(), model=FakeModel({"picks": [{"id": True}, {"id": [1]}, "x"]}))] == ["신곡1"]
    model = Guess(["신곡2", "신곡3"])
    assert [s.title for s in find_new(songs, lively, 5, None, model=model)] == ["신곡1"]  # nobody confirmed them
    assert {c["title"] for c in model.payloads[0]["candidates"]} == {"신곡2", "신곡3"}  # 노을 is a word here, not the artist


def test_an_admin_says_how_a_song_sounds_and_only_an_admin(songs):
    songs.add(song(1))
    admin = User(email="op@example.com", password_hash="x", name="운영자", is_admin=True)
    songs.add(admin)
    songs.commit()
    try:
        with client_for(songs, None) as client:
            assert client.post("/api/admin/new-songs/search", json={}).status_code in (401, 503)
            client.app.dependency_overrides[require_admin] = lambda: admin
            client.app.dependency_overrides[require_admin_write] = lambda: admin
            path = "/api/admin/new-songs/mb-00000000-0001"
            assert client.post(path, json={"state": "ready", "tags": []}).status_code == 422
            assert client.post(path, json={"state": "ready", "tags": ["없는 특징"]}).status_code == 422
            assert client.post(path, json={"state": "ready", "tags": ["보컬", "연주곡"]}).status_code == 422
            assert client.post(path, json={"state": "ready", "tags": ["차분함"]}).json()["tags"] == ["차분함"]
            own = {"title": "직접 넣은 곡", "artist": "새 가수", "released": TODAY.isoformat(), "tags": ["활기참"]}
            assert client.post("/api/admin/new-songs", json=own).json()["state"] == "ready"
            assert client.post("/api/admin/new-songs", json=own).status_code == 409
            assert client.post("/api/admin/new-songs", json={**own, "title": "내일 곡", "released": (TODAY + timedelta(days=1)).isoformat()}).status_code == 422
            assert client.post("/api/admin/new-songs/search", json={"state": "ready"}).json()["counts"] == {"new": 0, "ready": 2, "skip": 0}
        assert {a.action for a in songs.query(AdminAudit)} >= {"song_ready", "song_add"}
    finally:
        songs.rollback()
        songs.query(AdminAudit).delete()
        songs.query(User).filter(User.email == "op@example.com").delete()
        songs.commit()


def test_loading_again_keeps_what_an_admin_chose(songs):
    songs.add_all([song(1, state="ready", tags=["차분함"]), song(2), song(3, days=500), song(4, days=500, state="skip"), song(5)])
    songs.commit()
    row = lambda n, title: {"id": f"mb-00000000-{n:04d}", "title": title, "artist": f"가수{n}", "released": TODAY.isoformat(), "kind": "Single", "established": True}  # noqa: E731
    assert load(songs, [row(1, "바뀐 제목"), row(2, "고친 제목"), row(9, "새 곡"), {**row(10, "신곡1"), "artist": "가수1"}]) == (1, 1)
    titles = {s.id[-1]: (s.title, s.state) for s in songs.query(NewSong)}
    assert titles == {"1": ("신곡1", "ready"), "2": ("고친 제목", "new"), "9": ("새 곡", "new"), "4": ("신곡4", "skip")}  # the old unheard one is gone, and the one the file no longer has


def test_a_song_with_a_new_id_stays_and_a_broken_file_removes_nothing(songs):
    row = lambda n, title: {"id": f"mb-{n}", "title": title, "artist": "가수", "released": TODAY.isoformat(), "kind": "Single", "established": True}  # noqa: E731
    load(songs, [row(n, f"곡{n}") for n in range(6)])
    assert load(songs, [row(n, f"곡{n}") for n in range(5)] + [row(99, "곡5")]) == (1, 0)
    assert load(songs, [row(0, "곡0")]) == (0, 0) and songs.query(NewSong).count() == 6


def test_the_extractor_keeps_one_song_per_new_korean_release(tmp_path):
    tables = {t: [] for t in TABLES}
    tables["iso_3166_1"] = [["1", "KR"], ["2", "JP"]]
    tables["release_status"] = [["1", "Official"], ["4", "Pseudo-Release"]]
    tables["release_group_primary_type"] = [["1", "Album"], ["2", "Single"], ["3", "EP"], ["11", "Other"]]
    artist = lambda i, area: [str(i), f"g{i}", f"가수{i}", "", *["\\N"] * 7, area]  # noqa: E731
    tables["l_area_area"] = [["1", "1", "1", "9"]]  # 9 (a city) is in 1
    tables["artist"] = [artist(1, "9"), artist(2, "2")]
    tables["artist_credit"] = [["1", "가수1"], ["2", "가수2"], ["3", "가수1 & 가수2"]]
    tables["artist_credit_name"] = [["1", "0", "1"], ["2", "0", "2"], ["3", "0", "1"], ["3", "1", "2"]]
    groups = [  # id, title, credit, type
        (1, "옛날 앨범", "1", "1"), (2, "새 싱글", "1", "2"), (3, "새 EP", "1", "3"), (4, "일본 곡", "2", "2"), (5, "함께", "3", "2"), (6, "라이브 모음", "1", "1"),
        (7, "재발매", "1", "2"), (8, "타이틀 없는 EP", "1", "3"), (9, "새 싱글", "1", "1"), (10, "날짜 흐림", "1", "2"), (11, "새 싱글 (Inst.)", "1", "2"), (12, "다시 실은 곡", "1", "1")]
    tables["release_group"] = [[str(i), f"rg{i:08d}", name, credit, kind] for i, name, credit, kind in groups]
    tables["release_group_secondary_type_join"] = [["6", "1"]]
    tables["release"] = [[str(i), f"r{i}", name, credit, str(i), "1"] for i, name, credit, _ in groups] + [["70", "r70", "재발매", "1", "7", "1"], ["100", "r100", "날짜 흐림", "1", "10", "1"]]
    when = {1: "2019", 2: "2026", 3: "2026", 4: "2026", 5: "2026", 6: "2026", 7: "2026", 8: "2026", 9: "2026", 10: "2026", 11: "2026", 12: "2026"}
    tables["release_country"] = [[str(i), "1", y, "10", str(i)] for i, y in when.items()]
    tables["release_unknown_country"] = [["70", "2015", "3", "1"], ["100", "2020", "\\N", "\\N"]]
    tables["medium"] = [[str(i), str(i), "1"] for i in range(1, 13)]
    track = lambda i, medium, pos, name, credit="1", recording=None: [str(i), f"t{i}", str(recording or i), str(medium), str(pos), str(pos), name, credit]  # noqa: E731
    tables["track"] = [track(1, 1, 1, "옛날 곡"), track(2, 2, 1, "새 싱글"), track(3, 2, 2, "새 싱글 (Inst.)"), track(4, 3, 1, "다른 곡"), track(5, 3, 2, "새 EP"), track(6, 4, 1, "일본 곡", "2"),
                       track(7, 5, 1, "함께", "3"), track(8, 6, 1, "라이브"), track(9, 7, 1, "재발매"), track(10, 8, 1, "첫 곡"), track(11, 9, 1, "새 싱글"), track(12, 10, 1, "날짜 흐림"),
                       track(13, 11, 1, "새 싱글 (Inst.)"), track(14, 12, 1, "다시 실은 곡", recording=1)]  # the recording of 2019's 옛날 곡
    for name, lines in tables.items():
        (tmp_path / name).write_text("".join("\t".join(line) + "\n" for line in lines), encoding="utf-8", newline="\n")
    found = extract(tmp_path, date(2026, 1, 1))
    assert [(s["title"], s["artist"], s["released"]) for s in found] == [("새 EP", "가수1", "2026-10-03"), ("새 싱글", "가수1", "2026-10-02")]


def test_titles_in_japanese_or_chinese_are_left_out():
    assert all(abroad(t) for t in ("メリキス", "歩幅", "四月的漂流 (April Drift)", "Cappuccino (中文版)", "Catalepsy (カナシバリ)"))
    assert not any(abroad(t) for t in ("ON(百)", "PARADE (生)", "이야기(迷中眞)", "물음표", "ADDICTED"))
