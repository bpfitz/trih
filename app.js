/* The Rest Is History — personal episode browser + progress tracker.
   Plain JavaScript, no build step. Progress is stored in localStorage on the device. */
"use strict";

// ------------------------------------------------------------------ storage
const KEYS = { progress: "trih.progress.v1", settings: "trih.settings.v1" };

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn("save failed", e); }
}

// progress: { [episodeId]: { p: seconds, d: duration, done: bool, t: lastTouchedMs } }
let PROG = load(KEYS.progress, {});
let SETTINGS = Object.assign({ speed: 1, current: null, autoNext: true }, load(KEYS.settings, {}));
const saveProg = () => save(KEYS.progress, PROG);
const saveSettings = () => save(KEYS.settings, SETTINGS);

// ------------------------------------------------------------------ data
let DATA = null;
const EP = new Map();      // id -> episode
const SER = new Map();     // id -> series

async function loadData() {
  const res = await fetch("episodes.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`episodes.json: HTTP ${res.status}`);
  DATA = await res.json();
  EP.clear(); SER.clear();
  DATA.episodes.forEach(e => EP.set(e.id, e));
  DATA.series.forEach(s => SER.set(s.id, s));
}

// ------------------------------------------------------------------ helpers
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PLAYED_SLACK = 45; // seconds from the end that counts as "finished" (outro ads)

function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
function fmtDur(sec) {
  if (!sec) return "";
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
function fmtDate(iso) {
  return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

// episode status: "done" | "progress" | "new"
function status(id) {
  const p = PROG[id];
  if (!p) return "new";
  if (p.done) return "done";
  return p.p > 15 ? "progress" : "new";
}
function remaining(id) {
  const p = PROG[id], e = EP.get(id);
  const d = (p && p.d) || (e && e.dur) || 0;
  return p ? Math.max(0, d - p.p) : d;
}
function seriesStats(s) {
  let done = 0, started = false;
  for (const id of s.eps) {
    const st = status(id);
    if (st === "done") done++;
    if (st !== "new") started = true;
  }
  const state = done === s.eps.length ? "done" : started ? "progress" : "new";
  return { done, total: s.eps.length, state };
}
function nextInSeries(s) {
  return s.eps.find(id => status(id) !== "done") || null;
}
function nextPartAfter(id) {
  const e = EP.get(id);
  if (!e || !e.series) return null;
  const s = SER.get(e.series);
  const i = s.eps.indexOf(id);
  return i >= 0 && i < s.eps.length - 1 ? s.eps[i + 1] : null;
}
function epLabel(e) {
  // Short label without the series name, for use inside a series
  return e.sub || e.title.replace(/^\d+\.\s*/, "");
}
function matches(e, q) {
  if (!q) return true;
  const s = SER.get(e.series);
  return (e.title + " " + (s ? s.name : "") + " " + e.desc).toLowerCase().includes(q);
}

function setDone(id, done) {
  const e = EP.get(id);
  const cur = PROG[id] || { p: 0, d: e?.dur || 0 };
  PROG[id] = Object.assign(cur, { done, t: Date.now() });
  if (!done) cur.p = 0; // "unplayed" starts from the beginning again
  saveProg();
}

// ------------------------------------------------------------------ rendering pieces
const playIcon = id => (player.id === id && !audio.paused ? "❚❚" : "▶");

function badge(id) {
  const st = status(id);
  if (st === "done") return `<span class="badge done">✓ Played</span>`;
  if (st === "progress") return `<span class="badge prog">${fmtDur(remaining(id))} left</span>`;
  return "";
}

function episodeRow(e, { inSeries = false } = {}) {
  const st = status(e.id);
  const s = e.series ? SER.get(e.series) : null;
  const lead = inSeries
    ? `<span class="partnum">${st === "done" ? "✓" : e.part}</span>`
    : `<img loading="lazy" src="${esc(e.img || DATA.podcast.image)}" alt="">`;
  const title = inSeries ? epLabel(e) : e.title;
  const meta = [
    inSeries ? (e.n ? `#${e.n}` : "") : (s ? `${esc(s.name)} · Part ${e.part}/${s.eps.length}` : ""),
    fmtDate(e.date), fmtDur(e.dur),
  ].filter(Boolean).join(" · ");
  return `<div class="row ${st === "done" ? "played" : ""}">
    ${lead}
    <a class="body" href="#/e/${encodeURIComponent(e.id)}">
      <div class="t">${esc(title)}</div>
      <div class="meta">${meta} ${badge(e.id)}</div>
    </a>
    <button class="play ${player.id === e.id ? "now" : ""}" data-play="${esc(e.id)}" aria-label="Play">${playIcon(e.id)}</button>
  </div>`;
}

function seriesCard(s) {
  const st = seriesStats(s);
  const pct = Math.round((st.done / st.total) * 100);
  const label = st.state === "done" ? `<span class="badge done">✓ Finished</span>`
    : st.state === "progress" ? `<span class="badge prog">${st.done}/${st.total} played</span>` : "";
  return `<a class="card" href="#/s/${encodeURIComponent(s.id)}">
    <img loading="lazy" src="${esc(s.img || DATA.podcast.image)}" alt="">
    <div class="body">
      <div class="name">${esc(s.name)}</div>
      <div class="meta">${st.total} parts · ${fmtDur(s.dur)} · ${fmtDate(s.start)} ${label}</div>
      ${st.state !== "new" ? `<div class="bar ${st.state === "done" ? "done" : ""}"><span style="width:${pct}%"></span></div>` : ""}
    </div>
  </a>`;
}

function chips(options, current, attr) {
  return `<div class="chips">${options.map(([v, label]) =>
    `<button class="chip ${v === current ? "on" : ""}" data-${attr}="${v}">${label}</button>`).join("")}</div>`;
}

// ------------------------------------------------------------------ views
const listState = {
  series: { q: "", f: "all", shown: 40 },
  all: { q: "", f: "all", shown: 60 },
};
const scrollPos = {};

function viewHome() {
  const inProg = DATA.episodes.filter(e => status(e.id) === "progress")
    .sort((a, b) => PROG[b.id].t - PROG[a.id].t).slice(0, 6);
  const inProgIds = new Set(inProg.map(e => e.id));

  const upNext = DATA.series
    .map(s => ({ s, st: seriesStats(s) }))
    .filter(x => x.st.state === "progress")
    .map(x => ({ ...x, next: nextInSeries(x.s), t: Math.max(...x.s.eps.map(id => PROG[id]?.t || 0)) }))
    .filter(x => x.next && !inProgIds.has(x.next))
    .sort((a, b) => b.t - a.t).slice(0, 6);

  const latest = DATA.series.slice(0, 4);
  const latestEps = DATA.episodes.slice(0, 6);

  let html = "";
  if (inProg.length) html += `<h2>Continue listening</h2>` + inProg.map(e => episodeRow(e)).join("");
  if (upNext.length) html += `<h2>Up next in your series</h2>` + upNext.map(x => episodeRow(EP.get(x.next))).join("");
  if (!inProg.length && !upNext.length) {
    html += `<p class="empty">Nothing in progress yet. Pick a series below or browse the Series tab.</p>`;
  }
  html += `<h2>Latest series</h2>` + latest.map(seriesCard).join("");
  html += `<h2>Latest episodes</h2>` + latestEps.map(e => episodeRow(e)).join("");
  return { title: "The Rest Is History", html };
}

function viewSeriesList() {
  const st = listState.series;
  const html = `<input class="search" id="q" type="search" placeholder="Search series" value="${esc(st.q)}" autocomplete="off">
    ${chips([["all", "All"], ["progress", "In progress"], ["new", "Not started"], ["done", "Finished"]], st.f, "sf")}
    <div id="list"></div>`;
  return { title: "Series", html, after: renderSeriesList };
}
function renderSeriesList() {
  const st = listState.series, q = st.q.trim().toLowerCase();
  const items = DATA.series.filter(s => {
    if (st.f !== "all" && seriesStats(s).state !== st.f) return false;
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.eps.some(id => matches(EP.get(id), q));
  });
  const shown = items.slice(0, st.shown);
  $("#list").innerHTML = (shown.length ? shown.map(seriesCard).join("") : `<p class="empty">No series match.</p>`)
    + (items.length > shown.length ? `<button class="more-btn" data-more="series">Show more (${items.length - shown.length})</button>` : "")
    + `<p class="small muted" style="text-align:center">${items.length} series</p>`;
}

function viewAll() {
  const st = listState.all;
  const html = `<input class="search" id="q" type="search" placeholder="Search episodes" value="${esc(st.q)}" autocomplete="off">
    ${chips([["all", "All"], ["new", "Unplayed"], ["progress", "In progress"], ["done", "Played"], ["single", "Standalone"]], st.f, "ef")}
    <div id="list"></div>`;
  return { title: "Episodes", html, after: renderAllList };
}
function renderAllList() {
  const st = listState.all, q = st.q.trim().toLowerCase();
  const items = DATA.episodes.filter(e => {
    if (st.f === "single") { if (e.series) return false; }
    else if (st.f !== "all" && status(e.id) !== st.f) return false;
    return matches(e, q);
  });
  const shown = items.slice(0, st.shown);
  $("#list").innerHTML = (shown.length ? shown.map(e => episodeRow(e)).join("") : `<p class="empty">No episodes match.</p>`)
    + (items.length > shown.length ? `<button class="more-btn" data-more="all">Show more (${items.length - shown.length})</button>` : "")
    + `<p class="small muted" style="text-align:center">${items.length} episodes</p>`;
}

function viewSeries(id) {
  const s = SER.get(id);
  if (!s) return { title: "Not found", html: `<p class="empty">Series not found.</p>`, back: true };
  const st = seriesStats(s);
  const next = nextInSeries(s);
  const nextEp = next && EP.get(next);
  const resumeLabel = !next ? "Play from Part 1"
    : status(next) === "progress" ? `Resume Part ${nextEp.part}` : `Play Part ${nextEp.part}`;
  const html = `<div class="hero">
      <img src="${esc(s.img || DATA.podcast.image)}" alt="">
      <div>
        <div class="name">${esc(s.name)}</div>
        <div class="muted small" style="margin-top:6px">${st.total} parts · ${fmtDur(s.dur)}<br>${fmtDate(s.start)}${s.end !== s.start ? " – " + fmtDate(s.end) : ""}</div>
        <div class="bar ${st.state === "done" ? "done" : ""}"><span style="width:${Math.round(st.done / st.total * 100)}%"></span></div>
        <div class="muted small" style="margin-top:4px">${st.done} of ${st.total} played</div>
      </div>
    </div>
    <div class="actions">
      <button class="btn primary" data-play="${esc(next || s.eps[0])}" data-fresh="${next ? "" : "1"}">${resumeLabel}</button>
      ${st.state === "done"
        ? `<button class="btn" data-series-mark="${esc(s.id)}" data-val="0">Mark all unplayed</button>`
        : `<button class="btn" data-series-mark="${esc(s.id)}" data-val="1">Mark all played</button>`}
    </div>
    <h2>Parts</h2>
    ${s.eps.map(eid => episodeRow(EP.get(eid), { inSeries: true })).join("")}`;
  return { title: s.name, html, back: true };
}

function viewEpisode(id) {
  const e = EP.get(id);
  if (!e) return { title: "Not found", html: `<p class="empty">Episode not found.</p>`, back: true };
  const s = e.series ? SER.get(e.series) : null;
  const st = status(id);
  const p = PROG[id];
  const playLabel = st === "progress" ? `Resume at ${fmtClock(p.p)}` : st === "done" ? "Play again" : "Play";
  const nxt = nextPartAfter(id);
  const html = `<div class="hero">
      <img src="${esc(e.img || DATA.podcast.image)}" alt="">
      <div>
        ${s ? `<a href="#/s/${encodeURIComponent(s.id)}" class="small" style="color:var(--accent)">${esc(s.name)} · Part ${e.part} of ${s.eps.length} ›</a>` : ""}
        <div class="name" style="font-size:19px;margin-top:4px">${esc(e.title)}</div>
        <div class="muted small" style="margin-top:6px">${fmtDate(e.date)} · ${fmtDur(e.dur)} ${badge(id)}</div>
      </div>
    </div>
    <div class="actions">
      <button class="btn primary" data-play="${esc(id)}" data-fresh="${st === "done" ? "1" : ""}">${playLabel}</button>
      <button class="btn" data-mark="${esc(id)}" data-val="${st === "done" ? 0 : 1}">${st === "done" ? "Mark unplayed" : "Mark played"}</button>
      ${st === "progress" ? `<button class="btn" data-restart="${esc(id)}">Restart</button>` : ""}
      ${nxt ? `<a class="btn" href="#/e/${encodeURIComponent(nxt)}">Next part ›</a>` : ""}
    </div>
    <div class="desc">${esc(e.desc)}</div>`;
  return { title: s ? s.name : "Episode", html, back: true };
}

function viewMore() {
  const all = DATA.episodes.length;
  const done = DATA.episodes.filter(e => status(e.id) === "done").length;
  const seriesDone = DATA.series.filter(s => seriesStats(s).state === "done").length;
  const html = `<h2>Your progress</h2>
    <p>${done} of ${all} episodes played · ${seriesDone} of ${DATA.series.length} series finished</p>
    <h2>Playback</h2>
    <label class="row" style="border:0"><span class="body">Auto-play next part when an episode ends</span>
      <input type="checkbox" id="autoNext" ${SETTINGS.autoNext ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)"></label>
    <h2>Backup</h2>
    <p class="small muted">Progress is saved on this phone only. Export a backup now and then, or to move to another device.</p>
    <div class="actions">
      <button class="btn" id="exportBtn">Export progress</button>
      <button class="btn" id="importBtn">Import progress</button>
      <input type="file" id="importFile" accept="application/json,.json" hidden>
    </div>
    <h2>Data</h2>
    <p class="small muted">Episode list updated ${DATA.generated ? new Date(DATA.generated).toLocaleString("en-GB") : "?"}. It refreshes automatically every few hours.</p>
    <div class="actions"><button class="btn" id="reloadBtn">Check for new episodes</button></div>
    <h2>Install</h2>
    <p class="small muted">In Safari, tap Share → Add to Home Screen to use this like an app.</p>`;
  return { title: "More", html, after: wireMore };
}
function wireMore() {
  $("#autoNext").onchange = ev => { SETTINGS.autoNext = ev.target.checked; saveSettings(); };
  $("#exportBtn").onclick = async () => {
    const blob = new Blob([JSON.stringify({ app: "trih", exported: new Date().toISOString(), progress: PROG }, null, 1)], { type: "application/json" });
    const file = new File([blob], `trih-progress-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "TRIH progress" }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $("#importBtn").onclick = () => $("#importFile").click();
  $("#importFile").onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const incoming = obj.progress || obj;
      let n = 0;
      for (const [id, v] of Object.entries(incoming)) {
        if (!v || typeof v.p !== "number") continue;
        if (!PROG[id] || (v.t || 0) > (PROG[id].t || 0)) { PROG[id] = v; n++; }
      }
      saveProg(); toast(`Imported ${n} entries`); render();
    } catch { toast("That file couldn't be read"); }
  };
  $("#reloadBtn").onclick = async () => {
    try { await loadData(); toast(`${DATA.episodes.length} episodes loaded`); render(); }
    catch { toast("Couldn't reach the server"); }
  };
}

// ------------------------------------------------------------------ router
let currentHash = null;
function render() {
  if (!DATA) return;
  const hash = location.hash || "#/";
  if (currentHash && currentHash !== hash) scrollPos[currentHash] = window.scrollY;
  const sameView = currentHash === hash;
  currentHash = hash;
  const [, route, arg] = hash.split("/");
  const id = arg ? decodeURIComponent(arg) : null;
  let v, tab;
  if (route === "series") { v = viewSeriesList(); tab = "series"; }
  else if (route === "all") { v = viewAll(); tab = "all"; }
  else if (route === "s") { v = viewSeries(id); tab = "series"; }
  else if (route === "e") { v = viewEpisode(id); tab = null; }
  else if (route === "more") { v = viewMore(); tab = "more"; }
  else { v = viewHome(); tab = "home"; }

  const y = sameView ? window.scrollY : (scrollPos[hash] || 0);
  $("#viewTitle").textContent = v.title;
  $("#backBtn").hidden = !v.back;
  $("#view").innerHTML = v.html;
  if (v.after) v.after();
  document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
  window.scrollTo(0, y);
}

// Re-render only what's visible without losing focus (used by the player)
function refreshPlayButtons() {
  document.querySelectorAll("[data-play].play").forEach(b => {
    const id = b.dataset.play;
    b.textContent = playIcon(id);
    b.classList.toggle("now", player.id === id);
  });
}

// ------------------------------------------------------------------ player
const audio = $("#audio");
const player = { id: null, pendingSeek: null, sleepAt: null, sleepEnd: false, lastSave: 0 };
const SPEEDS = [1, 1.2, 1.5, 1.75, 2];
const SLEEPS = [0, 15, 30, 45, 60, -1]; // minutes; -1 = end of episode
let sleepIdx = 0;

function play(id, { fresh = false } = {}) {
  const e = EP.get(id);
  if (!e) return;
  if (player.id === id && audio.src) {
    if (fresh) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
    return;
  }
  if (player.id) persist(true);
  player.id = id;
  SETTINGS.current = id; saveSettings();
  const p = PROG[id];
  player.pendingSeek = fresh || !p || p.done ? 0 : p.p;
  if (fresh && p) { p.done = false; p.p = 0; saveProg(); }
  audio.src = e.url;
  audio.playbackRate = SETTINGS.speed;
  audio.play().catch(err => console.warn("play blocked", err));
  updatePlayerUI(true);
  setMediaSession(e);
}

function persist(force = false) {
  const id = player.id;
  if (!id || !isFinite(audio.currentTime)) return;
  const now = Date.now();
  if (!force && now - player.lastSave < 5000) return;
  player.lastSave = now;
  const d = isFinite(audio.duration) ? audio.duration : (EP.get(id)?.dur || 0);
  const cur = PROG[id] || {};
  const pos = audio.currentTime;
  if (pos < 1 && !cur.p) return; // nothing to save yet
  PROG[id] = { p: pos, d, done: cur.done || (d > 0 && pos >= d - PLAYED_SLACK), t: now };
  saveProg();
}

audio.addEventListener("loadedmetadata", () => {
  if (player.pendingSeek != null) {
    try { audio.currentTime = player.pendingSeek; } catch {}
    player.pendingSeek = null;
  }
  audio.playbackRate = SETTINGS.speed;
});
audio.addEventListener("play", () => { audio.playbackRate = SETTINGS.speed; updatePlayerUI(); refreshPlayButtons(); });
audio.addEventListener("pause", () => { persist(true); updatePlayerUI(); refreshPlayButtons(); });
audio.addEventListener("timeupdate", () => {
  persist();
  updateProgressUI();
  if (player.sleepAt && Date.now() >= player.sleepAt) { audio.pause(); clearSleep(); }
});
audio.addEventListener("ended", () => {
  const id = player.id;
  if (id) { PROG[id] = Object.assign(PROG[id] || {}, { p: audio.duration || 0, d: audio.duration || 0, done: true, t: Date.now() }); saveProg(); }
  if (player.sleepEnd) { clearSleep(); updatePlayerUI(); return; }
  const nxt = nextPartAfter(id);
  if (SETTINGS.autoNext && nxt) { play(nxt); toast("Playing next part"); }
  updatePlayerUI();
  if (!$("#sheet").hidden) return;
  render();
});
audio.addEventListener("error", () => { if (audio.src) toast("Couldn't load audio — check your connection"); });
document.addEventListener("visibilitychange", () => { if (document.hidden) persist(true); });
window.addEventListener("pagehide", () => persist(true));

function currentPos() {
  if (player.id && audio.src) return { cur: audio.currentTime || 0, dur: isFinite(audio.duration) ? audio.duration : (EP.get(player.id)?.dur || 0) };
  const p = PROG[SETTINGS.current], e = EP.get(SETTINGS.current);
  return { cur: p?.p || 0, dur: p?.d || e?.dur || 0 };
}

function updateProgressUI() {
  const { cur, dur } = currentPos();
  const pct = dur ? (cur / dur) * 100 : 0;
  $("#miniBar").style.width = pct + "%";
  if (!$("#sheet").hidden) {
    if (!seeking) $("#pSeek").value = dur ? Math.round((cur / dur) * 1000) : 0;
    $("#pCur").textContent = fmtClock(cur);
    $("#pRem").textContent = "-" + fmtClock(dur - cur);
  }
}

function updatePlayerUI(newTrack = false) {
  const id = player.id || SETTINGS.current;
  const e = id && EP.get(id);
  document.body.classList.toggle("has-mini", !!e);
  $("#mini").hidden = !e;
  if (!e) return;
  const s = e.series ? SER.get(e.series) : null;
  const playing = player.id === id && !audio.paused;
  if (newTrack || $("#miniTitle").dataset.id !== id) {
    $("#miniTitle").textContent = e.title;
    $("#miniTitle").dataset.id = id;
    $("#miniImg").src = e.img || DATA.podcast.image;
    $("#pImg").src = e.img || DATA.podcast.image;
    $("#pSeries").textContent = s ? `${s.name} · Part ${e.part} of ${s.eps.length}` : "";
    $("#pTitle").textContent = s ? epLabel(e) : e.title;
  }
  $("#miniPlay").textContent = playing ? "❚❚" : "▶";
  $("#pPlay").textContent = playing ? "❚❚" : "▶";
  $("#pSpeed").textContent = `${SETTINGS.speed}×`;
  $("#pNext").hidden = !nextPartAfter(id);
  updateProgressUI();
}

function skip(sec) {
  if (!player.id) { if (SETTINGS.current) play(SETTINGS.current); return; }
  audio.currentTime = Math.max(0, Math.min((audio.duration || Infinity) - 1, audio.currentTime + sec));
  persist(true);
}
function clearSleep() { player.sleepAt = null; player.sleepEnd = false; sleepIdx = 0; $("#pSleep").textContent = "Sleep: off"; }

function setMediaSession(e) {
  if (!("mediaSession" in navigator)) return;
  const s = e.series ? SER.get(e.series) : null;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s ? `${epLabel(e)} (Part ${e.part})` : e.title,
    artist: "The Rest Is History",
    album: s ? s.name : "",
    artwork: [{ src: e.img || DATA.podcast.image, sizes: "512x512", type: "image/jpeg" }],
  });
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => audio.play());
  ms.setActionHandler("pause", () => audio.pause());
  ms.setActionHandler("seekbackward", () => skip(-15));
  ms.setActionHandler("seekforward", () => skip(30));
  try { ms.setActionHandler("seekto", d => { audio.currentTime = d.seekTime; persist(true); }); } catch {}
  try { ms.setActionHandler("nexttrack", nextPartAfter(e.id) ? () => play(nextPartAfter(e.id)) : null); } catch {}
  try { ms.setActionHandler("previoustrack", null); } catch {}
}

// ------------------------------------------------------------------ events
document.addEventListener("click", ev => {
  const t = ev.target.closest("button, a");
  if (!t) return;
  const d = t.dataset;
  if (d.play) { ev.preventDefault(); play(d.play, { fresh: d.fresh === "1" }); refreshPlayButtons(); return; }
  if (d.mark) { setDone(d.mark, d.val === "1"); render(); return; }
  if (d.restart) { const p = PROG[d.restart]; if (p) { p.p = 0; p.done = false; saveProg(); } play(d.restart, { fresh: true }); render(); return; }
  if (d.seriesMark) {
    const s = SER.get(d.seriesMark);
    s.eps.forEach(id => setDone(id, d.val === "1"));
    render(); return;
  }
  if (d.sf) { listState.series.f = d.sf; listState.series.shown = 40; render(); return; }
  if (d.ef) { listState.all.f = d.ef; listState.all.shown = 60; render(); return; }
  if (d.more === "series") { listState.series.shown += 40; renderSeriesList(); return; }
  if (d.more === "all") { listState.all.shown += 60; renderAllList(); return; }
});

let searchTimer;
document.addEventListener("input", ev => {
  if (ev.target.id !== "q") return;
  const key = currentHash.startsWith("#/series") ? "series" : "all";
  listState[key].q = ev.target.value;
  listState[key].shown = key === "series" ? 40 : 60;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(key === "series" ? renderSeriesList : renderAllList, 150);
});

$("#backBtn").onclick = () => { history.length > 1 ? history.back() : (location.hash = "#/"); };
$("#miniPlay").onclick = () => { const id = player.id || SETTINGS.current; if (id) play(id); };
$("#miniOpen").onclick = () => { $("#sheet").hidden = false; updatePlayerUI(true); };
$("#miniImg").onclick = () => { $("#sheet").hidden = false; updatePlayerUI(true); };
$("#sheetClose").onclick = () => { $("#sheet").hidden = true; render(); };
$("#pPlay").onclick = () => { const id = player.id || SETTINGS.current; if (id) play(id); };
$("#pBack").onclick = () => skip(-15);
$("#pFwd").onclick = () => skip(30);
$("#pNext").onclick = () => { const n = nextPartAfter(player.id || SETTINGS.current); if (n) play(n); };
$("#pSpeed").onclick = () => {
  SETTINGS.speed = SPEEDS[(SPEEDS.indexOf(SETTINGS.speed) + 1) % SPEEDS.length];
  audio.playbackRate = SETTINGS.speed; saveSettings(); updatePlayerUI();
};
$("#pSleep").onclick = () => {
  sleepIdx = (sleepIdx + 1) % SLEEPS.length;
  const m = SLEEPS[sleepIdx];
  player.sleepAt = m > 0 ? Date.now() + m * 60000 : null;
  player.sleepEnd = m === -1;
  $("#pSleep").textContent = m === 0 ? "Sleep: off" : m === -1 ? "Sleep: end of episode" : `Sleep: ${m} min`;
};
let seeking = false;
$("#pSeek").addEventListener("input", ev => {
  seeking = true;
  const { dur } = currentPos();
  $("#pCur").textContent = fmtClock((ev.target.value / 1000) * dur);
});
$("#pSeek").addEventListener("change", ev => {
  seeking = false;
  const { dur } = currentPos();
  const target = (ev.target.value / 1000) * dur;
  if (player.id && audio.src) { audio.currentTime = target; persist(true); }
  else if (SETTINGS.current) {
    PROG[SETTINGS.current] = Object.assign(PROG[SETTINGS.current] || {}, { p: target, d: dur, done: false, t: Date.now() });
    saveProg(); updateProgressUI();
  }
});

window.addEventListener("hashchange", () => { $("#sheet").hidden = true; render(); });

// ------------------------------------------------------------------ boot
(async function boot() {
  $("#view").innerHTML = `<p class="empty">Loading episodes…</p>`;
  try {
    await loadData();
  } catch (err) {
    $("#view").innerHTML = `<p class="empty">Couldn't load the episode list.<br><span class="small">${esc(err.message)}</span></p>`;
    return;
  }
  if (SETTINGS.current && !EP.has(SETTINGS.current)) SETTINGS.current = null;
  render();
  updatePlayerUI(true);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
