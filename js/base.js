const APP_VER = "propsnba-v163";
/* Props NBA — lógica de la app (PC y celular)
 * Lee data/nba.json (lo genera scripts/update_data.py) y calcula todo en el navegador.
 * Partido guardado: [fecha, rival, local(1/0), minutos, PTS, REB, AST, TRIPLES, ROBOS, TAPONES]
 */

/* Props NBA · Base: estado, utilidades, núcleo (core.js), lesiones y partido/jugador actual. */
"use strict";


// ---------- Tipos de apuesta ----------
const STATS = PNCore.STATS;
const POS_NAME = { G: "bases", F: "aleros", C: "pivots" };
const N_OPTIONS = [5, 10, 15, 20];

// ---------- Estado ----------
let D = null;            // datos
let byId = new Map();    // jugadores por id
let byTeam = new Map();  // jugadores por equipo
const st = {
  game: null,        // {home, away, utc}
  manual: false,     // partido elegido a mano
  team: null,        // equipo del jugador
  pid: null,
  stat: "PTS",
  line: "",
  lineAuto: true,
  oOver: "",
  oUnder: "",
  oddsOpen: false,
  oddsAuto: true,
  tab: "player",
  ia: { target: 1.88, legs: 0, types: ["PTS", "REB", "AST"], games: null, seed: 0, odds: {}, excl: [], lines: {}, made: false, total: "", swap: {}, swapOpen: null, swapK: "PTS", manual: false, mlegs: [] },
  hTab: "G", hSel: null, aiN: 10,
  tLine: "",
  showAll: false,
  n: 10,
  filter: "all",     // all | h2h | others
};

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const searchEl = $("#searchBox");

// ---------- Utilidades ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : 0);
const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "");
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const statDef = () => STATS.find((s) => s.k === st.stat);
// Explicación escondida: solo se ve si la abres
const info = (html, label = "¿Cómo se calcula?") => `<details class="info"><summary><i aria-hidden="true">i</i>${label}</summary><div>${html}</div></details>`;
const chip = (k, v, cls = "") => `<span class="pill ${cls}">${k} <b>${v}</b></span>`;
const val = (g, sd = statDef()) => sd.idx.reduce((t, i) => t + (g[4 + i] || 0), 0);
const teamName = (a) => (D.teams[a] && D.teams[a].short) || a;
const initials = (n) => n.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const gDate = (d) => { const s = String(d); return `${+s.slice(6, 8)}/${+s.slice(4, 6)}`; };


// ---------- Núcleo de cálculo (core.js): los mismos modelos que usa GitHub ----------
const C = PNCore.create({ D: () => D, byTeam: () => byTeam, injOf: (pid) => injOf(pid) });
const { erf, Phi, invPhi, fair, interp, median, kMarginPts, pRange, cal, calSym, CAL, injInfo, ymdET, W_CASINO, PROP_W_MKT, PROP_NOMKT, MIN_LINE } = C;
const { model, teamDates, pValue, missing, gamePredict, kalshiOf, casinoCenter, casinoCenterDK, perMin, oddsRead } = C;

function parseOdds(s) {
  if (s == null) return null;
  const x = parseFloat(String(s).trim().replace(",", "."));
  if (!isFinite(x)) return null;
  if (Math.abs(x) >= 100) return x > 0 ? 1 + x / 100 : 1 + 100 / Math.abs(x);
  if (x > 1 && x < 50) return x;
  return null;
}
const toAmerican = (dec) => (dec >= 2 ? "+" + Math.round((dec - 1) * 100) : "-" + Math.round(100 / (dec - 1)));
const fmtDec = (d) => d.toFixed(2);


// ---------- Lesiones ----------
const PART_ES = { knee: "rodilla", ankle: "tobillo", hamstring: "isquiotibial", back: "espalda", foot: "pie", hip: "cadera",
  calf: "pantorrilla", achilles: "Aquiles", shoulder: "hombro", wrist: "muñeca", groin: "ingle", illness: "enfermedad",
  rest: "descanso", concussion: "conmoción", hand: "mano", finger: "dedo", thumb: "pulgar", toe: "dedo del pie",
  elbow: "codo", quad: "cuádriceps", quadriceps: "cuádriceps", neck: "cuello", personal: "motivo personal", suspension: "suspensión",
  oblique: "oblicuo", abdomen: "abdomen", chest: "pecho", leg: "pierna", shin: "espinilla", heel: "talón", face: "cara",
  nose: "nariz", eye: "ojo", head: "cabeza", rib: "costilla", ribs: "costillas", pelvis: "pelvis", lower: "baja", "lower leg": "pierna",
  "not injury related": "sin lesión", "g league": "Liga G", "g league two-way": "Liga G", "two-way": "Liga G", conditioning: "acondicionamiento" };
Object.assign(PART_ES, { adductor: "aductor", reconditioning: "reacondicionamiento", trade: "traspaso", "trade pending": "traspaso pendiente" });
const partEs = (p) => {
  if (!p) return "";
  const k = p.toLowerCase();
  if (PART_ES[k]) return PART_ES[k];
  const hit = Object.keys(PART_ES).find((w) => w.length > 3 && k.includes(w));
  return hit ? PART_ES[hit] : p;
};
const injOf = (pid) => (D.injById && D.injById.get(pid)) || null;
const isOut = (p) => { const i = injOf(p.id); return !!i && injInfo(i).lvl === "out"; };
function photo(id, name, cls) {
  const img = id ? `<img src="https://a.espncdn.com/i/headshots/nba/players/full/${id}.png" alt="" loading="lazy" onload="this.style.background='#E9ECF0'" onerror="this.remove()">` : "";
  return `<span class="${cls}" aria-hidden="true">${esc(initials(name))}${img}</span>`;
}
function agoTxt(iso) {
  const t = new Date(iso); if (isNaN(t)) return "";
  const h = (Date.now() - t) / 36e5;
  return h < 1 ? "hace menos de 1 h" : h < 24 ? `hace ${Math.round(h)} h` : t.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}


// ---------- Partido / jugador actual ----------
const opp = () => (st.team === st.game.home ? st.game.away : st.game.home);
const isHome = () => st.team === st.game.home;
const player = () => byId.get(st.pid);

// Jugadores sin jugar en los últimos 10 días (lesionados, etc.) van al final de la lista
const lastDate = (p) => (p.g.length ? p.g[p.g.length - 1][0] : 0);
const daysBetween = (a, b) => (Date.UTC(+String(b).slice(0, 4), +String(b).slice(4, 6) - 1, +String(b).slice(6, 8)) - Date.UTC(+String(a).slice(0, 4), +String(a).slice(4, 6) - 1, +String(a).slice(6, 8))) / 864e5;
// Titulares confirmados: "yes" | "no" | null (todavía no salen)
const gameOf = (t) => (D.today || []).find((g) => g.home === t || g.away === t);
function starterOf(p) {
  const g = gameOf(p.t), s = g && D.starters[g.id];
  if (!s || !s[p.t]) return null;
  return s[p.t].includes(p.id) ? "yes" : "no";
}
const usualStarter = (p) => avg(p.g.slice(-10).map((g) => g[3])) >= 24;
function starterTag(p) {
  const s = starterOf(p);
  if (s === "yes") return `<i class="inj ok">Titular ✅</i> `;
  if (s === "no" && usualStarter(p)) return `<i class="inj dtd">Titular ❌</i> `;
  return "";
}
const inactive = (p) => daysBetween(lastDate(p), D.latest) > 10;
function teamPlayers(team) {
  const mins = (p) => avg(p.g.slice(-10).map((g) => g[3]));
  return (byTeam.get(team) || []).slice().sort((a, b) => ((inactive(a) || isOut(a)) - (inactive(b) || isOut(b))) || (mins(b) - mins(a)));
}

// Momios de la casa (DraftKings, publicados por ESPN): main = [línea, MÁS, MENOS], alt = [[línea, MÁS], ...]
const bookOf = (pid, k) => (D.odds && D.odds[String(pid)] && D.odds[String(pid)][k]) || null;
function bookAt(pid, k, line) {
  const b = bookOf(pid, k);
  if (!b) return null;
  if (b.main && Math.abs(b.main[0] - line) < 0.01) return { over: b.main[1], under: b.main[2] };
  const al = (b.alt || []).find((x) => Math.abs(x[0] - line) < 0.01);
  return al ? { over: al[1], under: null } : null;
}
function syncOdds() {
  if (!st.oddsAuto) return;
  const v = parseFloat(String(st.line).replace(",", "."));
  const o = isFinite(v) ? bookAt(st.pid, st.stat, v) : null;
  st.oOver = o && o.over ? o.over.toFixed(2) : "";
  st.oUnder = o && o.under ? o.under.toFixed(2) : "";
  const a1 = $("#oOver"), a2 = $("#oUnder");
  if (a1) a1.value = st.oOver;
  if (a2) a2.value = st.oUnder;
}
function autoLine() {
  const b = bookOf(st.pid, st.stat);
  st.lineAuto = true;
  st.oddsAuto = true;
  st.line = b && b.main ? b.main[0].toFixed(1) : suggestLine();
  syncOdds();
}

function suggestLine() {
  const p = player();
  if (!p) return "";
  const v = p.g.slice(-st.n).map((g) => val(g));
  if (!v.length) return "0.5";
  return (Math.floor(avg(v)) + 0.5).toFixed(1);
}

function setN(n) {
  st.n = n;
  if (st.lineAuto) autoLine();
  const y = window.scrollY;
  renderAll();
  window.scrollTo(0, y);
}

function setTeam(team) {
  st.team = team; st.showAll = false;
  const ps = teamPlayers(team);
  st.pid = ps.length ? ps[0].id : null;
  autoLine();
}

function setGame(g, manual) {
  if (!st.game || st.game.home !== g.home || st.game.away !== g.away) st.tLine = "";
  st.game = g; st.manual = !!manual;
  if (st.team !== g.home && st.team !== g.away) setTeam(g.away);
}

function selectPlayer(pid) {
  const p = byId.get(pid);
  if (!p) return;
  const t = p.t;
  if (!(st.game && (st.game.home === t || st.game.away === t))) {
    const g = (D.today || []).find((x) => x.home === t || x.away === t);
    if (g) setGame(g, false);
    else {
      const other = Object.keys(D.teams).find((a) => a !== t);
      setGame({ home: t, away: other }, true);
    }
  }
  st.team = t; st.pid = pid; autoLine();
  renderAll();
}
