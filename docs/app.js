const byId = (id) => document.getElementById(id);
const refresh = byId("refresh");
const refreshRate = byId("refresh-rate");
const seatRound = byId("seat-round");
const bookingBase = "https://cgv.co.kr/cnm/movieBook/movie?movNo=30001943&siteNm=%EA%B4%91%EA%B5%90&siteNo=0257";
const watchedDays = ["2026-12-20", "2026-12-22", "2026-12-27", "2026-12-29"];
let lastStatus;
let refreshTimer;
const seatRecords = readLocal("screenx-seat-records", {});
const format = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short",
});
const formatDay = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short",
});

function isPreferred(day, time) {
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return (weekday === 0 && time >= "12:00" && time < "18:00") ||
    (weekday === 2 && time >= "18:00" && time < "24:00");
}

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The current page remains usable when browser storage is unavailable.
  }
}

function displayDay(day) {
  return formatDay.format(new Date(day + "T00:00:00+09:00"));
}

function roundLabel(key) {
  const [day, time] = key.split(" ");
  return displayDay(day) + " " + time;
}

function bookingFor(day) {
  return bookingBase + (day ? "&scnYmd=" + day.replaceAll("-", "") : "");
}

function render(data) {
  lastStatus = data;
  const days = [...new Set([...watchedDays, ...Object.keys(data.dates)])]
    .map((day) => [day, data.dates[day] ?? { times: [] }]);
  const current = new Set(data.current_dates ?? Object.keys(data.dates));
  days.sort(([left, a], [right, b]) =>
    Number(current.has(right)) - Number(current.has(left)) ||
    Number(b.times.some((time) => isPreferred(right, time))) -
    Number(a.times.some((time) => isPreferred(left, time))) || left.localeCompare(right));
  byId("message").textContent = !data.ok ? "최근 조회에 실패했어요. 마지막으로 확인된 기록을 표시해요." :
    current.size ? "" : "공개 시간표에서 12월 20일 이후 회차를 아직 확인하지 못했어요.";
  byId("checked").textContent = data.checked ? format.format(new Date(data.checked)) : "—";
  byId("source-time").textContent = data.source_updated ?? "—";
  const coverage = data.coverage ?? [];
  byId("coverage").textContent = coverage.length ? "회차 상세 제공일 " + coverage.map((day) => day.slice(5).replace("-", "/")).join(", ") : "—";
  byId("background-rate").textContent = (data.interval_minutes ?? 5) + "분 설정";
  const selected = seatRound.value;
  const rounds = [];
  byId("shows").replaceChildren(...days.map(([day, entry]) => {
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    heading.textContent = displayDay(day);
    const badge = document.createElement("span");
    badge.className = current.has(day) ? "badge badge-open" : "badge";
    badge.textContent = current.has(day) ? (data.ok ? "오픈 확인" : "마지막 조회에서 오픈 확인") :
      entry.first_seen ? "이전 공개 기록 있음" : "오픈 미확인";
    item.append(heading, badge);
    if (entry.first_seen) {
      const seen = document.createElement("p");
      seen.className = "source";
      seen.textContent = "처음 확인 " + format.format(new Date(entry.first_seen));
      item.append(seen);
    }
    const times = [...entry.times].sort((a, b) =>
      Number(isPreferred(day, b)) - Number(isPreferred(day, a)) || a.localeCompare(b));
    for (const time of times) {
      const key = day + " " + time;
      rounds.push(key);
      const line = document.createElement("div");
      line.className = "seat-line";
      const check = document.createElement("a");
      check.href = "#seat-check";
      const record = seatRecords[key];
      const status = record ? record.groups.length ? "4연석 있음" : "입력 좌석에 4연석 없음" : "4연석 미확인";
      const score = record?.groups[0]?.stars;
      check.textContent = time + " · " + status + (score ? " · ★ " + score + "/5" : "");
      check.addEventListener("click", () => {
        seatRound.value = key;
        loadSeatRound();
      });
      line.append(check);
      if (data.ok && current.has(day)) {
        for (const booking of bookingLinks(entry.bookings?.[time], "CGV광교", time)) {
          line.append(document.createTextNode(" · "), booking);
        }
      }
      if (record) {
        const checked = document.createElement("div");
        checked.className = "source";
        checked.textContent = "직접 확인 기록 · " + format.format(new Date(record.checked));
        line.append(checked);
      }
      item.append(line);
    }
    const link = document.createElement("a");
    link.href = bookingFor(day);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "광교 · 둠스데이 예매";
    item.append(link);
    return item;
  }));
  seatRound.replaceChildren(new Option("직접 확인 · 저장 안 함", ""), ...rounds.map((key) => new Option(roundLabel(key), key)));
  if (rounds.includes(selected)) seatRound.value = selected;
  else if (selected) loadSeatRound();
}

async function loadStatus() {
  if (refresh.disabled) return;
  refresh.disabled = true;
  try {
    let url = "./status.json";
    if (location.hostname.endsWith(".github.io")) {
      const owner = location.hostname.split(".")[0];
      const repo = location.pathname.split("/").filter(Boolean)[0];
      if (repo) url = `https://raw.githubusercontent.com/${owner}/${repo}/main/docs/status.json`;
    }
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("상태 조회 실패");
    render(await response.json());
  } catch {
    byId("message").textContent = "상태 파일을 불러오지 못했어요. 잠시 후 새로고침해 주세요.";
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener("click", loadStatus);
const savedRefreshRate = readLocal("screenx-refresh-minutes", 5);
if ([1, 5, 10, 15, 30, 60].includes(savedRefreshRate)) refreshRate.value = savedRefreshRate;
function rescheduleRefresh() {
  clearInterval(refreshTimer);
  const minutes = Number(refreshRate.value);
  saveLocal("screenx-refresh-minutes", minutes);
  refreshTimer = setInterval(loadStatus, minutes * 60_000);
}
refreshRate.addEventListener("change", rescheduleRefresh);
rescheduleRefresh();
loadStatus();

function rowNumber(row) {
  return [...row].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
}

function seatStars(row, start, preferredRow, center) {
  if (!center) return null;
  const horizontal = Math.max(0, Math.abs(start + 1.5 - center) - 1);
  const vertical = Math.abs(rowNumber(row) - rowNumber(preferredRow));
  return Math.max(1, 5 - Math.ceil(horizontal / 3 + vertical / 2));
}

function findAdjacentSeats(input, preferredRow, center) {
  const groups = [];
  const rows = new Set();
  for (const line of input.trim().split(/\r?\n/).filter((line) => line.trim())) {
    const match = line.match(/^\s*([a-z]+)\s*:\s*(.+)$/i);
    if (!match) throw new Error("좌석 열 이름과 빈 좌석 번호를 입력해 주세요. 예시 H: 4 5 6 7");
    const [, name, blocks] = match;
    const row = name.toUpperCase();
    if (rows.has(row)) throw new Error(row + "열은 한 줄에 모아서 입력해 주세요.");
    rows.add(row);
    const seen = new Set();
    for (const block of blocks.split("|")) {
      const values = block.trim().split(/[\s,]+/);
      if (values.some((value) => !/^\d{1,3}$/.test(value) || Number(value) < 1)) {
        throw new Error(row + "열에서 좌석 번호를 확인해 주세요.");
      }
      const seats = values.map(Number).sort((a, b) => a - b);
      for (const seat of seats) {
        if (seen.has(seat)) throw new Error(row + "열에 같은 좌석 번호가 두 번 있어요.");
        seen.add(seat);
      }
      for (let index = 0; index + 3 < seats.length; index++) {
        if (seats[index + 3] - seats[index] === 3) {
          groups.push({
            label: row + "열 " + seats[index] + "–" + seats[index + 3] + "번",
            stars: seatStars(row, seats[index], preferredRow, center),
          });
        }
      }
    }
  }
  return groups.sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0));
}

function showSeatResult(groups) {
  const result = byId("seat-result");
  result.textContent = groups.length ?
    "입력한 좌석 기준 · 4연석 " + groups.length + "개 조합" :
    "입력한 좌석에서는 4연석을 찾지 못했어요.";
  for (const group of groups) {
    const line = document.createElement("div");
    line.className = "seat-line";
    line.textContent = group.label + " · ";
    const stars = document.createElement("span");
    stars.className = "stars";
    stars.textContent = group.stars ? "★".repeat(group.stars) + "☆".repeat(5 - group.stars) : "중앙 좌석 입력 시 별점 표시";
    if (group.stars) stars.setAttribute("aria-label", "별점 " + group.stars + "점 / 5점");
    line.append(stars);
    result.append(line);
  }
}

function loadSeatRound() {
  const key = seatRound.value;
  const record = seatRecords[key];
  byId("seat-booking").href = bookingFor(key.split(" ")[0]);
  byId("seat-input").value = record?.input ?? "";
  byId("preferred-row").value = record?.preferredRow ?? "H";
  byId("center-seat").value = record?.center ?? "";
  if (record) showSeatResult(record.groups);
  else byId("seat-result").textContent = "";
}

seatRound.addEventListener("change", loadSeatRound);
byId("seat-input").addEventListener("input", () => {
  byId("seat-result").textContent = "";
});
byId("seat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const result = byId("seat-result");
  const input = byId("seat-input").value.trim();
  const preferredRow = byId("preferred-row").value.toUpperCase();
  const center = Number(byId("center-seat").value);
  try {
    if (!input) throw new Error("CGV 좌석표에 보이는 빈 좌석을 입력해 주세요.");
    const groups = findAdjacentSeats(input, preferredRow, center);
    if (seatRound.value) {
      seatRecords[seatRound.value] = { input, preferredRow, center: center || null, groups, checked: new Date().toISOString() };
      saveLocal("screenx-seat-records", seatRecords);
      if (lastStatus) render(lastStatus);
    }
    showSeatResult(groups);
  } catch (error) {
    result.textContent = error.message;
  }
});
