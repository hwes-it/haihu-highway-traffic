"use strict";
const $ = id => document.getElementById(id);
let DATA = null, snowDir = "south", roadTab = "freeway";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const speedClass = v => v >= 80 ? "s-fast" : v >= 60 ? "s-ok" : v >= 40 ? "s-slow" : "s-jam";
const fmtMin = m => m < 60 ? `${Math.round(m)} 分鐘` : `${Math.floor(m/60)} 小時 ${Math.round(m%60)} 分`;

/* ---------- 路網圖 ---------- */
function buildGraph(onlyKeys) {
  const adj = new Map();
  const add = (a, b, w, info) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({to: b, w, ...info});
  };
  const byName = new Map();
  for (const road of DATA.roads) {
    if (onlyKeys && !onlyKeys.includes(road.key)) continue;
    for (const dir of road.directions) {
      for (const seg of dir.segments) {
        const dist = Math.max(Math.abs(seg.kmTo - seg.kmFrom), 0.5);
        const speed = Math.max(seg.speed || 60, 5);
        add(`${road.key}|${seg.from}`, `${road.key}|${seg.to}`, dist / speed * 60,
            {road: road.short, dir: dir.label, seg: seg.name, dist, speed: seg.speed});
        for (const n of [seg.from, seg.to]) {
          if (!byName.has(n)) byName.set(n, new Set());
          byName.get(n).add(`${road.key}|${n}`);
        }
      }
    }
  }
  // 同名交流道跨路轉接（系統交流道與同名節點），轉接加 2 分鐘
  for (const [name, nodes] of byName) {
    if (nodes.size < 2 || name.endsWith("端")) continue;
    const list = [...nodes];
    for (const a of list) for (const b of list) if (a !== b)
      add(a, b, 2, {road: "轉接", dir: "", seg: `${name} 轉接`, dist: 0, speed: null});
  }
  // 高架與平面同名轉接道
  const links = [["n1|高架汐止端","n1h|汐止端"],["n1|高架楊梅端","n1h|楊梅端"],
                 ["n1|五股轉接道","n1h|五股轉接道"],["n1|泰山轉接道","n1h|泰山轉接道"],
                 ["n1|機場系統","n1h|機場系統"],["n1|中壢轉接二","n1h|中壢轉接二"]];
  for (const [a,b] of links) { add(a,b,2,{road:"轉接",dir:"",seg:"平面⇄高架轉接",dist:0,speed:null});
                               add(b,a,2,{road:"轉接",dir:"",seg:"高架⇄平面轉接",dist:0,speed:null}); }
  return adj;
}
function dijkstra(adj, start, goal) {
  const dist = new Map([[start, 0]]), prev = new Map(), pq = [[0, start]];
  while (pq.length) {
    pq.sort((a,b) => a[0]-b[0]);
    const [d, u] = pq.shift();
    if (u === goal) break;
    if (d > (dist.get(u) ?? Infinity)) continue;
    for (const e of adj.get(u) || []) {
      const nd = d + e.w;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, {from: u, edge: e}); pq.push([nd, e.to]); }
    }
  }
  if (!dist.has(goal)) return null;
  const legs = []; let cur = goal;
  while (cur !== start) { const p = prev.get(cur); if (!p) return null; legs.unshift(p.edge); cur = p.from; }
  return {minutes: dist.get(goal), legs,
          distance: legs.reduce((s,e) => s + e.dist, 0),
          congested: legs.filter(e => e.speed && e.speed < 60)};
}
const nodeLabel = id => { const [k,n] = id.split("|");
  const r = DATA.roads.find(x => x.key === k); return `${r ? r.short : k} ${n}`; };

function fillInterchanges() {
  const groups = DATA.roads.map(r => {
    const names = [...new Set(r.directions.flatMap(d => d.segments.flatMap(s => [s.from, s.to])))];
    return `<optgroup label="${esc(r.name)}">` +
      names.map(n => `<option value="${esc(r.key)}|${esc(n)}">${esc(r.short)} ${esc(n)}</option>`).join("") + "</optgroup>";
  }).join("");
  $("from").innerHTML = groups; $("to").innerHTML = groups;
  $("from").value = "n1|桃園"; $("to").value = "n1|台中";
}
function renderRoute(el, res, fromId, toId) {
  if (!res) { el.innerHTML = `<div class="card">找不到路徑，請換一組交流道試試。</div>`; return; }
  const roadsUsed = [...new Set(res.legs.map(e => e.road).filter(r => r !== "轉接"))];
  const transfers = res.legs.filter(e => e.road === "轉接").length;
  // 依道路分段彙整
  const groups = [];
  for (const e of res.legs) {
    const last = groups[groups.length-1];
    if (last && last.road === e.road && last.dir === e.dir) { last.min += e.w; last.dist += e.dist; last.segs.push(e); }
    else groups.push({road: e.road, dir: e.dir, min: e.w, dist: e.dist, segs: [e]});
  }
  el.innerHTML = `<div class="card best">
    <div class="big">${fmtMin(res.minutes)}</div>
    <div>${esc(nodeLabel(fromId))} → ${esc(nodeLabel(toId))}・約 ${res.distance.toFixed(0)} 公里・
    經 ${roadsUsed.length} 條路${transfers ? `・轉接 ${transfers} 次` : ""}</div>
    ${res.congested.length ? `<p class="s-slow">壅塞路段：${res.congested.map(e => `${esc(e.road)} ${esc(e.seg)}（${e.speed} km/h）`).join("、")}</p>` : `<p class="s-fast">沿途無明顯壅塞路段。</p>`}
    <table><tr><th>路段</th><th>方向</th><th>距離</th><th>時間</th></tr>
    ${groups.map(g => `<tr><td>${esc(g.road)}${g.segs[0] && g.road!=="轉接" ? `<br><span class="muted">${esc(g.segs[0].seg.split(" → ")[0])} → ${esc(g.segs[g.segs.length-1].seg.split(" → ")[1])}</span>` : ""}</td>
      <td>${esc(g.dir)}</td><td>${g.dist ? g.dist.toFixed(0)+" km" : "—"}</td><td>${fmtMin(g.min)}</td></tr>`).join("")}
    </table></div>`;
}
function queryCross(scroll) {
  const res = dijkstra(buildGraph(), $("from").value, $("to").value);
  renderRoute($("cross-result"), res, $("from").value, $("to").value);
  if (scroll) $("cross-result").scrollIntoView({behavior: "smooth", block: "start"});
  return res;
}

/* ---------- 常用（localStorage） ---------- */
const load = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
function renderFavs() {
  const favs = load("crossFavs");
  $("fav-list").innerHTML = favs.length ? favs.map((f,i) =>
    `<div class="fav"><button type="button" data-fav="${i}">☆ ${esc(f.name)}</button>
     <button type="button" data-del="${i}" aria-label="刪除">✕</button></div>`).join("")
    : `<p class="muted">尚無常用。選好起訖後按「存為常用跨交流道」。</p>`;
  document.querySelectorAll("[data-fav]").forEach(b => b.onclick = () => {
    const f = favs[+b.dataset.fav]; $("from").value = f.from; $("to").value = f.to; queryCross(true);
  });
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    favs.splice(+b.dataset.del, 1); save("crossFavs", favs); renderFavs();
  });
  const trips = load("tripFavs");
  $("trip-favs").innerHTML = trips.length ? `<h3>常用旅程</h3>` + trips.map((f,i) =>
    `<div class="fav"><button type="button" data-trip="${i}">☆ ${esc(f.name)}</button>
     <button type="button" data-tripdel="${i}" aria-label="刪除">✕</button></div>`).join("") : "";
  document.querySelectorAll("[data-trip]").forEach(b => b.onclick = () => {
    const f = trips[+b.dataset.trip]; $("trip-from").value = f.from; $("trip-to").value = f.to; queryTrip();
  });
  document.querySelectorAll("[data-tripdel]").forEach(b => b.onclick = () => {
    trips.splice(+b.dataset.tripdel, 1); save("tripFavs", trips); renderFavs();
  });
}

/* ---------- 旅程規劃 ---------- */
const ANCHORS = {
  "基隆": {n1:"基隆", n3:"基金", t61:null},
  "台北": {n1:"台北", n1h:"堤頂", n3:"南港", t61:"八里"},
  "桃園": {n1:"桃園", n1h:"機場系統", n3:"鶯歌系統", t61:"大園"},
  "新竹": {n1:"新竹", n3:"新竹系統", t61:"香山平交匝道"},
  "台中": {n1:"台中", n3:"霧峰系統", t61:"梧棲"},
  "彰化": {n1:"彰化", n3:"快官", t61:"伸港"},
  "嘉義": {n1:"嘉義", n3:"水上系統", t61:"東石一"},
  "台南": {n1:"台南系統", n3:"關廟", t61:"七股"},
  "高雄": {n1:"高雄", n3:"燕巢系統", t61:null},
  "宜蘭": {n5:"宜蘭"},
};
function fillAnchors() {
  const opts = Object.keys(ANCHORS).map(c => `<option>${c}</option>`).join("");
  $("trip-from").innerHTML = opts; $("trip-to").innerHTML = opts;
  $("trip-from").value = "桃園"; $("trip-to").value = "台中";
}
function queryTrip() {
  const a = ANCHORS[$("trip-from").value], b = ANCHORS[$("trip-to").value];
  const plans = [
    ["國1平面", ["n1"], a.n1, b.n1], ["國1高架＋平面", ["n1","n1h"], a.n1, b.n1],
    ["國3", ["n3"], a.n3, b.n3], ["台61西濱", ["t61"], a.t61, b.t61],
  ];
  const results = [];
  for (const [label, keys, fa, fb] of plans) {
    if (!fa || !fb) continue;
    const res = dijkstra(buildGraph(keys), `${keys[0]}|${fa}`, `${keys[0]}|${fb}`);
    if (res) results.push({label, ...res});
  }
  results.sort((x,y) => x.minutes - y.minutes);
  $("trip-result").innerHTML = results.length ? results.map((r,i) =>
    `<div class="card ${i===0?"best":""}"><b>${i===0?"★ 建議 ":""}${esc(r.label)}</b>
     <span class="big" style="font-size:22px"> ${fmtMin(r.minutes)}</span>
     <span class="muted">約 ${r.distance.toFixed(0)} 公里${r.congested.length ? `・壅塞 ${r.congested.length} 段（最慢 ${Math.min(...r.congested.map(e=>e.speed))} km/h）` : "・順暢"}</span></div>`).join("")
    : `<div class="card">這組起訖沒有可比較的路線（例如宜蘭請看雪隧專區）。</div>`;
}

/* ---------- 雪隧 ---------- */
// 休旅車俯視圖示（車頭朝右）：左線藍色、右線珊瑚紅
const suvSVG = color => `<svg viewBox="0 0 64 32" width="56" height="28" aria-hidden="true">
  <rect x="6" y="2" width="11" height="5" rx="2" fill="#111827"/><rect x="6" y="25" width="11" height="5" rx="2" fill="#111827"/>
  <rect x="46" y="2" width="11" height="5" rx="2" fill="#111827"/><rect x="46" y="25" width="11" height="5" rx="2" fill="#111827"/>
  <path d="M4 9 Q4 5 10 5 L42 5 Q56 5 60 12 Q62 16 60 20 Q56 27 42 27 L10 27 Q4 27 4 23 Z" fill="${color}"/>
  <path d="M14 8 L34 8 Q40 8 44 12 L44 20 Q40 24 34 24 L14 24 Q11 16 14 8Z" fill="#0f2438" opacity=".88"/>
  <rect x="17" y="9" width="15" height="14" rx="3" fill="${color}" opacity=".55"/>
  <rect x="15" y="7" width="20" height="2.4" rx="1.2" fill="#e5e7eb" opacity=".85"/>
  <rect x="15" y="22.6" width="20" height="2.4" rx="1.2" fill="#e5e7eb" opacity=".85"/>
  <circle cx="58" cy="10" r="2.2" fill="#fef9c3"/><circle cx="58" cy="22" r="2.2" fill="#fef9c3"/>
  <rect x="4" y="9" width="2.6" height="5" rx="1.3" fill="#ef4444"/><rect x="4" y="18" width="2.6" height="5" rx="1.3" fill="#ef4444"/>
</svg>`;
function roadTime(key, dirLabel) {
  const road = DATA.roads.find(r => r.key === key);
  const dir = road?.directions.find(d => d.label === dirLabel);
  if (!dir) return null;
  let min = 0, dist = 0;
  for (const s of dir.segments) { const d = Math.max(Math.abs(s.kmTo-s.kmFrom), .5);
    dist += d; min += d / Math.max(s.speed||60,5) * 60; }
  return {min, dist};
}
function renderSnow() {
  const dirLabel = snowDir === "south" ? "南下" : "北上";
  const tunnel = DATA.tunnels.find(t => t.name.includes("雪山")) || DATA.tunnels[DATA.tunnels.length-1];
  const d = tunnel[snowDir];
  const rec = d.left >= d.right ? "左線" : "右線";
  const n5 = roadTime("n5", dirLabel);
  const tunnelMin = 12.9 / Math.max((d.left+d.right)/2, 5) * 60;
  // 台9北宜、台2濱海為參考時間（山路/濱海平均，非即時）
  const beiyi = snowDir === "south" ? 95 : 95, binhai = 110;
  const options = [
    ["國5雪隧", n5 ? n5.min : tunnelMin, true],
    ["台9北宜公路", beiyi, false], ["台2濱海公路", binhai, false],
  ].sort((a,b) => a[1]-b[1]);
  const carDur = v => Math.max(3, 160 / Math.max(v, 10));
  const genT = Date.parse(DATA.generatedAt.replace(" ", "T") + "+08:00");
  const fmtT = t => isNaN(t) ? "--:--" : new Date(t).toLocaleTimeString("zh-TW",{hour:"numeric",minute:"2-digit",hour12:false,timeZone:"Asia/Taipei"});
  const laneMin = v => 12.9 / Math.max(v, 5) * 60;
  const laneCard = (name, v, color, isRec) => `
    <div class="lane-card ${isRec ? "rec" : ""}" style="border-color:${color}">
      <div class="lane-name">${name === "左線" ? "‹ " : ""}${name}${name === "右線" ? " ›" : ""}</div>
      <div class="lane-cap">車速</div>
      <div class="lane-speed">${v}<small> km/h</small></div>
      <div class="lane-cap">預估通過雪隧</div>
      <div class="lane-min">${Math.round(laneMin(v))}<small> 分鐘</small></div>
      <div class="lane-badge">${isRec ? "★ 建議走這線" : "—"}</div>
      <div class="lane-cars">
        <div class="car" style="animation-duration:${carDur(v)}s">${suvSVG(color)}</div>
        <div class="car" style="animation-duration:${carDur(v)}s;animation-delay:-${carDur(v)/2}s">${suvSVG(color)}</div>
      </div>
    </div>`;
  $("snow-body").innerHTML = `
    <div class="tunnel-select">➤&nbsp; 國五 - 雪山隧道</div>
    <div class="snow-time"><span>◷ 資料時間 <b class="time-pill">${fmtT(genT)}</b></span>
      <span>⟳ 下次更新 ${fmtT(genT + 3*60000)}</span></div>
    <div class="snow-cards">
      ${laneCard("左線", d.left, "#2f7bff", rec === "左線")}
      ${laneCard("右線", d.right, "#fb7c1e", rec === "右線")}
    </div>
    <div class="card best"><b>建議走${rec}</b>（${dirLabel}左線 ${d.left}、右線 ${d.right} km/h；
      雪隧全程約 ${fmtMin(tunnelMin)}）。速差不大時請勿頻繁變換車道。</div>
    ${options.map(([name,min,live],i) => `<div class="card ${i===0?"best":""}">
      <b>${i===0?"★ ":""}${name}</b> 約 ${fmtMin(min)}
      <span class="muted">${live ? "（依國5分段車速估算，南港⇄蘇澳）" : "（參考時間，非即時路況）"}</span></div>`).join("")}
    <details><summary>雪隧各偵測器車速（${dirLabel}）</summary>
      <table><tr><th>里程</th><th>左線</th><th>右線</th></tr>
      ${d.detectors.map(x => `<tr><td>${esc(x.km)}</td><td class="speed ${speedClass(x.left)}">${x.left}</td>
        <td class="speed ${speedClass(x.right)}">${x.right}</td></tr>`).join("")}</table></details>
    ${DATA.services?.length ? `<p class="muted">服務區停車（快照）：${DATA.services.map(s =>
      `${esc(s.name)} 剩 ${s.parkingFree}/${s.parkingTotal}`).join("・")}</p>` : ""}`;
}

/* ---------- 總覽 / 壅塞 / 路段 / 事件 ---------- */
function isStale(road) {
  const t = Date.parse(road.updatedAt.replace(" ", "T") + "+08:00");
  return isNaN(t) || Date.now() - t > 30 * 60 * 1000;
}
function renderAll() {
  $("data-time").textContent = `資料時間：${DATA.generatedAt}（每3分鐘自動更新國1/國3/雪隧）`;
  const gen = Date.parse(DATA.generatedAt.replace(" ", "T") + "+08:00");
  if (!isNaN(gen) && Date.now() - gen > 30 * 60 * 1000) {
    $("stale").hidden = false;
    $("stale").textContent = "⚠ 路況資料已超過30分鐘未更新（GitHub Actions 可能延遲），請以官方1968與現場為準。";
  } else $("stale").hidden = true;
  const tunnel = DATA.tunnels.find(t => t.name.includes("雪山"));
  const jamCount = DATA.jam?.length || 0;
  const n1 = DATA.roads.find(r => r.key === "n1");
  $("overview").innerHTML = `
    <div class="stat"><span>雪隧南下 左/右</span><b>${tunnel.south.left} / ${tunnel.south.right}</b><span>km/h</span></div>
    <div class="stat"><span>雪隧北上 左/右</span><b>${tunnel.north.left} / ${tunnel.north.right}</b><span>km/h</span></div>
    <div class="stat"><span>壅塞路段（≤60 km/h）</span><b>${jamCount}</b><span>處</span></div>
    <div class="stat"><span>國1資料時間</span><b style="font-size:17px">${esc(n1.updatedAt.slice(5))}</b><span>${esc(n1.source)}</span></div>`;
  $("jam").innerHTML = DATA.jam?.length ? `<table><tr><th>路段</th><th>方向</th><th>車速</th></tr>
    ${DATA.jam.map(j => `<tr><td>${esc(j.route ? j.route + " " : "")}${esc(j.name)}<br><span class="muted">${esc(j.km)}</span></td>
      <td>${esc(j.direction)}</td><td class="speed ${speedClass(j.speed)}">${j.speed} km/h</td></tr>`).join("")}</table>`
    : `<p class="s-fast">目前沒有明顯壅塞路段。</p>`;
  $("events").innerHTML = DATA.events?.length ? DATA.events.map(e =>
    `<div class="card"><b>${esc(e.type)}</b> ${esc(e.location)}<br>${esc(e.detail)}
     <span class="muted">${esc(e.ago)} ${esc(e.time)}</span></div>`).join("") : `<p class="muted">無事件資料。</p>`;
  $("pbs").innerHTML = DATA.pbs?.length ? DATA.pbs.slice(0,8).map(e =>
    `<div class="card"><b>${esc(e.type)}</b> ${esc(e.location)}<br>${esc(e.description)}
     <span class="muted">${esc(e.time)} ${esc(e.source||"")}</span></div>`).join("") : `<p class="muted">無警廣資料。</p>`;
  $("source-note").textContent = DATA.sourceNote || "";
  renderRoadSelect(); renderSnow();
}
function renderRoadSelect() {
  const roads = DATA.roads.filter(r => r.group === roadTab);
  $("road-select").innerHTML = roads.map(r =>
    `<option value="${r.key}">${esc(r.name)}${isStale(r) ? "（快照）" : ""}</option>`).join("");
  renderRoad();
}
function renderRoad() {
  const road = DATA.roads.find(r => r.key === $("road-select").value);
  if (!road) return;
  $("road-body").innerHTML = `<p class="muted">${esc(road.range)}・資料時間 ${esc(road.updatedAt)}・${esc(road.source)}
    ${isStale(road) ? "・⚠ 快照參考，非即時" : ""}</p>` +
    road.directions.map(d => `<h3>${esc(d.label)}</h3><table><tr><th>路段</th><th>車速</th></tr>
      ${d.segments.map(s => `<tr><td>${esc(s.name)}</td>
        <td class="speed ${speedClass(s.speed)}">${s.speed} km/h</td></tr>`).join("")}</table>`).join("");
}

/* ---------- 啟動 ---------- */
async function loadData() {
  const res = await fetch(`data/traffic.json?t=${Date.now()}`, {cache: "no-store"});
  DATA = await res.json();
  fillInterchanges(); fillAnchors(); renderAll(); renderFavs(); queryCross(false); queryTrip();
}
$("query").onclick = () => queryCross(true);
$("swap").onclick = () => { const v = $("from").value; $("from").value = $("to").value; $("to").value = v; queryCross(false); };
$("save-cross").onclick = () => {
  const favs = load("crossFavs");
  const name = prompt("常用名稱（留空自動命名）", "") ??
    null;
  if (name === null) return;
  const label = name.trim() || `${nodeLabel($("from").value)} → ${nodeLabel($("to").value)}`;
  const i = favs.findIndex(f => f.from === $("from").value && f.to === $("to").value);
  if (i >= 0) favs[i].name = label; else favs.unshift({name: label, from: $("from").value, to: $("to").value});
  save("crossFavs", favs); renderFavs();
  $("favorites").scrollIntoView({behavior: "smooth"});
};
$("trip-query").onclick = queryTrip;
$("save-trip").onclick = () => {
  const trips = load("tripFavs");
  const label = `${$("trip-from").value} → ${$("trip-to").value}`;
  if (!trips.some(f => f.from === $("trip-from").value && f.to === $("trip-to").value))
    trips.unshift({name: label, from: $("trip-from").value, to: $("trip-to").value});
  save("tripFavs", trips); renderFavs();
};
document.querySelectorAll("[data-dir]").forEach(b => b.onclick = () => {
  snowDir = b.dataset.dir;
  document.querySelectorAll("[data-dir]").forEach(x => x.classList.toggle("on", x === b));
  renderSnow();
});
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
  roadTab = b.dataset.tab;
  document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === b));
  renderRoadSelect();
});
$("road-select").onchange = renderRoad;
$("refresh").onclick = () => loadData().catch(() => alert("更新失敗，請檢查網路"));
loadData().catch(e => { $("data-time").textContent = "路況載入失敗：" + e.message; });
setInterval(() => { if (!document.hidden) loadData().catch(() => {}); }, 180000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

/* ---------- 分頁切換 ---------- */
function showPage(page) {
  document.querySelectorAll("[data-page]").forEach(el =>
    el.style.display = el.dataset.page === page ? "" : "none");
  document.querySelectorAll("[data-nav]").forEach(b =>
    b.classList.toggle("on", b.dataset.nav === page));
  if (location.hash !== "#" + page) history.replaceState(null, "", "#" + page);
  window.scrollTo({top: 0});
}
document.querySelectorAll("[data-nav]").forEach(b =>
  b.onclick = () => showPage(b.dataset.nav));
document.querySelectorAll("[data-goto]").forEach(a =>
  a.onclick = e => { e.preventDefault(); showPage(a.dataset.goto); });
showPage(["home","cross","trip","snow","traffic"].includes(location.hash.slice(1))
  ? location.hash.slice(1) : "home");
