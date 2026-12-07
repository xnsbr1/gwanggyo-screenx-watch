import argparse
from datetime import date, datetime
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from watch import Scripts, artifact, matched, public_json

SOURCE = "https://moviebara.com/cinema/cgv-gwanggyo"
BOOKING = "https://cgv.co.kr/cnm/movieBook/movie?movNo=30001943"
START = date(2026, 12, 20)
MOVIE_PATH = "/movie/284714"
STATE = Path(__file__).parent / "docs" / "status.json"
SEOUL = ZoneInfo("Asia/Seoul")
DAY = re.compile(r"^(\d{1,2})/(\d{1,2})\([월화수목금토일]\)\s*상영시간표")
SHOW = re.compile(r"^(\d{2}:\d{2})(?:\(\+1\))?\s*·.*·\s*ScreenX\s*$", re.I)


class CinemaSchedule(HTMLParser):
    def __init__(self):
        super().__init__()
        self.element = None
        self.text = []
        self.movie_path = None
        self.items = []
        self.is_cinema = False
        self.updated = None

    def handle_starttag(self, tag, attrs):
        if tag in {"h1", "h2", "h3", "p"}:
            self.element, self.text, self.movie_path = tag, [], None
        elif tag == "a" and self.element == "h3":
            self.movie_path = dict(attrs).get("href")
        elif tag == "br" and self.element == "p":
            self.text.append("\n")

    def handle_data(self, data):
        if self.element:
            self.text.append(data)

    def handle_endtag(self, tag):
        if tag != self.element:
            return
        value = "".join(self.text).strip()
        self.element = None
        if tag == "h1":
            self.is_cinema |= value == "CGV광교 상영시간표"
        if tag == "p":
            stamp = re.search(r"상영시간표 (\d{1,2}월 \d{1,2}일 \d{2}:\d{2}) 기준", value)
            if stamp:
                self.updated = stamp.group(1)
        self.items.append((tag, value, self.movie_path))


def parse_schedule(html, today):
    page = CinemaSchedule()
    page.feed(html)
    day = None
    movie = False
    coverage = []
    dates = {}
    for tag, value, link in page.items:
        if tag == "h2":
            match = DAY.match(value)
            day = None
            movie = False
            if match:
                month, number = map(int, match.groups())
                year = today.year + (1 if today.month == 12 and month == 1 else 0)
                day = date(year, month, number)
                coverage.append(day.isoformat())
        elif tag == "h3":
            movie = link == MOVIE_PATH
        elif tag == "p" and movie and day and day >= START:
            times = [line.split(" ·", 1)[0] for line in value.splitlines() if SHOW.fullmatch(line.strip())]
            if times:
                dates.setdefault(day.isoformat(), set()).update(times)
            movie = False
    if not page.is_cinema or not coverage or not page.updated:
        raise ValueError("공개 시간표 형식을 확인할 수 없습니다.")
    return {day: sorted(times) for day, times in dates.items()}, sorted(set(coverage)), page.updated


def full_schedule(table, today, updated):
    if table.get("cinema", {}).get("cinema_code") != "0257":
        raise ValueError("광교 지점 확인 실패")
    rows = table.get("screenings")
    if not rows or not all(row.get("cinema_code") == "0257" and row.get("cinema_name") == "CGV광교" for row in rows):
        raise ValueError("광교 회차 확인 실패")
    rule = {"movie": "284714", "format": "ScreenX", "start": START.isoformat()}
    bookings = {}
    dates = matched(rows, rule, today, bookings)
    coverage = sorted({row["play_date"] for row in rows if row["play_date"] >= today.isoformat()})
    return dates, coverage, updated, bookings


def read_schedule(today, fixture):
    if fixture is None:
        try:
            manifest = public_json("manifest.json")
            table = artifact(manifest, "cinemas/0257.json")
            stamps = manifest.get("source_updated_at")
            stamp = stamps.get("screenings") if isinstance(stamps, dict) else stamps
            updated = datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(SEOUL).strftime("%m월 %d일 %H:%M") if stamp else None
            return full_schedule(table, today, updated)
        except (KeyError, OSError, ValueError, TypeError):
            pass
    html = fixture.read_text() if fixture else fetch_html()
    for kind, table in Scripts(html).values:
        if kind == "cinema-timetable":
            return full_schedule(table, today, None)
    if fixture:
        dates, coverage, updated = parse_schedule(html, today)
        return dates, coverage, updated, None
    raise ValueError("전체 관람일의 상세 회차를 확인할 수 없습니다.")


def fetch_html():
    request = Request(SOURCE, headers={"User-Agent": "GwanggyoScreenXWatch/1.0"})
    with urlopen(request, timeout=25) as response:
        return response.read().decode("utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", type=Path)
    parser.add_argument("--state", type=Path, default=STATE)
    parser.add_argument("--now")
    parser.add_argument("--scheduled", action="store_true")
    args = parser.parse_args()
    now = datetime.fromisoformat(args.now).astimezone(SEOUL) if args.now else datetime.now(SEOUL)
    state = json.loads(args.state.read_text()) if args.state.exists() else {"dates": {}}
    checked = now.isoformat(timespec="seconds")
    chosen = os.getenv("SELECTED_INTERVAL", "")
    if chosen in {"5", "10", "15", "30", "60"}:
        state["configured_interval"] = chosen
    value = state.get("configured_interval") or os.getenv("CHECK_INTERVAL_MINUTES", "")
    interval = int(value) if value in {"5", "10", "15", "30", "60"} else 5
    previous = state.get("checked")
    if args.scheduled and previous:
        # The workflow ticks every five minutes. Allow small scheduling drift.
        elapsed = (now - datetime.fromisoformat(previous)).total_seconds()
        if elapsed < (interval - 1) * 60:
            return
    new_dates = []
    success = True
    try:
        dates, coverage, updated, bookings = read_schedule(now.date(), args.html)
        # A wider data source can include dates that were already on sale.
        first_full = bookings is not None and not state.get("full_schedule_initialized")
        for day, times in dates.items():
            entry = state["dates"].get(day)
            if entry is None:
                entry = {
                    "first_seen": checked,
                    "baseline": not bool(state.get("last_success")) or first_full,
                }
                state["dates"][day] = entry
                if not entry["baseline"]:
                    new_dates.append(day)
            entry["times"] = times
            if bookings is not None:
                entry["bookings"] = bookings[day]
            entry["booking"] = BOOKING + "&" + urlencode(
                {"scnYmd": day.replace("-", ""), "siteNm": "광교", "siteNo": "0257"}
            )
        if bookings is not None:
            state["full_schedule_initialized"] = True
        state["last_success"] = checked
        state["source_updated"] = updated
        state["coverage"] = coverage
        state["current_dates"] = sorted(dates)
    except (ValueError, OSError, TypeError, KeyError) as error:
        print(f"공개 시간표 조회 실패: {error}", file=sys.stderr)
        success = False
    state["checked"] = checked
    state["interval_minutes"] = interval
    state["ok"] = success
    args.state.parent.mkdir(parents=True, exist_ok=True)
    temp = args.state.with_suffix(".tmp")
    temp.write_text(json.dumps(state, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    temp.replace(args.state)
    if new_dates:
        summary = os.getenv("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as output:
                for day in new_dates:
                    entry = state["dates"][day]
                    output.write(f"- 새 관람일 {day} · {', '.join(entry['times'])} · [CGV 예매]({entry['booking']})\n")
        print("새 관람일:", ", ".join(new_dates))


if __name__ == "__main__":
    main()
