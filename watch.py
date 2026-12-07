"""Search catalog and personal watch rules for the GitHub Pages monitor."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

BASE = "https://moviebara.com"
DATA = "https://data.moviebara.com/"
DOCS = Path(__file__).parent / "docs"
KST = ZoneInfo("Asia/Seoul")
FORMATS = {"전체", "ScreenX", "IMAX", "4DX", "Dolby Cinema"}
INTERVALS = (5, 10, 15, 30, 60)


def read_page(path):
    with urlopen(Request(BASE + path, headers={"User-Agent": "CinemaWatch/2.0"}), timeout=12) as response:
        return response.read().decode()


def public_json(path):
    req = Request(DATA + path, headers={"User-Agent": "CinemaWatch/2.0"})
    with urlopen(req, timeout=12) as response:
        return json.load(response)


def artifact(manifest, name):
    path = manifest["artifacts"][name]["key"]
    if not re.fullmatch(r"objects/[a-f0-9]{64}\.json", path):
        raise ValueError("목록 주소 오류")
    return public_json(path)


class Scripts(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.kind = None
        self.values = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            attrs = dict(attrs)
            self.kind = attrs.get("id") or attrs.get("type")

    def handle_endtag(self, tag):
        if tag == "script":
            self.kind = None

    def handle_data(self, value):
        if self.kind in ("application/ld+json", "cinema-timetable"):
            self.values.append((self.kind, json.loads(value)))


def directory(path, prefix):
    for _, data in Scripts(read_page(path)).values:
        if isinstance(data, dict) and data.get("@type") == "ItemList":
            entries = []
            for row in data["itemListElement"]:
                url = urlsplit(row["url"])
                key = url.path.removeprefix(prefix)
                if url.hostname == "moviebara.com" and url.path.startswith(prefix) and re.fullmatch(r"[\w%-]+", key):
                    entries.append({"id": key, "name": row["name"]})
            if entries:
                return entries
    raise ValueError("목록 형식 오류")


def write(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp.replace(path)


def refresh_catalog(today):
    path = DOCS / "catalog.json"
    catalog = json.loads(path.read_text())
    if catalog["updated"] != today:
        try:
            movies = directory("/movies", "/movie/")
            regions = directory("/cinemas", "/region/")
            def region_rows(region):
                return [dict(row, region=region["name"].removesuffix(" 영화관"))
                        for row in directory("/region/" + region["id"], "/cinema/")]
            with ThreadPoolExecutor(max_workers=3) as pool:
                cinemas = [row for group in pool.map(region_rows, regions) for row in group]
            index = artifact(public_json("manifest.json"), "cinemas/index.json")
            locations = {row["slug"]: row for row in index["cinemas"]}
            for cinema in cinemas:
                info = locations.get(cinema["id"], {})
                if info.get("address"):
                    cinema["area"] = " ".join(info["address"].split()[:4])
                if info.get("artifact_name"):
                    cinema["artifact"] = info["artifact_name"]
            catalog = dict(movies=movies, cinemas=cinemas, updated=today)
            write(path, catalog)
        except (OSError, ValueError, KeyError):
            print("검색 목록 갱신 보류")
    return catalog


def get_screenings(cinema):
    page = Scripts(read_page("/cinema/" + cinema["id"]))
    for kind, table in page.values:
        if kind == "cinema-timetable":
            code = table["cinema"]["cinema_code"]
            rows = table["screenings"]
            if not isinstance(rows, list) or not rows or not code:
                break
            if any(row.get("cinema_code") != code for row in rows):
                break
            if not any(row.get("cinema_name") == cinema["name"] for row in rows):
                break
            return [r for r in rows if r.get("cinema_name") == cinema["name"]]
    raise ValueError("상영시간표 확인 불가")


def matched(rows, rule, today, bookings=None):
    days = {}
    for row in rows:
        day = row["play_date"]
        if date.fromisoformat(day) < max(today, date.fromisoformat(rule["start"])):
            continue
        if str(row.get("movie_id")) != rule["movie"]:
            continue
        if rule["format"] != "전체" and (row.get("premium_format") or "").casefold() != rule["format"].casefold():
            continue
        time = row.get("start_dt") or ""
        if re.fullmatch(r"[0-2]\d:[0-5]\d", time) and row.get("url"):
            days.setdefault(day, set()).add(time)
            if bookings is not None:
                booking = {"url": row["url"], "room": row.get("screen_name") or ""}
                options = bookings.setdefault(day, {}).setdefault(time, [])
                if booking not in options:
                    options.append(booking)
    return {day: sorted(times) for day, times in sorted(days.items())}


def observe(entry, days, checked):
    baseline = "last_success" not in entry
    known = entry.setdefault("seen", {})
    for day in days:
        if day not in known:
            known[day] = {"first": checked, "sent": baseline}
    entry.update(current=days, last_success=checked, ok=True)


def main():
    now = datetime.now(KST)
    catalog = refresh_catalog(now.date().isoformat())
    raw = os.getenv("MOVIE_WATCHES")
    if not raw:
        return
    config = json.loads(raw)
    interval = config["interval"]
    if interval not in INTERVALS or len(config["rules"]) > 20:
        raise ValueError("알림 설정 범위 오류")
    path = DOCS / "watch-status.json"
    state = json.loads(path.read_text())
    if state.get("revision") == config["revision"] and state.get("checked"):
        elapsed = (now - datetime.fromisoformat(state["checked"])).total_seconds()
        if elapsed < (interval - 1) * 60:
            return
    cinemas = {row["id"]: row for row in catalog["cinemas"]}
    rules = config["rules"]
    for rule in rules:
        if not re.fullmatch(r"[a-zA-Z0-9-]{1,80}", rule["id"]) or rule["format"] not in FORMATS:
            raise ValueError("알림 조건 오류")
        date.fromisoformat(rule["start"])
    try:
        manifest = public_json("manifest.json") if rules else {}
    except (OSError, ValueError):
        manifest = {}
    def lookup(key):
        try:
            cinema = cinemas[key]
            if "artifact" in cinema and manifest:
                try:
                    table = artifact(manifest, cinema["artifact"])
                    code = table["cinema"]["cinema_code"]
                    if table["cinema"]["slug"] == key and table["screenings"] and all(
                        row.get("cinema_code") == code for row in table["screenings"]
                    ):
                        return table["screenings"]
                except (OSError, ValueError, TypeError, KeyError):
                    pass
            return get_screenings(cinema)
        except (OSError, KeyError, TypeError, ValueError):
            return None
    keys = sorted({r["cinema"] for r in rules})
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(zip(keys, pool.map(lookup, keys)))
    checked = now.isoformat(timespec="seconds")
    active = {}
    for rule in rules:
        entry = state["rules"].get(rule["id"], {})
        try:
            rows = results[rule["cinema"]]
            if rows is None:
                raise ValueError("조회 오류")
            bookings = {}
            observe(entry, matched(rows, rule, now.date(), bookings), checked)
            entry["bookings"] = bookings
        except (KeyError, ValueError, TypeError):
            entry["ok"] = False
        active[rule["id"]] = entry
    write(path, dict(revision=config["revision"], checked=checked, rules=active,
                     push_configured=bool(os.getenv("PHONE_PUSH"))))


if __name__ == "__main__":
    main()
