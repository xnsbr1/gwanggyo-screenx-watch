"use strict";
const $ = id => document.getElementById(id);
const DATA = "https://data.moviebara.com/";
const RAW = "https://raw.githubusercontent.com/xnsbr1/gwanggyo-screenx-watch/main/docs/";
const SETTINGS = "https://api.github.com/repos/xnsbr1/gwanggyo-screenx-watch/actions/variables";
const savedKey = "cinema-watch-preferences-v1";
const seenKey = "cinema-watch-observations-v1";
function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { $("search-status").textContent = "기기 저장 공간을 사용할 수 없어 현재 탭에서만 유지돼요."; }
}
const today = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
const uuid = () => crypto.randomUUID();
const config = read(savedKey, {revision:uuid(),rules:[],interval:5,legacy:true});
const observations = read(seenKey, {});
const selected = {movie:null,cinema:null};
let catalog = {movies:[],cinemas:[]}, brand = "전체", timer, busy = false, server = null;
const formats = new Set(["전체","ScreenX","IMAX","4DX","Dolby Cinema"]);
const norm = text => text.normalize("NFKC").toLocaleLowerCase().replace(/[\s:·-]+/g,"");
const kst = value => new Date(value).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"});
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
async function getJson(url) {
  const response = await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(18000)});
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}
async function file(name) {
  try { return await getJson(RAW + name); } catch { return getJson("./" + name); }
}
function flagChanged() {
  config.revision = uuid();
  persist(savedKey,config);
  render();
}
function brandName(c) {
  return ["CGV","롯데시네마","메가박스","씨네Q"].find(name=>c.name.startsWith(name)) || "기타";
}
function suggestions(kind) {
  const box = $(kind+"-options");
  box.replaceChildren();
  const input = $(kind);
  if (selected[kind]) return;
  const terms = input.value.trim().split(/\s+/).filter(Boolean).map(norm);
  if (!terms.length && document.activeElement !== input && kind !== "cinema") return;
  if (!terms.length && document.activeElement !== input && brand === "전체") return;
  const list = kind === "movie" ? catalog.movies : catalog.cinemas;
  const matches = list.filter(row => {
    if (kind === "cinema" && brand !== "전체" && brandName(row) !== brand) return false;
    const value = norm([row.name,row.region,row.area].filter(Boolean).join(" "));
    return terms.every(term => value.includes(term));
  });
  const shown = matches.slice(0,40);
  for (const row of shown) {
    const button = el("button",row.name);
    button.type = "button";
    if (row.region) button.append(el("small", row.area || row.region));
    button.onclick = () => {
      selected[kind] = row;
      input.value = row.name;
      box.replaceChildren();
      updateAdd();
    };
    box.append(button);
  }
  if (!matches.length) box.append(el("small","일치하는 검색 결과가 없어요."));
  if (matches.length > shown.length) box.append(el("small","검색어를 더 입력하면 결과를 좁힐 수 있어요."));
}
function updateAdd() { $("add").disabled = !selected.movie || !selected.cinema || !$("start").value; }
for (const kind of ["movie","cinema"]) {
  $(kind).oninput = () => { selected[kind]=null; suggestions(kind); updateAdd(); };
  $(kind).onfocus = () => suggestions(kind);
  $(kind).onkeydown = event => {
    if (event.key === "Escape") $(kind+"-options").replaceChildren();
    if (event.key === "ArrowDown") {event.preventDefault();$(kind+"-options").querySelector("button")?.focus();}
    if (event.key === "Enter" && !selected[kind]) {event.preventDefault();$(kind+"-options").querySelector("button")?.click();}
  };
}
for (const name of ["전체","CGV","롯데시네마","메가박스","씨네Q","기타"]) {
  const button = el("button",name);
  button.type = "button";
  button.setAttribute("aria-pressed",String(name === brand));
  button.onclick = () => {
    brand = name;
    if (selected.cinema && brand !== "전체" && brandName(selected.cinema) !== brand) {
      selected.cinema = null; $("cinema").value = "";
    }
    for (const b of $("brands").children) b.setAttribute("aria-pressed",String(b === button));
    $("cinema").focus(); suggestions("cinema"); updateAdd();
  };
  $("brands").append(button);
}
$("start").value = today();
$("start").oninput = updateAdd;
$("builder").onsubmit = event => {
  event.preventDefault();
  const {movie,cinema} = selected;
  if (!movie || !cinema || !formats.has($("format").value)) return;
  const rule = {id:uuid(),movie:movie.id,movieName:movie.name,cinema:cinema.id,cinemaName:cinema.name,format:$("format").value,start:$("start").value};
  if (config.rules.some(r=>["movie","cinema","start","format"].every(k=>r[k]===rule[k]))) {
    $("search-status").textContent = "이미 같은 조건을 등록했어요."; return;
  }
  if (config.rules.length >= 20) { $("search-status").textContent = "한 번에 20개까지 등록할 수 있어요.";return; }
  config.rules.push(rule);flagChanged();
  $("search-status").textContent = "이 기기에 추가했어요. 앱을 닫고도 받으려면 아래에서 백그라운드에 적용하세요.";
  refresh();
};
$("interval").value = config.interval;
$("legacy").checked = config.legacy;
$("interval").onchange = () => {config.interval = Number($("interval").value);flagChanged();schedule();};
$("legacy").onchange = () => {config.legacy = $("legacy").checked;flagChanged();};
function render() {
  const cards = $("cards");
  const expanded = new Set(Array.from(cards.querySelectorAll("details[open]"), item => item.id));
  cards.replaceChildren();
  if (!config.rules.length) cards.append(el("p","아직 추가한 알림이 없어요."));
  for (const rule of config.rules) {
    const card = el("article",undefined,"card");
    card.id = "rule-" + rule.id;
    const heading = el("div",undefined,"row");
    const remove = el("button","삭제");
    remove.setAttribute("aria-label",rule.movieName+" "+rule.cinemaName+" 알림 삭제");
    remove.onclick = () => {
      config.rules = config.rules.filter(r=>r.id!==rule.id);
      delete observations[rule.id];persist(seenKey,observations);flagChanged();
    };
    heading.append(el("h3",rule.movieName),remove);card.append(heading);
    card.append(el("p",rule.cinemaName+" · "+rule.format+" · "+rule.start+"부터"));
    const remote = server?.rules?.[rule.id];
    const local = observations[rule.id];
    const current = local && (!remote || Date.parse(local.checked) >= Date.parse(server.checked)) ? local : remote;
    if (!current) card.append(el("small","첫 시간표 확인 대기 중"));
    else if (!current.ok) card.append(el("small","시간표를 확인할 수 없어요. 다음 조회에서 다시 확인해요."));
    else {
      const days = Object.entries(current.current || {}).filter(([d])=>d>=today());
      if (!days.length) card.append(el("small","조건에 맞는 공개 회차를 아직 찾지 못했어요."));
      for (const [day,times] of days.sort(([a],[b]) => a.localeCompare(b))) {
        const section = el("details", undefined, "round-day");
        section.id = "rule-" + rule.id + "-" + day;
        section.open = expanded.has(section.id) || location.hash === "#" + section.id;
        const label = new Intl.DateTimeFormat("ko-KR", {timeZone:"Asia/Seoul",month:"long",day:"numeric",weekday:"short"}).format(new Date(day+"T12:00:00+09:00"));
        section.append(el("summary", label + " · " + times.length + "개 시간"));
        const group = el("div", undefined, "rounds");
        for (const time of times) {
          const links = bookingLinks(current.bookings?.[day]?.[time], rule.cinemaName, time);
          group.append(...(links.length ? links : [el("span",time)]));
        }
        section.append(group);
        card.append(section);
      }
      if (local?.newDays?.length) card.append(el("strong","새로 확인한 관람일 · "+local.newDays.join(", ")));
    }
    const link = el("a","지점 시간표 ↗");link.href="https://moviebara.com/cinema/"+encodeURIComponent(rule.cinema);
    link.target="_blank";link.rel="noopener";card.append(el("br"),link);cards.append(card);
  }
  $("sync-status").textContent = server?.revision === config.revision ?
    (server.push_configured ? "백그라운드 설정 반영됨 · 푸시 연결값 등록됨" : "백그라운드 설정 반영됨 · 기기 푸시 연결 필요") :
    "이 기기에 저장된 목록이에요. 닫힌 앱에서 받으려면 백그라운드에 적용하세요.";
}
async function refresh() {
  if (busy) return;
  busy=true;$("refresh").disabled=true;
  try {
    try { server=await getJson(RAW+"watch-status.json"); } catch { server=null; }
    const rules = [...config.rules];
    if (!rules.length) return;
    const manifest = await getJson(DATA+"manifest.json");
    const tables = new Map();
    for (const rule of rules) {
      if (!config.rules.some(r=>r.id===rule.id)) continue;
      let state=observations[rule.id] || {seen:[]};
      try {
        const cinema=catalog.cinemas.find(c=>c.id===rule.cinema);
        const path=manifest.artifacts[cinema.artifact]?.key;
        if (!/^objects\/[a-f0-9]{64}\.json$/.test(path)) throw Error();
        if (!tables.has(path)) tables.set(path,getJson(DATA+path));
        const table=await tables.get(path);
        if (table.cinema.slug!==cinema.id || !table.screenings?.length) throw Error();
        const current={};
        const bookings={};
        for (const row of table.screenings) {
          if (row.cinema_code!==table.cinema.cinema_code || String(row.movie_id)!==rule.movie ||
              row.play_date<rule.start || row.play_date<today() || !row.url ||
              !/^[0-2]\d:[0-5]\d$/.test(row.start_dt) ||
              (rule.format!=="전체" && norm(row.premium_format||"")!==norm(rule.format))) continue;
          const times=current[row.play_date]??=[];
          if (!times.includes(row.start_dt)) times.push(row.start_dt);
          const byTime = bookings[row.play_date] ??= {};
          const options = byTime[row.start_dt] ??= [];
          if (!options.some(item => item.url === row.url)) options.push({url:row.url, room:row.screen_name || ""});
        }
        for (const times of Object.values(current)) times.sort();
        const added=Object.keys(current).filter(d=>!state.seen.includes(d));
        const newDays=state.initialized ? added : [];
        state={seen:[...new Set([...state.seen,...added])],initialized:true,ok:true,current,bookings,newDays};
        if (newDays.length && !server?.rules?.[rule.id] && "Notification" in window && Notification.permission==="granted") {
          const reg = await navigator.serviceWorker?.getRegistration();
          for (const day of newDays) await reg?.showNotification(rule.movieName+" · 새 관람일",{
            body:rule.cinemaName+" · "+day+" · "+current[day].join(", "),tag:rule.id+"-"+day,data:{page:"./#rule-"+rule.id+"-"+day}
          }).catch(()=>{});
        }
      } catch { state.ok=false; }
      if (config.rules.some(r=>r.id===rule.id)) observations[rule.id]={...state,checked:new Date().toISOString()};
    }
    persist(seenKey,observations);
    $("checked").textContent="마지막 확인 시도 · "+kst(new Date());
  } catch { $("checked").textContent="공개 시간표 조회가 지연되고 있어요. 기존 확인 기록을 표시해요."; }
  finally {busy=false;$("refresh").disabled=false;render();}
}
function schedule() {clearInterval(timer);timer=setInterval(()=>{if (!document.hidden) refresh();},config.interval*60000);}
$("refresh").onclick=refresh;
$("copy").onclick=async()=>{
  try { await navigator.clipboard.writeText(JSON.stringify(config));$("apply-result").textContent="복사했어요. MOVIE_WATCHES 변수에 저장하세요."; }
  catch { $("apply-result").textContent="클립보드를 사용할 수 없어요."; }
};
$("apply").onclick=async()=>{
  const token=$("access").value.trim();
  if (!token) { $("apply-result").textContent="토큰을 입력하거나 아래 복사 방식으로 적용하세요.";return; }
  const payload=JSON.stringify(config);
  $("apply").disabled=true;
  try {
    const headers={Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/vnd.github+json"};
    const url=SETTINGS+"/MOVIE_WATCHES";
    const previous=await fetch(url,{headers,cache:"no-store"});
    if (!previous.ok && previous.status!==404) throw Error(String(previous.status));
    const create=previous.status===404;
    const res=await fetch(create?SETTINGS:url,{method:create?"POST":"PATCH",headers,
      body:JSON.stringify({name:"MOVIE_WATCHES",value:payload})});
    if (!res.ok) throw Error(String(res.status));
    $("apply-result").textContent="서버에 저장했어요. 다음 백그라운드 조회 후 반영 상태가 표시돼요.";
  } catch(error) { $("apply-result").textContent="적용 실패 ("+error.message+"). 저장소와 Variables 쓰기 권한을 확인하세요."; }
  finally { $("access").value="";$("apply").disabled=false; }
};
async function init(){
  render();
  try {
    catalog=await file("catalog.json");
    $("search-status").textContent="검색 가능 · 영화 "+catalog.movies.length+"편 / 영화관 "+catalog.cinemas.length+"곳";
    for(const kind of ["movie","cinema"]) suggestions(kind);
  } catch { $("search-status").textContent="검색 목록을 불러올 수 없어요. 페이지를 다시 열어 주세요."; }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(()=>{});
  refresh();schedule();
}
init();
