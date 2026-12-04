const byId = (id) => document.getElementById(id);
const refresh = byId("refresh");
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

function render(data) {
  const days = Object.entries(data.dates);
  days.sort(([left, a], [right, b]) =>
    Number(b.times.some((time) => isPreferred(right, time))) -
    Number(a.times.some((time) => isPreferred(left, time))) || left.localeCompare(right));
  byId("message").textContent = !data.ok ? "최근 조회에 실패했어요. 마지막으로 확인된 기록을 표시해요." :
    days.length ? "" : "공개 시간표에서 12월 20일 이후 회차를 아직 확인하지 못했어요.";
  byId("checked").textContent = data.checked ? format.format(new Date(data.checked)) : "—";
  byId("source-time").textContent = data.source_updated ?? "—";
  const coverage = data.coverage ?? [];
  byId("coverage").textContent = coverage.length ? "회차 상세 제공일 " + coverage.map((day) => day.slice(5).replace("-", "/")).join(", ") : "—";
  byId("shows").replaceChildren(...days.map(([day, entry]) => {
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    heading.textContent = formatDay.format(new Date(day + "T00:00:00+09:00"));
    const times = document.createElement("p");
    times.textContent = [...entry.times].sort((a, b) =>
      Number(isPreferred(day, b)) - Number(isPreferred(day, a)) || a.localeCompare(b)).join(" · ");
    const seen = document.createElement("p");
    seen.className = "source";
    seen.textContent = "처음 확인 " + format.format(new Date(entry.first_seen));
    const link = document.createElement("a");
    link.href = entry.booking ?? "https://cgv.co.kr/cnm/movieBook/movie?movNo=30001943";
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "CGV 좌석표 열기";
    const check = document.createElement("a");
    check.href = "#seat-check";
    check.textContent = "4연석 확인 도구";
    const actions = document.createElement("div");
    actions.className = "seat-actions";
    actions.append(link, check);
    item.append(heading, times, seen, actions);
    return item;
  }));
}

async function loadStatus() {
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
loadStatus();

function findAdjacentSeats(input) {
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
          groups.push(row + "열 " + seats[index] + "–" + seats[index + 3] + "번");
        }
      }
    }
  }
  return groups;
}

byId("seat-input").addEventListener("input", () => {
  byId("seat-result").textContent = "";
});
byId("seat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const result = byId("seat-result");
  const input = byId("seat-input").value.trim();
  try {
    if (!input) throw new Error("CGV 좌석표에 보이는 빈 좌석을 입력해 주세요.");
    const groups = findAdjacentSeats(input);
    result.textContent = groups.length
      ? "입력한 좌석에서 찾은 4연석 · " + groups.join(", ")
      : "입력한 좌석에서는 4연석을 찾지 못했어요.";
  } catch (error) {
    result.textContent = error.message;
  }
});
