const APP_VER = "propsnba-v115";
/* Props NBA — lógica de la app (PC y celular)
 * Lee data/nba.json (lo genera scripts/update_data.py) y calcula todo en el navegador.
 * Partido guardado: [fecha, rival, local(1/0), minutos, PTS, REB, AST, TRIPLES, ROBOS, TAPONES]
 */
(function () {
  "use strict";

  // ---------- Tipos de apuesta ----------
  const STATS = [
    { k: "PTS", label: "Puntos", unit: "puntos", idx: [0] },
    { k: "REB", label: "Rebotes", unit: "rebotes", idx: [1] },
    { k: "AST", label: "Asistencias", unit: "asistencias", idx: [2] },
    { k: "FG3M", label: "Triples", unit: "triples", idx: [3] },
    { k: "PR", label: "Pts + Reb", unit: "pts+reb", idx: [0, 1] },
    { k: "PRA", label: "Pts + Reb + Ast", unit: "pts+reb+ast", idx: [0, 1, 2] },
    { k: "SB", label: "Robos + Tapones", unit: "robos+tapones", idx: [4, 5] },
  ];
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

  function erf(x) { // Abramowitz-Stegun
    const s = Math.sign(x); x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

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

  function perMin(games, sd) {
    const m = sum(games.map((g) => g[3]));
    return m > 0 ? sum(games.map((g) => val(g, sd))) / m : 0;
  }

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
  function injInfo(i) {
    const s = (i.s || "").toLowerCase();
    if (i.susp) return { txt: "Suspendido", lvl: "out" };
    if (s === "out") return { txt: "Fuera", lvl: "out" };
    if (s.includes("doubt")) return { txt: "Poco probable", lvl: "out" };
    if (s.includes("question") || s.includes("day")) return { txt: "Duda", lvl: "dtd" };
    if (s.includes("probable")) return { txt: "Probable", lvl: "ok" };
    return { txt: i.s || "Reporte", lvl: "dtd" };
  }
  const injOf = (pid) => (D.injById && D.injById.get(pid)) || null;
  const isOut = (p) => { const i = injOf(p.id); return !!i && injInfo(i).lvl === "out"; };
  function photo(id, name, cls) {
    const img = id ? `<img src="https://a.espncdn.com/i/headshots/nba/players/full/${id}.png" alt="" loading="lazy" onload="this.style.background='#e9edf2'" onerror="this.remove()">` : "";
    return `<span class="${cls}" aria-hidden="true">${esc(initials(name))}${img}</span>`;
  }
  function agoTxt(iso) {
    const t = new Date(iso); if (isNaN(t)) return "";
    const h = (Date.now() - t) / 36e5;
    return h < 1 ? "hace menos de 1 h" : h < 24 ? `hace ${Math.round(h)} h` : t.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
  }

  // Calibración medida con ~65,000 líneas de esta temporada (probabilidad que daba el modelo -> % real de acierto).
  // Un punto menos que lo medido, para ser conservadores.
  const CAL = [[0.5, 0.5], [0.6, 0.59], [0.66, 0.665], [0.71, 0.725], [0.76, 0.79], [0.81, 0.855], [0.86, 0.91], [0.89, 0.94], [0.915, 0.965], [0.93, 0.975], [0.97, 0.98]];
  function cal(p) {
    for (let i = 1; i < CAL.length; i++) {
      const [x0, y0] = CAL[i - 1], [x1, y1] = CAL[i];
      if (p <= x1) return y0 + (y1 - y0) * (p - x0) / (x1 - x0);
    }
    return CAL[CAL.length - 1][1];
  }
  const calSym = (p) => (p >= 0.5 ? cal(p) : 1 - cal(1 - p));

  // ---------- Modelo de proyección ----------
  const PROP_W_MKT = 0.65;   // peso de DraftKings (sin margen) en la probabilidad de una prop
  const PROP_NOMKT = 0.6;    // sin cuota del casino, la probabilidad de las estadísticas se acerca al 50 % (era demasiado segura)
  function model(p, sd, opp, isHome, line) {
    const G = p.g.filter((g) => g[3] > 0);
    const last = G.slice(-30);
    let sv = 0, sm = 0;
    last.forEach((g, i) => { const w = Math.pow(0.5, (last.length - 1 - i) / 10); sv += w * val(g, sd); sm += w * g[3]; });
    const rate = sm > 0 ? sv / sm : 0;

    const l10 = G.slice(-10);
    let mw = 0, mm = 0;
    l10.forEach((g, i) => { const w = Math.pow(0.5, (l10.length - 1 - i) / 4); mw += w; mm += w * g[3]; });
    const expMin = mw > 0 ? mm / mw : 0;
    const base = rate * expMin;

    // Defensa del rival contra su posición
    const t = D.teams[opp] || {};
    const pos = p.pos || "F";
    const tAllow = t.allow && t.allow[pos] ? sum(sd.idx.map((i) => t.allow[pos][i])) : 0;
    const lAllow = sum(sd.idx.map((i) => D.league.allow[pos][i]));
    const rawDef = tAllow > 0 && lAllow > 0 ? tAllow / lAllow : 1;
    const fDef = clamp(1 + 0.6 * (rawDef - 1), 0.85, 1.15);

    // Local / visitante
    const home = G.filter((g) => g[2] === 1), away = G.filter((g) => g[2] === 0);
    let fHA = 1;
    if (home.length >= 3 && away.length >= 3 && perMin(G, sd) > 0) {
      const ratio = perMin(isHome ? home : away, sd) / perMin(G, sd);
      fHA = clamp(1 + 0.5 * (ratio - 1), 0.94, 1.06);
    }

    // H2H (esta temporada + la pasada)
    const all = (p.p || []).concat(G).filter((g) => g[3] > 0);
    const h2h = all.filter((g) => g[1] === opp);
    let fH2H = 1;
    if (h2h.length && perMin(all, sd) > 0) {
      const ratio = perMin(h2h, sd) / perMin(all, sd);
      const w = h2h.length / (h2h.length + 8);
      fH2H = clamp(1 + w * (ratio - 1), 0.88, 1.12);
    }

    const proj = base * fDef * fHA * fH2H;
    const dDef = base * (fDef - 1);
    const dHA = base * fDef * (fHA - 1);
    const dH2H = base * fDef * fHA * (fH2H - 1);

    // Dispersión y probabilidad
    const recent = G.slice(-20).map((g) => val(g, sd));
    const mean = avg(recent);
    let sdv = recent.length > 1 ? Math.sqrt(sum(recent.map((x) => (x - mean) ** 2)) / (recent.length - 1)) : proj * 0.4;
    sdv = Math.max(sdv, 0.9 * Math.sqrt(Math.max(proj, 0.5)), 0.8);
    const pN = 1 - Phi((line - proj) / sdv);
    const hits = recent.filter((x) => x > line).length;
    const pE = (hits + 1) / (recent.length + 2);
    // Mitad curva normal y mitad "cuántas veces la pasó" (probado con 18,510 props: acierta más que 75/25)
    const pStat = calSym(clamp(0.5 + 0.88 * (0.5 * pN + 0.5 * pE - 0.5), 0.03, 0.97));

    // Mezcla con DraftKings: su línea principal (las dos cuotas, sin margen) da el promedio que espera la casa.
    // Probado con 748 props con línea real: solo estadísticas decía 64 % y acertaba 55 %; con 65 % casino queda calibrado.
    let pOver = 0.5 + PROP_NOMKT * (pStat - 0.5), pMkt = null, projMkt = null;
    const bk = D.odds && D.odds[String(p.id)] && D.odds[String(p.id)][sd.k];
    if (bk && bk.main && bk.main[1] > 1 && bk.main[2] > 1) {
      const fo = (1 / bk.main[1]) / (1 / bk.main[1] + 1 / bk.main[2]);
      projMkt = bk.main[0] + sdv * invPhi(fo);
      pMkt = clamp(1 - Phi((line - projMkt) / sdv), 0.02, 0.98);
      pOver = PROP_W_MKT * pMkt + (1 - PROP_W_MKT) * pStat;
    }
    const projFinal = projMkt != null ? PROP_W_MKT * projMkt + (1 - PROP_W_MKT) * proj : proj;

    return { G, proj: projFinal, projStat: proj, projMkt, base, expMin, rawDef, fDef, fHA, fH2H, dDef, dHA, dH2H, pOver, pStat, pMkt, h2h, all, sdv, nGames: G.length };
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

  // ---------- Render principal ----------
  function renderAll() {
    const p = player();
    const sd = statDef();
    const today = D.today || [];
    const teamsSorted = Object.keys(D.teams).sort((a, b) => teamName(a).localeCompare(teamName(b)));
    const opt = (a, sel) => `<option value="${a}"${a === sel ? " selected" : ""}>${esc(teamName(a))}</option>`;

    const gameBtns = today.map((g, i) => {
      const on = !st.manual && st.game && st.game.home === g.home && st.game.away === g.away;
      const time = g.utc ? new Date(g.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : (g.status || "");
      return `<button class="game${on ? " on" : ""}" data-game="${i}" aria-pressed="${on}">
        <span class="m">${esc(teamName(g.away))} @ ${esc(teamName(g.home))}</span>
        <span class="t">${g.done || (liveBox[g.id] && liveBox[g.id].done) ? "Terminado" : liveBox[g.id] && liveBox[g.id].state === "in" ? "En juego" : esc(time)}</span></button>`;
    }).join("");

    const selG = st.game ? today.find((g) => !st.manual && g.home === st.game.home && g.away === st.game.away) : null;
    const selTime = selG && selG.utc ? new Date(selG.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "";
    const gSel = `<button class="gsel" id="gSel" aria-expanded="${!!st.gOpen}" aria-controls="gamesList">
        <span class="m">${st.game ? `${esc(teamName(st.game.away))} @ ${esc(teamName(st.game.home))}` : "Elige un partido"}</span>
        <span class="t">${st.manual ? "a mano" : esc(selTime)}</span><i aria-hidden="true">▾</i></button>`;
    const manualForm = st.manual ? `<div class="manual">
        <label for="mAway">Visitante</label><select id="mAway">${teamsSorted.map((a) => opt(a, st.game.away)).join("")}</select>
        <label for="mHome">Local</label><select id="mHome">${teamsSorted.map((a) => opt(a, st.game.home)).join("")}</select>
      </div>` : "";

    const ps = teamPlayers(st.team);
    const minsL10 = (x) => Math.round(avg(x.g.slice(-st.n).map((g) => g[3])));
    const shortName = (n) => { const w = n.split(" "); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : n; };
    const POS_LABEL = { G: "Base", F: "Alero", C: "Pivot" };
    const LIMIT = 6;
    let shown = st.showAll ? ps : ps.slice(0, LIMIT);
    if (!st.showAll && p && !shown.includes(p)) shown = shown.concat(p);
    const playerCards = shown.map((x) => {
      const off = inactive(x);
      const on = x.id === st.pid;
      const inj = injOf(x.id), ii = inj && injInfo(inj);
      return `<button class="pl${off || (ii && ii.lvl === "out") ? " off" : ""}" data-pid="${x.id}" aria-pressed="${on}">
        ${photo(x.id, x.n, "pa")}
        <span class="pi"><span class="pn">${esc(x.n)}</span><span class="pp">${ii ? `<i class="inj ${ii.lvl}">${ii.txt}</i> ` : starterTag(x)}${POS_LABEL[x.pos] || "Jugador"}${off ? ` · sin jugar desde ${gDate(lastDate(x))}` : ` · ${x.g.length} partidos`}</span></span>
        <span class="pm">${off ? "—" : `<b>${minsL10(x)}</b><small>min</small>`}</span>
        <span class="pc" aria-hidden="true">${on ? "✓" : ""}</span></button>`;
    }).join("") + (ps.length > LIMIT ? `<button class="plmore" id="plMore">${st.showAll ? "Ver menos" : `Ver todos (${ps.length})`}</button>` : "");
    const statAvg = (s) => (p ? r1(avg(p.g.slice(-st.n).map((g) => val(g, s)))) : "–");

    const tabs = `<div class="tabs" role="tablist" aria-label="Vista">
          <button role="tab" data-tab="player" aria-selected="${st.tab === "player"}">Props</button>
          <button role="tab" data-tab="game" aria-selected="${st.tab === "game"}">Análisis IA</button>
          <button role="tab" data-tab="ia" aria-selected="${st.tab === "ia"}">Props IA</button>
          <button role="tab" data-tab="odds" aria-selected="${st.tab === "odds"}">Odds</button>
        </div>`;
    view.innerHTML = `
${tabs.replace(/^        /gm, "    ")}
    <div id="sSlot"></div>
    <div class="layout">
      <aside class="side"${st.tab === "ia" ? " hidden" : ""}>
        ${st.tab === "game" || st.tab === "odds" ? `<div class="bmode gmode" role="group" aria-label="Ver">${[["hoy", `${slateDate().toDateString() === new Date().toDateString() ? "Hoy" : slateDate().toDateString() === new Date(Date.now() + 864e5).toDateString() ? "Mañana" : "Partidos"} · ${esc(slateDate().toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " "))}`], ["cal", `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Calendario`]].map(([k, l]) => `<button data-gm="${k}" aria-pressed="${((st.tab === "odds" ? st.oMode : st.gMode) || "hoy") === k}">${l}</button>`).join("")}</div>` : ""}
        ${(st.tab === "game" && st.gMode === "cal") || (st.tab === "odds" && st.oMode === "cal") ? "" : gSel}
        <div class="games" id="gamesList"${st.gOpen && !(st.tab === "game" && st.gMode === "cal") && !(st.tab === "odds" && st.oMode === "cal") ? "" : " hidden"}>
          ${gameBtns || `<div class="empty">No hay partidos hoy. Elige los equipos a mano.</div>`}
          <button class="linkbtn" id="manualBtn" aria-expanded="${st.manual}">${st.manual ? "Partido elegido a mano" : "Otro partido…"}</button>
        </div>
        ${manualForm}
      </aside>

      <main class="main">
        ${st.tab !== "player" ? `<div id="gview" style="display:flex;flex-direction:column;gap:20px"></div>` : `
        <section class="card pcard1">
          <div class="lteams pteams" role="group" aria-label="Equipo">
            ${[st.game.away, st.game.home].map((t) => `<button data-team="${t}" aria-pressed="${st.team === t}">${photoTeam(t)}${esc(teamName(t))}</button>`).join("")}
          </div>
          ${(() => {
            const BEST = ["PTS", "REB", "AST", "FG3M", "PR", "PRA"];
            const oT = st.team === st.game.home ? st.game.away : st.game.home, hm = st.team === st.game.home;
            const best = (x) => {
              if (inactive(x)) return null;
              let b = null;
              BEST.forEach((k) => { const sd2 = STATS.find((y) => y.k === k), bk = bookOf(x.id, k); if (!bk || !bk.main) return;
                const pr = model(x, sd2, oT, hm, bk.main[0]).pOver, pp = Math.max(pr, 1 - pr);
                if (!b || pp > b.p) b = { k, p: pp }; });
              return b;
            };
            const LBL = { PTS: "PTS", REB: "REB", AST: "AST", FG3M: "3PT", PR: "P+R", PRA: "PRA" };
            const tag = (x) => { const inj = injOf(x.id), ii = inj && injInfo(inj);
              if (ii && ii.lvl === "out") return `<span class="pbadge out">Fuera</span>`;
              const b = best(x); return b ? `<span class="pbadge">${LBL[b.k]} ${Math.round(b.p * 100)}%</span>` : ""; };
            const sub = (x) => { const inj = injOf(x.id), ii = inj && injInfo(inj);
              return `${POS_LABEL[x.pos] || "Jugador"} · ${inactive(x) ? `sin jugar desde ${gDate(lastDate(x))}` : `${minsL10(x)} min`}${ii && ii.lvl !== "out" ? ` · <i class="inj ${ii.lvl}">${ii.txt}</i>` : starterOf(x) === "yes" ? ` · <span class="pok">✓ Titular</span>` : ""}`; };
            const cur = p ? `<button class="psel" id="pSel" aria-expanded="${!!st.plOpen}">${photo(p.id, p.n, "pa")}<span class="pst"><b>${esc(p.n)}</b><small>${sub(p)}</small></span>${tag(p)}<i aria-hidden="true">${st.plOpen ? "▴" : "▾"}</i></button>` : `<div class="empty">Sin jugadores con partidos esta temporada.</div>`;
            const list = st.plOpen ? `<div class="plist" role="listbox" aria-label="Jugador"><div class="plh"><span>Jugador · minutos</span><span>Mejor prop</span></div>
              ${shown.map((x) => { const inj = injOf(x.id), ii = inj && injInfo(inj), off = inactive(x) || (ii && ii.lvl === "out");
                return `<button class="pli${off ? " off" : ""}" data-pid="${x.id}" role="option" aria-selected="${x.id === st.pid}">${photo(x.id, x.n, "pa")}<span class="pst"><b>${esc(x.n)}</b><small>${sub(x)}</small></span>${tag(x)}${x.id === st.pid ? `<i class="pck" aria-hidden="true">✓</i>` : ""}</button>`; }).join("")}
              ${ps.length > LIMIT ? `<button class="plmore" id="plMore">${st.showAll ? "Ver menos" : `Ver los ${ps.length} ›`}</button>` : ""}</div>` : "";
            return cur + list;
          })()}
        </section>
        <section class="card pcard2">
          <div class="ptyh"><b>Tipo de apuesta</b><label class="pnsel"><span>Últimos</span><select id="nSel" aria-label="Cuántos partidos usar">${N_OPTIONS.map((k) => `<option value="${k}"${k === st.n ? " selected" : ""}>${k}</option>`).join("")}</select><i aria-hidden="true">▾</i></label></div>
          <div class="ptypes" role="group" aria-label="Tipo de apuesta">
            ${STATS.filter((s2) => s2.k !== "SB").map((s2) => `<button data-stat="${s2.k}" aria-pressed="${s2.k === st.stat}"><span>${s2.k === "AST" ? "Asist." : s2.k === "PR" ? "P+R" : s2.k === "PRA" ? "P+R+A" : s2.label}</span><b>${statAvg(s2)}</b></button>`).join("")}
          </div>
          <div class="pline">
            <button id="lineDown" aria-label="Bajar la línea 1">−</button>
            <label class="plv"><input id="line" inputmode="decimal" value="${esc(st.line)}" aria-describedby="lineHint"><small id="lineHint"></small></label>
            <button id="lineUp" aria-label="Subir la línea 1">+</button>
          </div>
          <details class="odds" id="odds"${st.oddsOpen ? " open" : ""}>
            <summary>Cuotas de tu casa <span>· opcional</span></summary>
            <div class="fields">
              <div class="field"><label for="oOver">Momio MÁS</label><input id="oOver" inputmode="decimal" placeholder="ej. 1.87" value="${esc(st.oOver)}"></div>
              <div class="field"><label for="oUnder">Momio MENOS</label><input id="oUnder" inputmode="decimal" placeholder="ej. -115" value="${esc(st.oUnder)}"></div>
            </div>
          </details>
        </section>
        <div id="res" style="display:flex;flex-direction:column;gap:20px"></div>`}
      </main>
    </div>`;

    // Buscador fijo debajo de las pestañas (solo en Props)
    const sb = $("#searchBox") || searchEl;
    if (st.tab === "player") { $("#sSlot").appendChild(sb); sb.hidden = false; } else { sb.hidden = true; document.body.appendChild(sb); }
    // Eventos
    view.querySelectorAll("[data-game]").forEach((b) => b.addEventListener("click", () => { st.gOpen = false; setGame(today[+b.dataset.game], false); renderAll(); }));
    const gs = $("#gSel");
    if (gs) gs.addEventListener("click", () => { st.gOpen = !st.gOpen; const y = window.scrollY; renderAll(); window.scrollTo(0, y); });
    $("#manualBtn").addEventListener("click", () => {
      if (!st.manual) { st.manual = true; } else if (today.length) { setGame(today[0], false); }
      renderAll();
    });
    const mA = $("#mAway"), mH = $("#mHome");
    if (mA) {
      const upd = () => { if (mA.value === mH.value) return; setGame({ away: mA.value, home: mH.value }, true); renderAll(); };
      mA.addEventListener("change", upd); mH.addEventListener("change", upd);
    }
    view.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.tab === "odds" && st.tab !== "odds") st.gOpen = true; st.tab = b.dataset.tab; renderAll(); }));
    view.querySelectorAll("[data-gm]").forEach((b) => b.addEventListener("click", () => { if (st.tab === "odds") { st.oMode = b.dataset.gm; st.oGid = null; } else { st.gMode = b.dataset.gm; st.pGid = null; } renderAll(); }));
    if (st.tab === "game") { if (st.gMode === "cal") renderPast(); else renderGame(); return; }
    if (st.tab === "odds") { renderOdds(); return; }
    if (st.tab === "ia") { renderIA(); return; }
    view.querySelectorAll("[data-team]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.team !== st.team) { setTeam(b.dataset.team); renderAll(); } }));
    view.querySelectorAll("[data-pid]").forEach((b) => b.addEventListener("click", () => { st.pid = +b.dataset.pid; st.showAll = false; st.plOpen = false; autoLine(); renderAll(); }));
    const pSel = $("#pSel"); if (pSel) pSel.addEventListener("click", () => { st.plOpen = !st.plOpen; keepScroll(renderAll); });
    const nSel = $("#nSel"); if (nSel) nSel.addEventListener("change", () => setN(+nSel.value));
    const more = $("#plMore");
    if (more) more.addEventListener("click", () => { st.showAll = !st.showAll; keepScroll(renderAll); });
    const bump = (d) => { const v = parseFloat(String(st.line).replace(",", ".")); st.line = (isFinite(v) ? Math.max(0.5, v + d) : 0.5).toFixed(1); st.lineAuto = false; $("#line").value = st.line; syncOdds(); renderResult(); };
    $("#lineDown").addEventListener("click", () => bump(-1));
    $("#lineUp").addEventListener("click", () => bump(1));
    view.querySelectorAll("[data-stat]").forEach((b) => b.addEventListener("click", () => { st.stat = b.dataset.stat; autoLine(); renderAll(); }));
    $("#line").addEventListener("input", (e) => { st.line = e.target.value; st.lineAuto = false; syncOdds(); renderResult(); });
    $("#odds").addEventListener("toggle", (e) => { st.oddsOpen = e.target.open; });
    $("#oOver").addEventListener("input", (e) => { st.oOver = e.target.value; st.oddsAuto = false; renderResult(); });
    $("#oUnder").addEventListener("input", (e) => { st.oUnder = e.target.value; st.oddsAuto = false; renderResult(); });

    renderResult();
  }

  // ---------- Resultado + explicaciones ----------
  function renderResult() {
    const res = $("#res");
    const p = player();
    const sd = statDef();
    const hint = $("#lineHint");
    const bk = bookOf(st.pid, st.stat);
    hint.textContent = bk && bk.main && st.oddsAuto && Math.abs(parseFloat(st.line) - bk.main[0]) < 0.01
      ? `línea ${String(D.oddsBook || "Casa").replace(/^Draft Kings$/i, "DraftKings")} · ${fmtDec(bk.main[1])} / ${fmtDec(bk.main[2])}`
      : st.lineAuto ? "sugerida · pon la de tu casa" : "tu línea";
    if (!p) { res.innerHTML = `<div class="card">Este equipo no tiene jugadores con partidos esta temporada.</div>`; return; }
    const line = parseFloat(String(st.line).replace(",", "."));
    if (!isFinite(line)) { res.innerHTML = `<div class="card">Escribe la línea (por ejemplo 24.5) para ver el análisis.</div>`; return; }

    const o = opp(), home = isHome();
    const m = model(p, sd, o, home, line);
    const over = m.pOver >= 0.5;
    const pp = over ? m.pOver : 1 - m.pOver;
    const sideTxt = over ? "MÁS" : "MENOS";

    let lvl;
    if (m.nGames < 5) lvl = "mid";
    else lvl = pp >= 0.6 ? "good" : pp >= 0.54 ? "mid" : "bad";
    const title = { good: "BUENA APUESTA", mid: "APUESTA DUDOSA", bad: "MEJOR EVÍTALA" }[lvl];
    const pick = lvl === "bad"
      ? `Sin ventaja clara. Si apuestas, mejor <b>${sideTxt} de ${r1(line)} ${sd.unit}</b>`
      : `Apuesta a <b>${sideTxt} de ${r1(line)} ${sd.unit}</b>`;

    // Probabilidad que marca el momio de la casa (si das los dos, se le quita el margen)
    const dO = parseOdds(st.oOver), dU = parseOdds(st.oUnder);
    let book = null;
    if (dO && dU) {
      const io = 1 / dO, iu = 1 / dU;
      book = { p: (over ? io : iu) / (io + iu), noVig: true };
    } else if (over ? dO : dU) book = { p: 1 / (over ? dO : dU), noVig: false };
    else if (dO || dU) book = { other: true };
    const l10 = m.G.slice(-10);
    const side10 = l10.filter((g) => (over ? val(g, sd) > line : val(g, sd) < line)).length;
    const oddsTile = `<div class="tile"><span class="k">Últimos ${l10.length} partidos</span><span class="v">${side10} de ${l10.length}</span><span class="s">${over ? "pasó" : "quedó debajo de"} la línea</span></div>`;

    const POSN = { G: "Base", F: "Alero", C: "Pivot" };
    const pctV = Math.round(pp * 100);
    const lvC = pctV >= 60 ? "hi" : pctV >= 52 ? "md" : "lo";
    const sideOdds = over ? dO : dU;
    const hits = [5, 10, 15, 20].map((k) => {
      const gs = m.G.slice(-k);
      const h = gs.filter((g) => (over ? val(g, sd) > line : val(g, sd) < line)).length;
      return { k, h, n: gs.length, c: gs.length && h / gs.length >= 0.7 ? "hi" : gs.length && h / gs.length >= 0.5 ? "md" : "lo" };
    });
    const minsN = Math.round(avg(p.g.slice(-st.n).map((g) => g[3])));
    const inj = injOf(p.id), ii = inj && injInfo(inj);
    const gCur = gameOf(p.t);
    const vsTxt = `${esc(p.t)} · ${POSN[p.pos] || "Jugador"} · vs ${esc(o)} (${home ? "local" : "visita"})`;
    const bkName = String(D.oddsBook || "Casino").replace(/^Draft Kings$/i, "DraftKings");
    const ps0 = Math.round((over ? m.pStat : 1 - m.pStat) * 100), pm0 = m.pMkt != null ? Math.round((over ? m.pMkt : 1 - m.pMkt) * 100) : book && book.p ? Math.round(book.p * 100) : null;
    const kp0 = gCur && D.kalshi && D.kalshi[gCur.id] && D.kalshi[gCur.id].props && D.kalshi[gCur.id].props[String(p.id)];
    const krow = kp0 && kp0[sd.k] && kp0[sd.k].find((x) => Math.abs(x[0] - line) < 0.01);
    const kz0 = krow ? Math.round((over ? krow[1] : 1 - krow[1]) * 100) : null;
    const defPct = Math.round((m.fDef - 1) * 100);
    // Gráfica de barras: últimos N partidos contra la línea
    const lastN = m.G.slice(-st.n), vmax = Math.max(line * 1.3, ...lastN.map((g) => val(g, sd)), 1);
    const passN = lastN.filter((g) => (over ? val(g, sd) > line : val(g, sd) < line)).length;
    const barsHTML = lastN.map((g) => { const v = val(g, sd), ok = over ? v > line : v < line;
      return `<div class="pbar"><span>${r1(v)}</span><i class="${ok ? "ok" : "no"}" style="height:${Math.max(3, Math.round(v / vmax * 96))}px" title="${esc(gDate(g[0]))} vs ${esc(g[1])}"></i></div>`; }).join("");
    const srcRow = (n, v, cls, w) => `<div class="psrc ${cls}"><span>${n}</span><div><i style="width:${v}%"></i></div><b>${v}%</b><small>${w}</small></div>`;
    const verdictHTML = `
    <section class="pcard pcard3" aria-live="polite">
      <div class="pch">
        ${photo(p.id, p.n, "pa")}
        <div class="pcn"><b>${esc(p.n)}</b><small>${vsTxt}</small></div>
        ${ii ? `<span class="ptag ${ii.lvl}">${esc(ii.txt)}</span>` : starterOf(p) === "yes" ? `<span class="ptag ok">✓ Titular</span>` : starterOf(p) === "no" ? `<span class="ptag no">Banca</span>` : ""}
      </div>
      <div class="pcm">
        <div><div class="pck">${esc(sd.label)}</div><div class="pcl">${over ? "Más" : "Menos"} de ${r1(line)}</div></div>
        <div class="pcp ${lvC}"><b>${pctV}%</b><small class="pcps">probabilidad</small></div>
      </div>
      <div class="pcbar ${lvC}"><i style="width:${pctV}%"></i></div>
      <div class="p3box">
        <div><small>Esperamos</small><b>${r1(m.proj)}</b></div>
        <div><small>${sideOdds ? (st.oddsAuto && bk ? "Cuota DK" : "Tu cuota") : "Cuota"}</small><b>${sideOdds ? fmtDec(sideOdds) : "—"}</b></div>
        <div><small>Rival permite</small><b class="${defPct > 0 ? (over ? "up" : "dn") : defPct < 0 ? (over ? "dn" : "up") : ""}">${defPct > 0 ? "+" : defPct < 0 ? "−" : ""}${Math.abs(defPct)}%</b></div>
      </div>
      ${lastN.length ? `<div class="pchart"><div class="pchh"><b>Últimos ${lastN.length} partidos</b><span>${passN} de ${lastN.length} ${over ? "pasó" : "quedó debajo de"} ${r1(line)}</span></div>
        <div class="pbars">${barsHTML}<u style="bottom:${Math.round(line / vmax * 96)}px"></u></div></div>` : ""}
      <div class="hits">${hits.map((x) => `<div class="${x.c}"><small>Últ. ${x.k}</small><b>${x.h}/${x.n}</b></div>`).join("")}</div>
      <div class="psrcs"><div class="pchh"><b>De dónde sale el ${pctV}%</b><span>peso</span></div>
        ${srcRow("Estadísticas", ps0, "s1", m.pMkt != null ? "35%" : "")}
        ${pm0 != null ? srcRow(esc(bkName), pm0, "s2", m.pMkt != null ? "65%" : "") : ""}
        ${kz0 != null ? srcRow("Kalshi", kz0, "s3", "dato") : ""}
        ${info(`<p>${m.pMkt != null ? `El ${pctV}% mezcla 65% la línea de ${esc(bkName)} (sin su margen) y 35% las estadísticas. Probado con líneas reales: las estadísticas solas se sobreconfiaban.` : "Sin cuota del casino para este jugador: el % se acerca al 50% porque las estadísticas solas suelen exagerar."}</p>${kz0 != null ? `<p>Kalshi solo como dato (${krow[2] ? krow[2] + " contratos" : "casi sin movimiento"}): no se mezcla.</p>` : ""}<p>Los cuadritos dicen cuántas veces ${over ? "pasó" : "quedó debajo de"} ${r1(line)} en sus últimos 5, 10, 15 y 20.</p>`)}
      </div>
      <div class="pacts"><button id="whyBtn" aria-expanded="${!!st.whyOpen}">¿Por qué? ${st.whyOpen ? "▴" : "▾"}</button><button id="toIA" class="pri">＋ A mi Props IA</button></div>
      ${(() => { if (!inj) return inactive(p) ? `<div class="alert dtd">Ojo: no juega desde el ${gDate(lastDate(p))}. Revisa si está lesionado antes de apostar.</div>` : "";
        return `<div class="alert ${ii.lvl}"><b>${ii.lvl === "out" ? "No apuestes todavía:" : "Ojo:"}</b> ${esc(p.n)} aparece como <b>${ii.txt}</b>${inj.part ? ` (${esc(partEs(inj.part))})` : ""} en el reporte de lesiones.</div>`; })()}
      ${starterOf(p) === "no" && usualStarter(p) && !inj ? `<div class="alert dtd"><b>Ojo:</b> hoy no está entre los titulares confirmados. Puede jugar menos minutos de lo normal.</div>` : ""}
      ${m.nGames < 8 ? `<div class="alert dtd">Pocos partidos (${m.nGames}): menos seguro.</div>` : ""}
    </section>`;

    res.innerHTML = verdictHTML + (st.whyOpen ? `<div class="row2" id="whyBox">${whyHTML(p, sd, m, o, home, line, over)}${rivalHTML(p, sd, m, o)}</div>` + gamesHTML(p, sd, m, o, line) : "") + injuriesHTML();
    const wb = $("#whyBtn"); if (wb) wb.addEventListener("click", () => { st.whyOpen = !st.whyOpen; keepScroll(renderResult); });
    const ti = $("#toIA"); if (ti) ti.addEventListener("click", () => {
      st.ia.mlegs = st.ia.mlegs || [];
      if (!st.ia.mlegs.some((x) => x.pid === p.id && x.k === sd.k)) st.ia.mlegs.push({ pid: p.id, k: sd.k, line, side: over ? "o" : "u" });
      st.ia.manual = true; st.ia.view = null; st.ia.val = false; st.ia.sec = "gen"; st.tab = "ia"; renderAll(); window.scrollTo(0, 0);
    });

    res.querySelectorAll("[data-n]").forEach((b) => b.addEventListener("click", () => setN(+b.dataset.n)));
    res.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { st.filter = b.dataset.f; renderResult(); }));
  }

  function lineupsHTML(away, home, g) {
    const s = g && D.starters[g.id];
    const col = (t) => {
      const ids = s && s[t];
      if (!ids) return `<div class="injcol"><div class="injteam">${esc(teamName(t))}</div><div class="injnone">Aún sin confirmar</div></div>`;
      return `<div class="injcol"><div class="injteam">${esc(teamName(t))} <i class="inj ok">✓</i></div><ul>${ids.map((id) => { const p = byId.get(id); const n = p ? p.n : "Jugador " + id;
        return `<li>${photo(id, n, "ph")}<span class="ij"><b>${esc(n.split(" ").length > 1 ? n.split(" ")[0][0] + ". " + n.split(" ").slice(1).join(" ") : n)}</b>${p ? `<small>${Math.round(avg(p.g.slice(-10).map((x) => x[3])))} min/partido</small>` : ""}</span></li>`; }).join("")}</ul></div>`;
    };
    const conf = s && s[away] && s[home];
    return `<section class="card injcard"><div class="injhead"><h2>Titulares</h2><span>${conf ? `Confirmados · ${agoTxt(D.liveUpdated)}` : "Se confirman ~30 min antes del partido"}</span></div>
      <div class="injgrid">${col(away)}${col(home)}</div>
      ${conf ? "" : `<div class="note">La app los revisa sola cada 15 minutos en horario de partidos. Cuando salgan, verás aquí los 5 de cada equipo y en Props y Props IA aparecerá "Titular ✅" o "Titular ❌".</div>`}</section>`;
  }

  function injuriesHTML() {
    const side = (team) => {
      const list = D.injuries.filter((i) => i.t === team && injInfo(i).lvl !== "ok")
        .sort((x, y) => (injInfo(x).lvl === "out" ? 0 : 1) - (injInfo(y).lvl === "out" ? 0 : 1));
      const rows = list.map((i) => {
        const ii = injInfo(i);
        const shortN = i.n.split(" ").length > 1 ? i.n.split(" ")[0][0] + ". " + i.n.split(" ").slice(1).join(" ") : i.n;
        return `<li>${photo(i.id, i.n, "ph")}<span class="ij"><b>${esc(shortN)}</b><span class="inj ${ii.lvl}">✚ ${ii.txt}</span>${i.part ? `<small>${esc(partEs(i.part))}</small>` : ""}</span></li>`;
      }).join("");
      return `<div class="injcol"><div class="injteam">${esc(teamName(team))}</div>${rows ? `<ul>${rows}</ul>` : `<div class="injnone">Sin lesionados reportados</div>`}</div>`;
    };
    const when = D.injUpdated ? `Reporte de ESPN · actualizado ${agoTxt(D.injUpdated)}` : "Sin reporte de lesiones todavía";
    return `<section class="card injcard"><div class="injhead"><h2>Lesiones y suspensiones</h2><span>${when}</span></div>
      <div class="injgrid">${side(st.game.away)}${side(st.game.home)}</div>
      <div class="note">"Duda" se confirma normalmente 30–60 min antes del partido. Revisa justo antes de apostar.</div></section>`;
  }

  function whyHTML(p, sd, m, o, home, line, over) {
    const items = [];
        const oName = esc(teamName(o));

    // Cuenta según el lado recomendado: MÁS = pasó la línea, MENOS = se quedó debajo
    const cnt = (list) => list.filter((g) => (over ? val(g, sd) > line : val(g, sd) < line)).length;
    const verb = over ? "Pasó la línea" : "Se quedó debajo de la línea";
    const verbS = over ? "pasó" : "quedó debajo";
    const l10 = m.G.slice(-10);
    if (l10.length) {
      const h = cnt(l10);
      items.push([h / l10.length >= 0.5 ? "y" : "n", `${verb} en <b>${h} de sus últimos ${l10.length}</b> partidos.`]);
    }
    if (m.h2h.length) {
      const h = cnt(m.h2h);
      items.push([h / m.h2h.length >= 0.5 ? "y" : "n", `Contra ${oName}: ${verbS} <b>${h} de ${m.h2h.length}</b> · promedio <b>${r1(avg(m.h2h.map((g) => val(g, sd))))}</b>.`]);
    } else {
      items.push(["i", `No ha jugado contra ${oName} en las últimas 2 temporadas.`]);
    }
    const others = m.G.filter((g) => g[1] !== o).slice(-20);
    if (others.length) {
      const h = cnt(others);
      items.push([h / others.length >= 0.5 ? "y" : "n", `Contra los demás equipos: promedio <b>${r1(avg(others.map((g) => val(g, sd))))}</b> (${verbS} ${h} de ${others.length}).`]);
    }
    const pct = Math.round((m.rawDef - 1) * 100);
    const pos = POS_NAME[p.pos] || "jugadores";
    if (Math.abs(pct) >= 4) {
      const helps = pct > 0;
      items.push([(helps === over) ? "y" : "n", `${oName} <b>permite ${Math.abs(pct)} % ${helps ? "más" : "menos"}</b> ${sd.unit} a los ${pos} que el promedio (${m.dDef >= 0 ? "+" : "−"}${r1(Math.abs(m.dDef))}).`]);
    } else {
      items.push(["i", `${oName} permite ${sd.unit} normales a los ${pos}.`]);
    }
    const t = D.teams[o];
    if (t && t.paceRank) {
      if (t.paceRank <= 8) items.push([over ? "y" : "n", `${oName} juega <b>rápido</b>: hay más posesiones.`]);
      else if (t.paceRank >= 23) items.push([over ? "n" : "y", `${oName} juega <b>lento</b>: hay menos posesiones.`]);
    }
    if (Math.abs(m.fHA - 1) >= 0.015) {
      const more = m.fHA > 1;
      items.push([(more === over) ? "y" : "n", `De ${home ? "local" : "visitante"} suele producir <b>${more ? "más" : "menos"}</b> (${m.dHA >= 0 ? "+" : "−"}${r1(Math.abs(m.dHA))}).`]);
    }
    const m5 = avg(m.G.slice(-5).map((g) => g[3])), mS = avg(m.G.map((g) => g[3]));
    if (m.G.length >= 8 && Math.abs(m5 - mS) >= 3) {
      const more = m5 > mS;
      items.push([(more === over) ? "y" : "n", `Viene jugando <b>${more ? "más" : "menos"} minutos</b>: ${Math.round(m5)} en sus últimos 5 (temporada ${Math.round(mS)}).`]);
    }
    const keyOut = (team) => teamPlayers(team).filter((x) => x.id !== p.id && !inactive(x) && isOut(x)).slice(0, 3).map((x) => esc(x.n.split(" ").slice(-1)[0]));
    const mates = keyOut(p.t), rivals = keyOut(o);
    if (mates.length) items.push(["i", `Su equipo no tendrá a <b>${mates.join(", ")}</b>: puede recibir más balones y minutos.`]);
    if (rivals.length) items.push(["i", `${oName} no tendrá a <b>${rivals.join(", ")}</b>.`]);
    const ic = { y: "✓", n: "!", i: "i" };
    return `<section class="card"><h2>¿Por qué?</h2><ul class="why">${items.map(([k, h]) => `<li><span class="ic ${k}" aria-hidden="true">${ic[k]}</span><span>${h}</span></li>`).join("")}</ul></section>`;
  }

  function rivalHTML(p, sd, m, o) {
    const t = D.teams[o] || {};
    const n = Object.keys(D.teams).length || 30;
    let label = "Sin datos de equipo", pos = 50, facts = "";
    if (t.defRank) {
      const dS = (n - t.defRank) / (n - 1), oS = (n - t.offRank) / (n - 1);
      const bal = dS - oS;
      const d = t.offRank - t.defRank; // positivo: defiende mejor de lo que ataca
      if (t.defRank <= 10 && t.offRank <= 10) label = "fuerte en todo";
      else if (t.defRank >= 21 && t.offRank >= 21) label = "débil en todo";
      else if (d >= 15 && t.defRank <= 8) label = "muy defensivo";
      else if (d >= 6) label = "defensivo";
      else if (d <= -15 && t.offRank <= 8) label = "muy ofensivo";
      else if (d <= -6) label = "ofensivo";
      else label = "equilibrado";
      pos = Math.round(clamp((bal + 1) / 2, 0.04, 0.96) * 100);
      const pace = t.paceRank <= 8 ? "rápido" : t.paceRank >= 23 ? "lento" : "normal";
      facts = `<div class="facts">
        <div class="fact"><div class="k">Defensa</div><div class="v">${t.defRank}.º de ${n}</div></div>
        <div class="fact"><div class="k">Ataque</div><div class="v">${t.offRank}.º de ${n}</div></div>
        <div class="fact"><div class="k">Ritmo</div><div class="v">${pace}</div></div></div>`;
    }
    const pct = Math.round((m.rawDef - 1) * 100);
    const posn = POS_NAME[p.pos] || "jugadores";
    const effect = Math.abs(pct) < 4
      ? `A los ${posn} les permite ${sd.unit} normales.`
      : `A los ${posn} les permite <b>${Math.abs(pct)} % ${pct > 0 ? "más" : "menos"}</b> ${sd.unit} que el promedio: ${pct > 0 ? "más fácil" : "más difícil"} para ${esc(p.n.split(" ").slice(-1)[0])}.`;
    return `<section class="card"><h2>¿Cómo es el rival?</h2>
      <div class="rival-head"><div class="shield" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#7CC4FF" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg></div>
      <div><div class="r1">${esc(teamName(o))}: ${label}</div><div class="r2">${t.defRank ? `${t.defRank}.ª mejor defensa de ${n}` : ""}</div></div></div>
      <div class="scale-l"><span>Ataca más</span><span>Defiende más</span></div>
      <div class="scale" role="img" aria-label="${esc(teamName(o))}: ${label}"><i style="left:${pos}%"></i></div>
      ${facts}
      <div style="font-size:15px;color:var(--txt2)">${effect}</div>
    </section>`;
  }

  function gamesHTML(p, sd, m, o, line) {
    if (st.filter === "others" && !m.G.some((g) => g[1] === o)) st.filter = "all";
    let list;
    if (st.filter === "h2h") list = m.h2h.slice(-st.n);
    else if (st.filter === "others") list = m.G.filter((g) => g[1] !== o).slice(-st.n);
    else list = m.G.slice(-st.n);
    const cur = new Set(m.G);
    const vals = list.map((g) => val(g, sd));
    const h = vals.filter((v) => v > line).length;
    const top = Math.max(line * 1.25, ...vals, 1);
    const linePct = (line / top) * 100;
    const rows = list.map((g, i) => ({ g, v: vals[i] })).reverse().map(({ g, v }) => {
      const ok = v > line;
      const prev = !cur.has(g);
      return `<li class="gr${ok ? " ok" : ""}">
        <div class="gd"><b>${g[2] ? "vs" : "@"} ${esc(g[1])}</b><span>${g[1] === o ? `<i class="tag">H2H</i> ` : ""}${gDate(g[0])}${prev ? "/" + String(g[0]).slice(2, 4) : ""} · ${Math.round(g[3])} min</span></div>
        <div class="gb" aria-hidden="true"><i style="width:${Math.max(2, (v / top) * 100).toFixed(1)}%"></i><em style="left:${linePct.toFixed(1)}%"></em></div>
        <div class="gv">${v}</div>
        <div class="gk" aria-label="${ok ? "pasó la línea" : "no pasó"}">${ok ? "✓" : "✗"}</div>
      </li>`;
    }).join("");
    const pct = list.length ? Math.round((h / list.length) * 100) : 0;
    const oName = teamName(o);
    const others = m.G.filter((g) => g[1] !== o);
    const hitTxt = (l) => { const x = l.slice(-st.n); return x.length ? `${x.filter((g) => val(g, sd) > line).length}/${x.length}` : "—"; };
    const sameAsAll = others.length === m.G.length;
    const filters = [
      ["all", "Todos sus partidos", `esta temporada · ${m.G.length} partidos`, hitTxt(m.G)],
      ["h2h", `Contra ${oName}`, `H2H · 2 temporadas · ${m.h2h.length} partidos`, hitTxt(m.h2h)],
      ["others", "Contra los demás equipos", `sin contar a ${oName} · ${others.length} partidos`, hitTxt(others)],
    ].filter(([k]) => !(k === "others" && sameAsAll)).map(([k, t, s, hr]) => `<button class="fo" data-f="${k}" aria-pressed="${st.filter === k}">
        <span class="pc" aria-hidden="true">${st.filter === k ? "✓" : ""}</span>
        <span class="fi"><b>${esc(t)}</b><small>${esc(s)}</small></span>
        <span class="fh"><b>${hr}</b><small>pasó</small></span></button>`).join("");
    const summary = list.length ? `<div class="gsum">
        <div class="gs"><span>Pasó la línea</span><b class="${pct >= 50 ? "good" : "bad"}">${h}/${list.length}</b><small>${pct} %</small></div>
        <div class="gs"><span>Promedio</span><b>${r1(avg(vals))}</b><small>línea ${r1(line)}</small></div>
        <div class="gs"><span>Rango</span><b>${Math.min(...vals)}–${Math.max(...vals)}</b><small>mín–máx</small></div>
      </div>` : `<div class="empty">${st.filter === "h2h" ? `No ha jugado contra ${esc(teamName(o))} en las últimas 2 temporadas.` : "Sin partidos."}</div>`;
    return `<section class="card">
      <h2>Sus últimos partidos</h2>
      <div class="gfil">
        <div class="seg" role="group" aria-label="Cuántos partidos ver">${N_OPTIONS.map((k) => `<button data-n="${k}" aria-pressed="${k === st.n}">${k}</button>`).join("")}</div>
      </div>
      <div class="flist" role="group" aria-label="Contra quién">${filters}</div>
      ${sameAsAll ? `<div class="note">No ha jugado contra ${esc(oName)} esta temporada, así que "contra los demás" sería igual a "todos".</div>` : ""}
      ${summary}
      ${list.length ? `<ul class="glist">${rows}</ul>
      <div class="note">El más reciente arriba. La raya naranja es la línea (${r1(line)} ${sd.unit}).${list.some((g) => !cur.has(g)) ? " Fechas con año = temporada pasada." : ""}</div>` : ""}
    </section>`;
  }

  // ---------- Pronóstico del partido ----------
  // Puntos por partido de los jugadores que faltarán, contando sus últimos 10 partidos de equipo (0 si no jugó).
  function teamDates(team, n = 10) {
    const ds = new Set();
    (byTeam.get(team) || []).forEach((p) => p.g.forEach((g) => ds.add(g[0])));
    return [...ds].sort((x, y) => x - y).slice(-n);
  }
  // Valor por partido (pts + 0.5 reb + 0.8 ast + robos + tapones) de los habituales que faltan, últimos 15 partidos del equipo.
  // Probado con 1,357 partidos: baja el error de la diferencia de 11.38 a 11.13 pts.
  const pValue = (g) => g[4] + 0.5 * g[5] + 0.8 * g[6] + (g[8] || 0) + (g[9] || 0);
  function missing(team) {
    const dates = new Set(teamDates(team, 15));
    const n = Math.max(1, dates.size);
    const out = [];
    let pts = 0, val = 0;
    (byTeam.get(team) || []).forEach((p) => {
      const i = injOf(p.id);
      if (!i) return;
      const lvl = injInfo(i).lvl;
      if (lvl === "ok") return;
      const rec = p.g.filter((g) => dates.has(g[0]));
      const mins = sum(rec.map((g) => g[3])) / n;
      if (mins < 12) return;                                  // casi no jugaba: ya está descontado
      const ppg = sum(rec.map((g) => g[4])) / n, vpg = sum(rec.map(pValue)) / n;
      const w = lvl === "out" ? 1 : 0.5;                      // "duda": mitad de probabilidad de faltar
      pts += ppg * w; val += vpg * w;
      out.push({ p, ppg, lvl, txt: injInfo(i).txt });
    });
    return { pts, val, list: out.sort((x, y) => y.ppg - x.ppg) };
  }

  function gamePredict(home, away) {
    const G = D.gm;
    if (!G || !G.teams[home] || !G.teams[away]) return null;
    const th = G.teams[home], ta = G.teams[away];
    const poss = G.Lp + th.p + ta.p;
    let ph = (G.L + th.o + ta.d + G.h) * poss / 100;
    let pa = (G.L + ta.o + th.d - G.h) * poss / 100;
    { const mid = (ph + pa) / 2, half = ((ph - pa) / 2) * (G.mScale || 1); ph = mid + half; pa = mid - half; }   // la diferencia se quedaba corta
    const base = { ph, pa };
    const mh = missing(home), ma = missing(away);
    // Cansancio: jugó ayer (back-to-back)
    const gm0 = (D.today || []).find((x) => x.home === home && x.away === away);
    const gday = ymdET(gm0 && gm0.utc ? gm0.utc : new Date().toISOString());
    const prevDay = (() => { const d = new Date(Date.UTC(gday / 1e4 | 0, (gday / 100 | 0) % 100 - 1, gday % 100) - 864e5); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); })();
    const b2b = (t) => ((D.tg || {})[t] || []).some((r) => r[0] === prevDay);
    const b2bH = b2b(home), b2bA = b2b(away);
    const rest = (G.b2b || 0) * ((b2bA ? 1 : 0) - (b2bH ? 1 : 0));
    const swing = G.kMiss * (ma.val - mh.val) + rest;        // positivo ayuda al local
    ph += swing / 2 + G.biasT / 2;
    pa -= swing / 2 - G.biasT / 2;
    const sdM = G.sdM, sdT = G.sdT;
    const sigma = Math.sqrt((sdM * sdM + sdT * sdT) / 4);   // error de cada equipo
    const rho = (sdT * sdT - sdM * sdM) / (sdT * sdT + sdM * sdM);
    return { home, away, poss, ph, pa, base, mh, ma, swing, b2bH, b2bA, rest, sdM, sdT, sigma, rho,
      pHome: Phi((ph - pa) / sdM), total: ph + pa, margin: ph - pa,
      parts: {
        pace: poss - G.Lp,
        offH: (th.o + ta.d) * poss / 100, offA: (ta.o + th.d) * poss / 100,
        hca: G.h * poss / 100 * 2,
      } };
  }

  const invPhi = (p) => { p = clamp(p, 0.02, 0.98); const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924], b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857], c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878], d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
    if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 0.97575) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const q = p - 0.5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); };
  const fair = (x, y) => (x > 1 && y > 1 ? (1 / x) / (1 / x + 1 / y) : null);
  // ---------- Kalshi (mercado de predicción): escaleras de probabilidad ----------
  const interp = (pts, x) => {            // pts: [[x, p]] ordenados por x; p baja al subir x
    if (!pts || pts.length < 2 || x < pts[0][0] || x > pts[pts.length - 1][0]) return null;
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, pa] = pts[i - 1], [b, pb] = pts[i]; return pa + (pb - pa) * ((x - a) / (b - a || 1)); }
    return null;
  };
  const median = (pts) => {               // x donde p cruza 0.5
    if (!pts || pts.length < 2) return null;
    for (let i = 1; i < pts.length; i++) { const [a, pa] = pts[i - 1], [b, pb] = pts[i]; if ((pa - 0.5) * (pb - 0.5) <= 0 && pa !== pb) return a + (b - a) * ((pa - 0.5) / (pa - pb)); }
    return null;
  };
  // P(local gana por más de s) con las dos escaleras (local gana por +x, visitante gana por +x)
  const kMarginPts = (lad, home, away) => (lad || []).map(([t, x, p]) => (t === home ? [x, p] : t === away ? [-x, 1 - p] : null)).filter(Boolean).sort((a, b) => a[0] - b[0]);
  function kalshiOf(gid, home, away) {
    const K = D.kalshi && D.kalshi[gid];
    if (!K) return null;
    const tot = (K.total || []).slice().sort((a, b) => a[0] - b[0]);
    const mar = kMarginPts(K.spread, home, away);
    const w = K.win || {}, ph = w[home], pa = w[away];
    const pHome = ph != null && pa != null && ph + pa > 0 ? ph / (ph + pa) : null;
    const q = [1, 2, 3, 4].map((i) => ({ t: median((K["q" + i + "t"] || []).slice().sort((a, b) => a[0] - b[0])), m: median(kMarginPts(K["q" + i + "s"], home, away)) }));
    return { tot, mar, pHome, T: median(tot), M: median(mar), q, props: K.props || {},
      pOverAt: (x) => interp(tot, x), pHomeBy: (x) => interp(mar, x) };
  }

  // Centro del casino (total y diferencia local−visitante) usando las cuotas de los dos lados, sin el margen
  function casinoCenter(L, sdM, sdT, KS) {
    const dk = casinoCenterDK(L, sdM, sdT);
    if (!KS) return dk;
    let TK = KS.T, MK = KS.M;
    if (MK == null && KS.pHome != null) MK = sdM * invPhi(KS.pHome);
    if (TK == null && MK == null) return dk;
    const mix = (a, b) => (a != null && b != null ? (a + b) / 2 : a != null ? a : b);   // DraftKings + Kalshi a partes iguales
    return { Tc: mix(dk && dk.Tc, TK), Mc: mix(dk && dk.Mc, MK), dk, kalshi: { T: TK, M: MK } };
  }
  function casinoCenterDK(L, sdM, sdT) {
    if (!L) return null;
    let Tc = null, Mc = null;
    if (L.total != null) { const p = fair(+L.over, +L.under); Tc = +L.total + (p != null ? sdT * invPhi(p) : 0); }
    const ms = [];
    if (L.spreadHome != null) { const p = fair(+L.spreadHomeOdds, +L.spreadAwayOdds); ms.push([-L.spreadHome + (p != null ? sdM * invPhi(p) : 0), 0.7]); }
    { const p = fair(+L.mlHome, +L.mlAway); if (p != null) ms.push([sdM * invPhi(p), 0.3]); }
    if (ms.length) Mc = ms.reduce((t, [v, w]) => t + v * w, 0) / ms.reduce((t, [, w]) => t + w, 0);
    return Tc != null || Mc != null ? { Tc, Mc } : null;
  }
  const W_CASINO = 0.85;   // peso del mercado (sin margen) frente a nuestras estadísticas: con líneas reales, más peso a las estadísticas empeoraba

  const pRange = (mu, sd, a, b) => Phi((b - mu) / sd) - Phi((a - mu) / sd);

  function exactScores(P, k = 3) {
    const s2 = P.sigma * P.sigma, r = P.rho, det = 1 - r * r;
    const norm = 1 / (2 * Math.PI * s2 * Math.sqrt(det));
    const tie = pRange(P.margin, P.sdM, -0.5, 0.5);
    const out = [];
    for (let a = Math.round(P.ph) - 14; a <= Math.round(P.ph) + 14; a++) {
      for (let b = Math.round(P.pa) - 14; b <= Math.round(P.pa) + 14; b++) {
        if (a === b) continue;
        const x = (a - P.ph) / P.sigma, y = (b - P.pa) / P.sigma;
        const dens = norm * Math.exp(-(x * x - 2 * r * x * y + y * y) / (2 * det));
        out.push({ a, b, p: dens / (1 - tie) });
      }
    }
    return out.sort((x, y) => y.p - x.p).slice(0, k);
  }

  // Simulación de líderes del partido (puntos, rebotes, asistencias)
  function randn() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function leaders(P) {
    const sdP = STATS[0], sdR = STATS[1], sdA = STATS[2];
    const cand = [];
    [[P.home, P.away, true, P.mh], [P.away, P.home, false, P.ma]].forEach(([team, opp, home, miss]) => {
      const act = teamPlayers(team).filter((p) => !inactive(p) && !isOut(p) && p.g.length >= 3).slice(0, 9);
      const mp = act.map((p) => model(p, sdP, opp, home, 0));
      const totProj = sum(mp.map((m) => m.proj)) || 1;
      act.forEach((p, i) => {
        const boost = miss.pts * 0.5 * (mp[i].proj / totProj);   // reparten la mitad de los puntos de los ausentes
        const mr = model(p, sdR, opp, home, 0), ma = model(p, sdA, opp, home, 0);
        const dtd = injOf(p.id) && injInfo(injOf(p.id)).lvl === "dtd";
        cand.push({ p, team, pts: mp[i].proj + boost, sdp: mp[i].sdv, reb: mr.proj, sdr: mr.sdv, ast: ma.proj, sda: ma.sdv, play: dtd ? 0.5 : 1 });
      });
    });
    const N = 4000, win = { pts: new Map(), reb: new Map(), ast: new Map() }, twin = { pts: new Map(), reb: new Map(), ast: new Map() };
    const tPred = { [P.home]: P.ph, [P.away]: P.pa };
    for (let s = 0; s < N; s++) {
      const z = randn(), z2 = randn();
      const dev = { [P.home]: P.sigma * z, [P.away]: P.sigma * (P.rho * z + Math.sqrt(1 - P.rho * P.rho) * z2) };
      let best = { pts: [-1, null], reb: [-1, null], ast: [-1, null] };
      const tb = {}; for (const k of ["pts", "reb", "ast"]) tb[k] = { [P.home]: [-1, null], [P.away]: [-1, null] };
      cand.forEach((c) => {
        if (c.play < 1 && Math.random() > c.play) return;
        const f = 1 + dev[c.team] / tPred[c.team];
        const v = { pts: c.pts * f + randn() * c.sdp * 0.85, reb: c.reb + randn() * c.sdr, ast: c.ast + randn() * c.sda };
        for (const k of ["pts", "reb", "ast"]) if (v[k] > best[k][0]) best[k] = [v[k], c];
        for (const k of ["pts", "reb", "ast"]) if (v[k] > tb[k][c.team][0]) tb[k][c.team] = [v[k], c];
      });
      for (const k of ["pts", "reb", "ast"]) Object.values(tb[k]).forEach(([, c]) => { if (c) twin[k].set(c, (twin[k].get(c) || 0) + 1); });
      for (const k of ["pts", "reb", "ast"]) if (best[k][1]) win[k].set(best[k][1], (win[k].get(best[k][1]) || 0) + 1);
    }
    const top = (k, n) => [...win[k].entries()].sort((x, y) => y[1] - x[1]).slice(0, n).map(([c, w]) => ({ c, pr: w / N }));
    // Top 4 de cada equipo: % de ser el que más anota de su equipo (y % de ser el máximo del partido)
    const byTeam = (t, k) => cand.filter((c) => c.team === t).map((c) => ({ c, pr: (twin[k].get(c) || 0) / N, prG: (win[k].get(c) || 0) / N }))
      .sort((x, y) => y.pr - x.pr).slice(0, 4);
    const tm = (k) => ({ [P.home]: byTeam(P.home, k), [P.away]: byTeam(P.away, k) });
    return { pts: top("pts", 5), reb: top("reb", 1)[0], ast: top("ast", 1)[0], team: tm("pts"), lead: { pts: tm("pts"), reb: tm("reb"), ast: tm("ast") } };
  }

  // ---------- Análisis IA · días pasados (calendario) ----------
  const pastArc = {};      // copias de cada día (data/dias/AAAAMMDD.json)
  async function loadDay(k) {
    if (pastArc[k] !== undefined) return pastArc[k];
    try { const r = await fetch(`data/dias/${k}.json?h=${Math.floor(Date.now() / 300000)}`, { cache: "no-store" }); pastArc[k] = r.ok ? (await r.json()).games || {} : null; }
    catch (e) { pastArc[k] = null; }
    return pastArc[k];
  }
  // Cuotas de un partido pasado: la Predicción IA guardada contra las líneas finales de DraftKings y Kalshi
  function pastCuotasHTML(h, a) {
    const L = (a && a.lines) || h.lines || {}, p = h.pred, r = h.res;
    if (!p || (L.total == null && L.spreadHome == null && !L.mlHome)) return "";
    const T = p.ph + p.pa, M = p.ph - p.pa, RT = r.hs + r.as, RM = r.hs - r.as;
    const K = a && a.k, nm = (t) => teamName(t);
    const kTot = (x) => { const l = (K && K.total) || []; const e = l.find((y) => y[0] === x); return e ? e[1] : null; };
    const kMar = (x) => { const l = ((K && K.spread) || []).filter((y) => y[0] === h.home || y[0] === h.away).map(([tm, s, q]) => (tm === h.home ? [s, q] : [-s, 1 - q])); const e = l.find((y) => y[0] === x); return e ? e[1] : null; };
    const rows = [];
    if (L.total != null) {
      const t0 = +L.total, po = 1 - Phi((t0 - T) / p.sdT), ov = po >= 0.5, f = fair(+L.over, +L.under), kz = kTot(t0);
      rows.push({ kind: `Total ${r1(t0)}`, pick: `${ov ? "Más" : "Menos"} de ${r1(t0)}`, team: null, p: ov ? po : 1 - po, cs: f != null ? (ov ? f : 1 - f) : null, kz: kz != null ? (ov ? kz : 1 - kz) : null, o: ov ? L.over : L.under,
        r: RT === t0 ? "push" : (RT > t0) === ov ? "ok" : "ko", mv: a && a.lo && a.lo.total != null && +a.lo.total !== t0 ? `Línea ${r1(+a.lo.total)} → ${r1(t0)}` : "" });
    }
    if (L.spreadHome != null) {
      const S = +L.spreadHome, pc = 1 - Phi((-S - M) / p.sdM), hs = pc >= 0.5, ln = hs ? S : -S, f = fair(+L.spreadHomeOdds, +L.spreadAwayOdds), kz = kMar(-S);
      rows.push({ kind: "Hándicap", pick: `${esc(nm(hs ? h.home : h.away))} ${ln > 0 ? "+" : ln < 0 ? "−" : ""}${r1(Math.abs(ln))}`, team: hs ? h.home : h.away, p: hs ? pc : 1 - pc,
        cs: f != null ? (hs ? f : 1 - f) : null, kz: kz != null ? (hs ? kz : 1 - kz) : null, o: hs ? L.spreadHomeOdds : L.spreadAwayOdds,
        r: RM === -S ? "push" : (RM > -S) === hs ? "ok" : "ko", mv: a && a.lo && a.lo.spreadHome != null && +a.lo.spreadHome !== S ? `Línea ${hs ? "" : "rival "}${r1(+a.lo.spreadHome)} → ${r1(S)} (local)` : "" });
    }
    if (L.mlHome || L.mlAway) {
      const fh = p.pHome >= 0.5, f = fair(+L.mlHome, +L.mlAway), w = (K && K.win) || {};
      const kz = w[h.home] != null ? (fh ? w[h.home] : w[h.away]) : null;
      rows.push({ kind: "Ganador", pick: esc(nm(fh ? h.home : h.away)), team: fh ? h.home : h.away, p: fh ? p.pHome : 1 - p.pHome, cs: f != null ? (fh ? f : 1 - f) : null, kz, o: fh ? L.mlHome : L.mlAway, r: (RM > 0) === fh ? "ok" : "ko", mv: "" });
    }
    const g2 = rows.filter((x) => x.r !== "push"), ok = g2.filter((x) => x.r === "ok").length;
    const pct = (x, cls = "") => `<span class="${cls}">${x == null ? "—" : Math.round(x * 100) + "%"}</span>`;
    return `<section class="card ccard2">
      <div class="ch"><h2>Cuotas</h2><small>DraftKings${K ? " + Kalshi" : ""} · líneas finales</small></div>
      ${g2.length ? `<div class="hsum ${ok / g2.length >= 0.5 ? "ok" : "ko"}"><b>${ok}/${g2.length}</b><span>La Predicción IA <b>acertó ${ok} de ${g2.length}</b>. Final: ${esc(h.away)} ${r.as} – ${r.hs} ${esc(h.home)}</span></div>` : ""}
      <div class="cuh"><span>Stats</span><span>DK</span><span class="kz">Kalshi</span><span>Cuota</span></div>
      ${rows.map((c) => { const pc = Math.round(c.p * 100); return `<div class="cuit r-${c.r}"><div class="cubody">
        <div class="cutop"><div><small>${c.kind}</small><b>${c.team ? photoTeam(c.team) : ""}${c.pick}</b></div><div class="cup ${pc >= 55 ? "hi" : pc >= 52 ? "md" : "lo"}"><b>${pc}%</b><small>Predicción IA</small><em class="hres ${c.r}">${c.r === "ok" ? "✓ Se dio" : c.r === "ko" ? "✕ No se dio" : "= Se devuelve"}</em></div></div>
        <div class="custrip">${pct(null)}${pct(c.cs)}${pct(c.kz, "kz")}<span class="o">${c.o ? fmtDec(+c.o) : "—"}</span></div>
        ${c.mv ? `<div class="pills"><span class="pill">${c.mv}</span></div>` : ""}
      </div></div>`; }).join("")}
    </section>`;
  }
  function renderPast() {
    const box = $("#gview");
    const all = Object.entries(D.hist || {}).filter(([, h]) => h && h.res && h.date);
    const byDay = new Map();
    all.forEach(([gid, h]) => { if (!byDay.has(h.date)) byDay.set(h.date, []); byDay.get(h.date).push([gid, h]); });
    const days = [...byDay.keys()].sort();
    if (!days.length) { box.innerHTML = `<section class="card"><h2>Calendario</h2><p class="note">Aún no hay partidos terminados guardados.</p></section>`; return; }
    const sel = st.pDay && byDay.has(st.pDay) ? st.pDay : days[days.length - 1];
    const score = (h) => { const cs = histChecks(h) || []; return [cs.filter((c) => c.ok).length, cs.length]; };
    const fmtDay = (k) => { const d = new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100); let x = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" }).replace(".", "").replace(",", "").replace(/ de /g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };
    // Detalle de un partido
    if (st.pGid && D.hist[st.pGid] && D.hist[st.pGid].res) {
      const h = D.hist[st.pGid], arc = pastArc[h.date];
      if (arc === undefined) { loadDay(h.date).then(() => { if (st.tab === "game" && st.gMode === "cal") renderPast(); }); }
      const a = arc && arc[st.pGid];
      const H2 = teamName(h.home), A2 = teamName(h.away);
      const half = a && a.half ? halfCardHTML({ g: { id: st.pGid, home: h.home, away: h.away, done: true }, P: { home: h.home, away: h.away, poss: 98 }, QP: { T: h.pred.ph + h.pred.pa, M: h.pred.ph - h.pred.pa }, QM: null, GL: a.lines || h.lines, H: H2, A: A2, hf: a.half, K0: a.k, past: true }) : "";
      box.innerHTML = `<button class="pback" id="pBack">‹ Volver a ${esc(fmtDay(h.date))}</button>
        ${finalCardHTML(h)}
        ${pastCuotasHTML(h, a)}
        ${half}
        ${arc === undefined ? `<p class="note">Cargando el análisis guardado…</p>` : !a ? `<p class="note">De este día solo quedó guardado el resultado del pronóstico. Las cuotas y el medio tiempo se guardan desde el 21 de diciembre.</p>` : ""}`;
      $("#pBack").addEventListener("click", () => { st.pGid = null; keepScroll(renderPast); window.scrollTo({ top: 0 }); });
      return;
    }
    // Calendario
    const ym = st.pcM || Math.floor(sel / 100), y = Math.floor(ym / 100), mo = ym % 100;
    const first = new Date(y, mo - 1, 1), nd = new Date(y, mo, 0).getDate(), lead = (first.getDay() + 6) % 7;
    let mName = first.toLocaleDateString("es-MX", { month: "long", year: "numeric" }).replace(" de ", " "); mName = mName.charAt(0).toUpperCase() + mName.slice(1);
    const cells = []; for (let i = 0; i < lead; i++) cells.push(`<span></span>`);
    for (let d = 1; d <= nd; d++) {
      const k = ym * 100 + d, gs = byDay.get(k);
      if (!gs) { cells.push(`<span>${d}<i></i></span>`); continue; }
      const [ok, n] = gs.reduce((t, [, h]) => { const [a2, b2] = score(h); return [t[0] + a2, t[1] + b2]; }, [0, 0]);
      cells.push(`<button class="${k === sel ? "on" : ""}" data-pday="${k}" aria-pressed="${k === sel}" aria-label="${fmtDay(k)}: la IA acertó ${ok} de ${n}">${d}<i class="${n && ok / n >= 0.5 ? "win" : "loss"}"></i></button>`);
    }
    const list = (byDay.get(sel) || []).slice().sort((x, z) => Date.parse(x[1].utc) - Date.parse(z[1].utc));
    const tot = list.reduce((t, [, h]) => { const [a2, b2] = score(h); return [t[0] + a2, t[1] + b2]; }, [0, 0]);
    box.innerHTML = `<section class="card">
        <div class="cal">
          <div class="calh"><button id="pPrev" aria-label="Mes anterior">‹</button><b>${esc(mName)}</b><button id="pNext" aria-label="Mes siguiente">›</button></div>
          <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div>
          <div class="call"><span><i class="win"></i>acertó la mitad o más</span><span><i class="loss"></i>menos de la mitad</span></div>
        </div>
      </section>
      <div class="pdh"><b>${esc(fmtDay(sel))}</b><span>${list.length} partidos · IA <b class="${tot[1] && tot[0] / tot[1] >= 0.5 ? "up" : "dn"}">${tot[0]}/${tot[1]}</b>${tot[1] ? ` (${Math.round((tot[0] / tot[1]) * 100)}%)` : ""}</span></div>
      <div class="plist2">${list.map(([gid, h]) => { const [ok, n] = score(h), r = h.res; return `<button class="pgm" data-pgid="${gid}">
          <div class="pgt"><div>${photoTeam(h.away)}<b>${esc(teamName(h.away))}</b><em class="${r.as > r.hs ? "w" : ""}">${r.as}</em></div><div>${photoTeam(h.home)}<b>${esc(teamName(h.home))}</b><em class="${r.hs > r.as ? "w" : ""}">${r.hs}</em></div></div>
          <div class="pgs"><b class="${n && ok / n >= 0.5 ? "up" : "dn"}">${ok}/${n}</b><small>aciertos IA</small></div><i aria-hidden="true">›</i></button>`; }).join("")}</div>`;
    box.querySelectorAll("[data-pday]").forEach((b) => b.addEventListener("click", () => { st.pDay = +b.dataset.pday; keepScroll(renderPast); }));
    box.querySelectorAll("[data-pgid]").forEach((b) => b.addEventListener("click", () => { st.pGid = b.dataset.pgid; renderPast(); window.scrollTo({ top: 0 }); }));
    const cm = (dx) => { let yy = y, mm = mo + dx; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.pcM = yy * 100 + mm; keepScroll(renderPast); };
    $("#pPrev").addEventListener("click", () => cm(-1)); $("#pNext").addEventListener("click", () => cm(1));
  }

  // Tarjeta de medio tiempo (hoy y días pasados del calendario)
  function halfCardHTML(c) {
    const { g, P, QP, QM, GL, H, A } = c;
    const hf = c.hf;
    if (!hf || !hf.teams || !hf.teams[P.home] || !hf.teams[P.away]) return "";
    const tH = hf.teams[P.home], tA = hf.teams[P.away];
    const hs = tH.pts, as = tA.pts, h1 = hs + as, m1 = hs - as;
    const tot = QM ? QM.tot : [0.25, 0.25, 0.25, 0.25], mar = QM ? QM.mar : [0.25, 0.25, 0.25, 0.25];
    // 1) Modelo medido con 1,404 partidos reales (validación cruzada):
    //    total 2º tiempo = línea de antes + ritmo (lo anotado en el 1er tiempo NO se arrastra)
    //    diferencia 2º tiempo = ventaja esperada − 13% de la ventaja al descanso − suerte en triples (el que va abajo recupera)
    const PRE0 = hf.pre || GL || {};
    const preTot = PRE0.total != null ? +PRE0.total : QP.T, preMar = PRE0.spreadHome != null ? -PRE0.spreadHome : QP.M;
    const exp1 = preTot * 0.5;
    const pz = (t) => (t.fga ? t.fga - (t.oreb || 0) + (t.tov || 0) + 0.44 * (t.fta || 0) : null);
    const poss1 = pz(tH) != null && pz(tA) != null ? (pz(tH) + pz(tA)) / 2 : null;
    const rPace = poss1 ? poss1 / (P.poss / 2) : null;
    const T2s = poss1 ? -8.25 + 0.474 * preTot + 0.279 * poss1 : -4.77 + 0.518 * preTot;
    const L3 = 0.358, lk3 = (t) => (t.tpa != null ? 3 * ((t.tpm || 0) - t.tpa * L3) : null);
    const l3d = lk3(tH) != null && lk3(tA) != null ? lk3(tH) - lk3(tA) : null;
    const M2s = l3d != null ? 0.22 + 0.492 * preMar - 0.133 * m1 - 0.081 * l3d : 0.215 + 0.504 * preMar - 0.175 * m1;
    const sdT2 = 13.75, sdM2 = 10.6;
    // 2) Líneas en vivo de Kalshi (total y diferencia local − visitante)
    const kal = hf.kal || null;
    const mainTot = (K) => { const t = (K && K.total) || []; return t.length ? t.reduce((a, b) => (Math.abs(b[1] - 0.5) < Math.abs(a[1] - 0.5) ? b : a)) : null; };
    const marList = (K) => ((K && K.spread) || []).filter((x) => x[0] === P.home || x[0] === P.away).map(([tm, x, p, v]) => (tm === P.home ? [x, p, v] : [-x, 1 - p, v]));
    const mainMar = (K) => { const l = marList(K); return l.length ? l.reduce((a, b) => (Math.abs(b[1] - 0.5) < Math.abs(a[1] - 0.5) ? b : a)) : null; };
    const kT = mainTot(kal), kM = mainMar(kal);
    // 3) Mezcla: mitad nuestro cálculo, mitad lo que dice el mercado en vivo
    const W_LIVE = 0.7;   // en vivo el mercado ya sabe lo que pasa en la cancha: pesa más
    const Tf = kT ? (1 - W_LIVE) * (h1 + T2s) + W_LIVE * kT[0] : h1 + T2s;
    const Mf = kM ? (1 - W_LIVE) * (m1 + M2s) + W_LIVE * kM[0] : m1 + M2s;
    const T2 = Tf - h1, M2 = Mf - m1;
    const s3 = 0.514, m3 = 0.514;   // reparto real Q3 / Q4
    const q = (T, M, sh, mh) => [Math.round((T * sh + M * mh) / 2), Math.round((T * sh - M * mh) / 2)];  // [local, visita]
    const Q3 = q(T2, M2, s3, m3), Q4 = q(T2, M2, 1 - s3, 1 - m3);
    const FH = Math.round(hs + (T2 + M2) / 2), FA = Math.round(as + (T2 - M2) / 2);
    const frozen = c.past || !!(D.resUpdated && Date.parse(D.resUpdated) - Date.parse(hf.t) > 5 * 60000);
    // Antes del partido: Kalshi congelado al inicio (misma casa); si no, DraftKings
    const PRE = hf.pre || GL || {};
    const K0 = c.K0, pT0 = mainTot(K0), pM0 = mainMar(K0);
    const preT = pT0 ? pT0[0] : PRE.total != null ? +PRE.total : null;
    const preM = pM0 ? pM0[0] : PRE.spreadHome != null ? -PRE.spreadHome : null;
    // Líneas para las predicciones: las de tu casa si las escribes; si no, Kalshi en vivo; si no, las de antes
    st.hl = st.hl || {}; const my = st.hl[g.id] || {};
    const has = (x) => x !== undefined && x !== "" && isFinite(+x);
    const tLine = has(my.t) ? +my.t : kT ? kT[0] : preT;
    const mLine = has(my.s) ? -(+my.s) : kM ? kM[0] : preM;         // diferencia local − visitante
    const src = (mine) => (mine ? "TU CASA" : kal ? "EN VIVO" : "ANTES DEL PARTIDO");
    const pOverT = (x) => 1 - Phi((x - Tf) / sdT2), pHomeBy = (x) => 1 - Phi((x - Mf) / sdM2);
    const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + r1(Math.abs(v));
    const rows = [];
    if (tLine != null) {
      const po = pOverT(tLine), ov = po >= 0.5, p = ov ? po : 1 - po;
      rows.push({ k: `TOTAL ${src(has(my.t))} · ${r1(tLine)}`, crest: "", v: `${ov ? "Más" : "Menos"} de ${r1(tLine)}`, sub: `Esperamos ${Math.round(Tf)}`, p, chk: (T) => (T === tLine ? "push" : (T > tLine) === ov ? "ok" : "ko") });
    }
    if (mLine != null) {
      const ph = pHomeBy(mLine), homeSide = ph >= 0.5, p = homeSide ? ph : 1 - ph;
      const tm = homeSide ? P.home : P.away, hc = homeSide ? -mLine : mLine;  // hándicap del equipo elegido
      const nm = homeSide ? H : A, need = Math.floor(Math.abs(hc)) + 1;
      const expl = hc < 0 ? `Gana por ${need} o más` : hc > 0 ? (need > 1 ? `Gana, o pierde por ${need - 1} o menos` : "Gana") : "Gana";
      rows.push({ k: `HÁNDICAP ${src(has(my.s))} · ${sgn(hc)}`, crest: photoTeam(tm), v: `${esc(nm)} ${sgn(hc)}`, sub: expl, p, chk: (T, M) => (M === mLine ? "push" : (M > mLine) === homeSide ? "ok" : "ko") });
    }
    const pH = Phi(Mf / sdM2), favH = pH >= 0.5;
    rows.push({ k: "GANADOR", crest: photoTeam(favH ? P.home : P.away), v: `${esc(favH ? H : A)} gana`, sub: "", p: favH ? pH : 1 - pH, chk: (T, M) => ((M > 0) === favH ? "ok" : "ko") });
    // Valor con cuota de 1.7 o más en todas las líneas de Kalshi en vivo (también las alternas)
    let best = null;
    // Valor creíble: diferencia de 3 a 12 puntos (más grande casi siempre es que el mercado sabe algo) y línea con volumen en Kalshi
    const tryV = (o) => { if (o.vol != null && o.vol < 2000) return; if (o.odds >= 1.7 && o.odds <= 3 && o.p - o.kp >= 0.03 && o.p - o.kp <= 0.12) { o.ev = o.p - o.kp; if (!best || o.ev > best.ev) best = o; } };
    if (kal) {
      (kal.total || []).forEach(([x, kp, vol]) => {
        const po = pOverT(x);
        tryV({ k: "TOTAL", v: `Más de ${r1(x)}`, crest: "", p: po, kp, vol, odds: 1 / kp, chk: (T) => (T === x ? "push" : T > x ? "ok" : "ko") });
        tryV({ k: "TOTAL", v: `Menos de ${r1(x)}`, crest: "", p: 1 - po, kp: 1 - kp, vol, odds: 1 / (1 - kp), chk: (T) => (T === x ? "push" : T < x ? "ok" : "ko") });
      });
      marList(kal).forEach(([x, kp, vol]) => {
        const ph = pHomeBy(x);
        tryV({ k: "HÁNDICAP", v: `${esc(H)} ${sgn(-x)}`, crest: photoTeam(P.home), p: ph, kp, vol, odds: 1 / kp, chk: (T, M) => (M === x ? "push" : M > x ? "ok" : "ko") });
        tryV({ k: "HÁNDICAP", v: `${esc(A)} ${sgn(x)}`, crest: photoTeam(P.away), p: 1 - ph, kp: 1 - kp, vol, odds: 1 / (1 - kp), chk: (T, M) => (M === x ? "push" : M < x ? "ok" : "ko") });
      });
      const w = kal.win || {};
      if (w[P.home]) tryV({ k: "GANADOR", v: `${esc(H)} gana`, crest: photoTeam(P.home), p: pH, kp: w[P.home], odds: 1 / w[P.home], chk: (T, M) => (M > 0 ? "ok" : "ko") });
      if (w[P.away]) tryV({ k: "GANADOR", v: `${esc(A)} gana`, crest: photoTeam(P.away), p: 1 - pH, kp: w[P.away], odds: 1 / w[P.away], chk: (T, M) => (M < 0 ? "ok" : "ko") });
    }
    // Al terminar el partido: se califica lo que dio el medio tiempo
    const RS = D.hist && D.hist[g.id] && D.hist[g.id].res;
    const fin = RS && RS.hs != null ? { T: RS.hs + RS.as, M: RS.hs - RS.as, qa: (RS.q && RS.q[0]) || [], qh: (RS.q && RS.q[1]) || [] } : null;
    const gOver = c.past || !!(g.done || (liveBox[g.id] && liveBox[g.id].done));
    const mark = (o) => { if (!fin || !o.chk) return ""; const r = o.chk(fin.T, fin.M); return `<em class="hres ${r}">${r === "ok" ? "✓ Se dio" : r === "ko" ? "✕ No se dio" : "= Se devuelve"}</em>`; };
    const graded = fin ? [...rows, ...(best ? [best] : [])].map((o) => o.chk(fin.T, fin.M)).filter((r) => r !== "push") : [];
    const nOk = graded.filter((r) => r === "ok").length;
    const valHTML = !kal ? "" : best ? `<div class="hval${fin ? " r-" + best.chk(fin.T, fin.M) : ""}">
        <div class="hvh"><span>★ VALOR · CUOTA 1.7 O MÁS</span><span>+${Math.round((best.p - best.kp) * 100)} pts</span></div>${fin ? `<div class="hvr">${mark(best)}</div>` : ""}
        <div class="hvb"><div><small>${best.k} · KALSHI</small><b>${best.crest}${best.v}</b><small>Paga <b>${fmtDec(best.odds)}</b> · Kalshi da ${Math.round(best.kp * 100)}% · nosotros ${Math.round(best.p * 100)}%</small></div><span>${Math.round(best.p * 100)}%</span></div>
      </div>` : `<div class="hval none"><div class="hvh"><span>VALOR · CUOTA 1.7 O MÁS</span></div><div class="hvb"><small>Sin valor por ahora: ninguna línea de Kalshi con volumen paga 1.7 o más con una ventaja creíble.</small></div></div>`;
    // Barras de movimiento: desde antes del partido hasta ahora
    const bar = (lbl, a, b, fmt, why, inv) => {
      if (a == null || b == null) return "";
      const d = inv ? a - b : b - a, up = d > 0, w = Math.min(48, (Math.abs(d) / 12) * 48);
      const tag = d === 0 ? `<span class="mvtag flat">= Igual</span>` : `<span class="mvtag ${up ? "up" : "dn"}">${up ? "▲ " + (inv ? "Más favorito" : "Subió") : "▼ " + (inv ? "Menos favorito" : "Bajó")} ${r1(Math.abs(d))}</span>`;
      return `<div class="mvbox"><div class="mvhd"><span>${lbl}</span>${tag}</div>
        <div class="mvnum"><span>${fmt(a)}</span><i>→</i><b class="${d === 0 ? "" : up ? "up" : "dn"}">${fmt(b)}</b><small>${d === 0 ? "sin cambio" : why(up)}</small></div>
        <div class="mvtr"><i class="${up ? "up" : "dn"}" style="${up ? "left" : "right"}:50%;width:${w.toFixed(1)}%"></i><em></em></div>
        <div class="mvlg"><span>▼ bajó</span><span>antes del partido</span><span>subió ▲</span></div></div>`;
    };
    const favLive = kM ? (kM[0] >= 0 ? P.home : P.away) : null;
    const hcOf = (m, tm) => (m == null ? null : tm === P.home ? -m : m);
    const bars = kal ? bar("Total", preT, kT && kT[0], r1, (up) => (up ? "la casa espera más puntos" : "la casa espera menos puntos"))
      + (favLive ? bar(`${photoTeam(favLive)} Hándicap ${esc(favLive === P.home ? H : A)}`, hcOf(preM, favLive), hcOf(kM[0], favLive), sgn, (up) => (up ? "ahora es más favorito" : "ahora es menos favorito"), true) : "") : "";
    const t0 = new Date(hf.t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
    const tk = kal && kal.t ? new Date(kal.t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : null;
    const C = (v, cls) => `<span class="${cls}">${v == null ? "–" : v}</span>`;
    const winH = FH > FA;
    const CR = (real, pred, w) => `<span class="r f${w ? " w" : ""}">${real}<small>IA ${pred}</small></span>`;
    const row = (tm, t, q3, q4, f, w, rq, rf) => `<b>${photoTeam(tm)}</b>${C(t.q && t.q[0], "r")}${C(t.q && t.q[1], "r")}` + (fin && rq.length >= 4 ? `${CR(rq[2], q3)}${CR(rq[3], q4)}${CR(rf, f, w)}` : `${C(q3, "p")}${C(q4, "p")}${C(f, w ? "p w" : "p")}`);
    return `<section class="card htcard2">
      <div class="ch"><h2>Medio tiempo</h2><span class="htag ${fin ? "fn" : frozen ? "fz" : ""}">${fin ? "TERMINÓ" : frozen ? "CONGELADO" : "● DESCANSO"}</span></div>
      ${fin && graded.length ? `<div class="hsum ${nOk / graded.length >= 0.5 ? "ok" : "ko"}"><b>${nOk}/${graded.length}</b><span>El análisis del medio tiempo <b>acertó ${nOk} de ${graded.length}</b>. Final: ${esc(P.away)} ${RS.as} – ${RS.hs} ${esc(P.home)}</span></div>` : frozen && !fin ? `<div class="hsum wait"><span>Análisis guardado al descanso. ${gOver ? "Esperando el resultado final…" : "Se marca ✓ o ✕ al terminar el partido."}</span></div>` : ""}
      <div class="hsc">${photoTeam(P.away)}<b class="${as < hs ? "lo" : ""}">${as}</b><i>–</i><b class="${hs < as ? "lo" : ""}">${hs}</b>${photoTeam(P.home)}</div>
      <div class="hq"><span></span><small>Q1</small><small>Q2</small><small class="pp">Q3</small><small class="pp">Q4</small><small class="pp">Final</small>
        ${row(P.away, tA, Q3[1], Q4[1], FA, fin ? RS.as > RS.hs : !winH, fin ? fin.qa : [], fin && RS.as)}${row(P.home, tH, Q3[0], Q4[0], FH, fin ? RS.hs > RS.as : winH, fin ? fin.qh : [], fin && RS.hs)}</div>
      <div class="hlg">${fin ? `<span>Resultado real · abajo lo que dijo la IA</span>` : `<span><i class="r"></i>Ya pasó</span><span><i class="p"></i>Predicción IA</span>`}</div>
      <div class="pills">${chip("1er tiempo", `${h1} · esperábamos ${Math.round(exp1)}`)}${chip("Total final ≈", Math.round(Tf))}</div>
      <div class="hlive">
        <div class="hlh"><b>${kal ? "Líneas en vivo · Kalshi" : "Kalshi sin línea en vivo"}</b><small>${tk ? `al descanso · ${esc(tk)}` : "se usan las de antes del partido"}</small></div>
        ${bars}
        ${c.past ? "" : `<details class="hmine"${has(my.t) || has(my.s) ? " open" : ""}><summary>Usar las líneas de mi casa</summary>
          <div class="hin"><input inputmode="decimal" data-hl="t" aria-label="Total en vivo de tu casa" placeholder="Total ej. ${tLine != null ? r1(tLine) : Math.round(Tf) - 0.5}" value="${esc(my.t ?? "")}"><input inputmode="decimal" data-hl="s" aria-label="Hándicap en vivo de ${esc(H)}" placeholder="${esc(P.home)} ej. ${mLine != null ? sgn(-mLine) : "−5.5"}" value="${esc(my.s ?? "")}"></div>
          <small>Hándicap del local (${esc(H)}).</small></details>`}
      </div>
      ${valHTML}
      ${rows.map((c) => `<div class="hrow"><div><small>${c.k}</small><b>${c.crest}${c.v}</b><small>${c.sub ? c.sub + " · " : ""}valor desde cuota <b class="vok">${fmtDec(1 / c.p)}</b></small></div><span class="${c.p >= 0.6 ? "hi" : c.p >= 0.52 ? "md" : "lo"}">${Math.round(c.p * 100)}%${mark(c)}</span></div>`).join("")}
      ${info(`Q3, Q4 y Final salen de tres cosas: las estadísticas de antes del partido, el ritmo y los puntos del 1er tiempo${rPace ? ` (${r1(poss1)} posesiones; esperábamos ${r1(P.poss / 2)})` : ""} y la línea en vivo de Kalshi (70% Kalshi, 30% nuestro cálculo). Nuestro cálculo está medido con 1,404 partidos: lo anotado en el 1er tiempo casi no se arrastra, y el que va perdiendo suele recuperar parte de la desventaja. "Valor desde cuota" es lo mínimo que debe pagar para que convenga según nuestra probabilidad. Se congela al empezar el 3er cuarto.`, "¿Cómo se calcula?")}
    </section>`;
  }

  function renderGame() {
    const box = $("#gview");
    const P = gamePredict(st.game.home, st.game.away);
    if (!P) {
      box.innerHTML = `<div class="card">${D.demo ? "Con datos de prueba no hay pronóstico del partido. Se activa con los datos reales." : "Todavía no hay datos suficientes de estos equipos para pronosticar el partido."}</div>`;
      return;
    }
    const H = teamName(P.home), A = teamName(P.away);
    const fav = P.pHome >= 0.5 ? P.home : P.away;
    const g = (D.today || []).find((x) => x.home === P.home && x.away === P.away);
    let when = g && g.utc ? new Date(g.utc).toLocaleString("es-MX", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
    when = when.charAt(0).toUpperCase() + when.slice(1);
    const pctH = Math.round(P.pHome * 100);

    const GL = g && g.lines;
    if (!st.tLine) st.tLine = GL && GL.total ? Number(GL.total).toFixed(1) : (Math.round(P.total) + 0.5).toFixed(1);
    // Tarjeta "Según el casino": mismo diseño que el pronóstico, con las líneas principales de la casa
    const linesHTML = (() => {
      if (!GL || (GL.total == null && GL.spreadHome == null && !GL.mlHome)) return "";
      const book = esc(GL.book || D.oddsBook || "la casa");
      const T0 = GL.total != null ? Number(GL.total) : null, S = GL.spreadHome != null ? Number(GL.spreadHome) : null;
      let bh = null;
      if (GL.mlHome && GL.mlAway) bh = (1 / GL.mlHome) / (1 / GL.mlHome + 1 / GL.mlAway);
      else if (S != null) bh = S < 0 ? 0.5 + Math.min(0.45, -S * 0.03) : 0.5 - Math.min(0.45, S * 0.03);
      const favB = bh == null ? (S != null && S > 0 ? P.away : P.home) : bh >= 0.5 ? P.home : P.away;
      const sh = T0 != null && S != null ? (T0 - S) / 2 : null, sa = T0 != null && S != null ? (T0 + S) / 2 : null;
      const pctB = bh == null ? null : Math.round(bh * 100);
      const pOv = T0 != null ? 1 - Phi((T0 - P.total) / P.sdT) : null;
      const favLine = S == null ? null : S <= 0 ? { t: P.home, v: S } : { t: P.away, v: -S };
      const pCover = favLine == null ? null : favLine.t === P.home ? 1 - Phi((-S - P.margin) / P.sdM) : Phi((-S - P.margin) / P.sdM);
      const gap = bh == null ? 0 : Math.abs(P.pHome - bh);
      const odd = (o) => (o ? `<em class="gml">momio ${fmtDec(o)}</em>` : "");
      return `<section class="card gsc gbook">
      <div class="gwhen"><b>Según ${book}</b> · líneas principales del casino · ${agoTxt(D.updated)}</div>
      <div class="gteams">
        <div class="gt">${photoTeam(P.away)}<b>${esc(A)}</b><small>visitante</small><span class="${favB === P.away ? "fav bk" : ""}">${sa != null ? Math.round(sa) : "–"}</span>${odd(GL.mlAway)}</div>
        <div class="gmid">marcador<br>del casino</div>
        <div class="gt">${photoTeam(P.home)}<b>${esc(H)}</b><small>local</small><span class="${favB === P.home ? "fav bk" : ""}">${sh != null ? Math.round(sh) : "–"}</span>${odd(GL.mlHome)}</div>
      </div>
      ${pctB != null ? `<div class="wp"><div class="wpl"><span>Gana ${esc(A)} <b>${100 - pctB} %</b></span><span>Gana ${esc(H)} <b>${pctB} %</b></span></div>
        <div class="wpb bk"><i style="width:${100 - pctB}%" class="${favB === P.away ? "on" : ""}"></i><i style="width:${pctB}%" class="${favB === P.home ? "on" : ""}"></i></div></div>` : ""}
      <div class="gtiles">
        ${T0 != null ? `<div class="tile"><span class="k">Total del casino</span><span class="v">${r1(T0)}</span><span class="s">Con estadísticas: Más <b>${Math.round(pOv * 100)}%</b> · Menos <b>${100 - Math.round(pOv * 100)}%</b></span></div>` : ""}
        ${favLine ? `<div class="tile"><span class="k">Hándicap del casino</span><span class="v">${esc(favLine.t)} ${favLine.v === 0 ? "0" : "−" + r1(Math.abs(favLine.v))}</span><span class="s">Con estadísticas, ${esc(teamName(favLine.t))} lo cubre <b>${Math.round(pCover * 100)}%</b></span></div>` : ""}
      </div>
      ${gap >= 0.15 ? `<div class="alert dtd"><b>Diferencia grande con las estadísticas.</b> Puede deberse a descansos o bajas de último momento que todavía no salen en el reporte de lesiones. Revisa las alineaciones antes de apostar.</div>` : ""}
    </section>`;
    })();
    const tl = parseFloat(String(st.tLine).replace(",", "."));
    const pOver = isFinite(tl) ? 1 - Phi((tl - P.total) / P.sdT) : null;

    // Rangos de total alrededor del pronóstico (el rango del medio contiene el total esperado)
    const c = Math.round(P.total);
    const tbins = [[-1e9, c - 15, `menos de ${c - 15}`], [c - 15, c - 5, `${c - 15}–${c - 6}`], [c - 5, c + 5, `${c - 5}–${c + 4}`], [c + 5, c + 15, `${c + 5}–${c + 14}`], [c + 15, 1e9, `${c + 15} o más`]];
    const bins = tbins.map(([x, y, l]) => ({ l, p: pRange(P.total, P.sdT, x - 0.5, y - 0.5), mid: P.total >= x - 0.5 && P.total < y - 0.5 }));
    const maxBin = Math.max(...bins.map((b) => b.p));

    // Por cuánto gana (diferencia local − visitante), sin empates (habría tiempo extra)
    const tie = pRange(P.margin, P.sdM, -0.5, 0.5);
    const mb = [[H, 15.5, 1e9, "por 16 o más"], [H, 10.5, 15.5, "por 11 a 15"], [H, 5.5, 10.5, "por 6 a 10"], [H, 0.5, 5.5, "por 1 a 5"],
      [A, -5.5, -0.5, "por 1 a 5"], [A, -10.5, -5.5, "por 6 a 10"], [A, -15.5, -10.5, "por 11 a 15"], [A, -1e9, -15.5, "por 16 o más"]]
      .map(([t, x, y, l], i) => ({ t, l, p: pRange(P.margin, P.sdM, x, y) + (i === 3 || i === 4 ? tie / 2 : 0), mid: P.margin >= x && P.margin < y }));
    const maxMb = Math.max(...mb.map((b) => b.p));

    const ex = exactScores(P);
    const L = leaders(P);
    const fmtP = (p) => (p >= 0.1 ? Math.round(p * 100) + " %" : (p * 100).toFixed(1) + " %");

    // Explicación
    const why = [];
    const paceTxt = P.parts.pace > 1.5 ? "más rápido" : P.parts.pace < -1.5 ? "más lento" : "normal";
    why.push(["i", `Ritmo esperado <b>${r1(P.poss)} posesiones</b>: ${paceTxt} que el promedio de la liga (${r1(D.gm.Lp)}).`]);
    const eh = P.parts.offH, ea = P.parts.offA;
    why.push([eh >= 0 ? "y" : "n", `Ataque de ${esc(H)} contra la defensa de ${esc(A)}: <b>${eh >= 0 ? "+" : "−"}${r1(Math.abs(eh))} pts</b> sobre el promedio.`]);
    why.push([ea >= 0 ? "y" : "n", `Ataque de ${esc(A)} contra la defensa de ${esc(H)}: <b>${ea >= 0 ? "+" : "−"}${r1(Math.abs(ea))} pts</b> sobre el promedio.`]);
    why.push(["i", `${esc(H)} juega en casa: <b>+${r1(Math.abs(P.parts.hca))} pts</b> de diferencia.`]);
    const missTxt = (m, t) => (m.list.length ? `${esc(t)} sin <b>${m.list.slice(0, 3).map((x) => esc(x.p.n.split(" ").slice(-1)[0]) + (x.lvl === "dtd" ? " (duda)" : "")).join(", ")}</b>` : "");
    if (P.mh.list.length || P.ma.list.length) {
      why.push(["n", `Bajas: ${[missTxt(P.mh, H), missTxt(P.ma, A)].filter(Boolean).join("; ")}. Efecto en la diferencia: <b>${P.swing >= 0 ? "+" : "−"}${r1(Math.abs(P.swing))} pts</b> para ${esc(P.swing >= 0 ? H : A)}.`]);
    } else why.push(["i", "Sin bajas importantes en el reporte de lesiones."]);
    const ic = { y: "✓", n: "!", i: "i" };
    const T = D.gm.test || {};

    // AnálisisIA: ataque/defensa + últimos N partidos + contra los demás + H2H (+ casino)
    const W = (() => {
      const N = st.aiN || 10, TG = D.tg || {};
      const games = (t) => (TG[t] || []);
      const avg2 = (xs) => (xs.length ? [avg(xs.map((x) => x[3])), avg(xs.map((x) => x[4]))] : null);
      const HCA = 1.4;
      const comb = (fa, fh) => (fa && fh ? { a: (fa[0] + fh[1]) / 2 - HCA, h: (fh[0] + fa[1]) / 2 + HCA } : null);
      const lastA = games(P.away).slice(-N), lastH = games(P.home).slice(-N);
      const othA = games(P.away).filter((x) => x[1] !== P.home).slice(-N), othH = games(P.home).filter((x) => x[1] !== P.away).slice(-N);
      const h2 = games(P.home).filter((x) => x[1] === P.away);
      const rows = [];
      rows.push({ k: "Ataque y defensa", s: "toda la temporada, con lesiones y localía", a: P.pa, h: P.ph, w: 0.45 });
      const f = comb(avg2(lastA), avg2(lastH));
      if (f) rows.push({ k: `Últimos ${N} partidos`, s: `${esc(A)} anota ${r1(avg2(lastA)[0])} y recibe ${r1(avg2(lastA)[1])} · ${esc(H)} anota ${r1(avg2(lastH)[0])} y recibe ${r1(avg2(lastH)[1])}`, a: f.a, h: f.h, w: 0.3 });
      const o = comb(avg2(othA), avg2(othH));
      if (o) rows.push({ k: "Contra los demás", s: `últimos ${N} de cada uno, sin contar sus duelos`, a: o.a, h: o.h, w: 0.1 });
      if (h2.length) {
        const hv = avg2(h2);
        rows.push({ k: `H2H esta temporada (${h2.length})`, s: h2.map((x) => `${esc(H)} ${x[3]}–${x[4]}`).join(" · "), a: hv[1], h: hv[0], w: Math.min(0.2, 0.08 * h2.length) });
      } else rows.push({ k: "H2H esta temporada", s: "todavía no se han enfrentado", a: null, h: null, w: 0 });
      const ws = rows.reduce((t, r) => t + r.w, 0);
      let ea = rows.reduce((t, r) => t + (r.w ? r.a * r.w : 0), 0) / ws, eh = rows.reduce((t, r) => t + (r.w ? r.h * r.w : 0), 0) / ws;
      let sdM = P.sdM, sdT = P.sdT, mixed = false;
      const sA = ea, sH = eh;                                   // solo estadísticas
      const KS = g ? kalshiOf(g.id, P.home, P.away) : null;
      const CC = casinoCenter(GL, P.sdM, P.sdT, KS);
      if (CC && CC.Tc != null && CC.Mc != null) {
        const ca = (CC.Tc - CC.Mc) / 2, ch = (CC.Tc + CC.Mc) / 2;
        rows.push({ k: CC.kalshi ? `Mercado: ${esc(String((GL && GL.book) || "DraftKings").replace(/^Draft Kings$/i, "DraftKings"))} + Kalshi` : `Líneas de ${esc(String(GL.book || "la casa").replace(/^Draft Kings$/i, "DraftKings"))}`, s: GL ? `total ${r1(+GL.total)} · hándicap ${esc(+GL.spreadHome <= 0 ? P.home : P.away)} −${r1(Math.abs(+GL.spreadHome))} · sin el margen de la casa${CC.kalshi ? ` · Kalshi espera total ${CC.kalshi.T != null ? r1(CC.kalshi.T) : "—"} y diferencia ${CC.kalshi.M != null ? r1(CC.kalshi.M) : "—"}` : ""}` : "Kalshi", a: ca, h: ch, w: null });
        ea = (1 - W_CASINO) * ea + W_CASINO * ca; eh = (1 - W_CASINO) * eh + W_CASINO * ch; sdM *= 0.9; sdT *= 0.9; mixed = true;
      }
      rows.forEach((r) => { r.pct = r.w == null ? Math.round(W_CASINO * 100) : Math.round(r.w / ws * (mixed ? (1 - W_CASINO) * 100 : 100)); });
      const M = eh - ea, T = eh + ea;
      const c = (x) => Phi((x - M) / sdM);
      const outs = [
        { t: `${A} gana por 6 o más`, s: `Victoria clara de ${A}`, p: c(-5.5), home: false },
        { t: `${A} gana por 1 a 5`, s: `${A} gana un partido cerrado`, p: c(0) - c(-5.5), home: false },
        { t: `${H} gana por 1 a 5`, s: `${H} gana un partido cerrado`, p: c(5.5) - c(0), home: true },
        { t: `${H} gana por 6 o más`, s: `Victoria clara de ${H}`, p: 1 - c(5.5), home: true },
      ];
      const max = Math.max(...outs.map((x) => x.p));
      outs.forEach((x) => { x.best = x.p === max; });
      const line = GL && GL.total != null ? Number(GL.total) : Math.round(T) + 0.5;
      return { N, rows, outs, max, T, sdT, sdM, M, a: ea, h: eh, sA, sH, CC, favHome: M > 0, mixed, line, pHome: 1 - c(0),
        pOver: 1 - Phi((line - T) / sdT), in10: Math.round((2 * Phi(10 / sdT) - 1) * 10) };
    })();
    const gNow = (D.today || []).find((x) => x.home === P.home && x.away === P.away);
    const hNow = gNow && D.hist[gNow.id] && D.hist[gNow.id].res ? D.hist[gNow.id] : null;
    // ---------- Predicción por cuartos ----------
    const TG = D.tg || {};
    const qLeague = (() => {
      const t = [0, 0, 0, 0];
      Object.values(TG).forEach((rows) => rows.forEach((r) => { if (Array.isArray(r[6])) r[6].forEach((v, i) => { t[i] += v; }); }));
      const sm = sum(t);
      return sm ? t.map((v) => v / sm) : [0.25, 0.25, 0.25, 0.25];
    })();
    const qShare = (team) => {
      const rows = (TG[team] || []).filter((r) => Array.isArray(r[6])).slice(-20);
      const t = [0, 0, 0, 0];
      rows.forEach((r) => r[6].forEach((v, i) => { t[i] += v; }));
      const sm = sum(t), w = rows.length / (rows.length + 8);
      return (D.qm ? D.qm.tot : qLeague).map((l, i) => (sm ? w * (t[i] / sm) + (1 - w) * l : l));
    };
    // Mismo cálculo que scripts/cuartos.py: líneas del casino (dos lados) + nuestras estadísticas
    const QM = D.qm;
    const QP = { T: W.T, M: W.M, casino: !!W.mixed };   // mismo centro que el resto del análisis (65 % casino sin margen)
    const KQ = g ? kalshiOf(g.id, P.home, P.away) : null;
    const kqT = KQ && KQ.q.every((x) => x.t != null), kqM = KQ && KQ.q.every((x) => x.m != null);
    const QT = (() => {
      if (kqT) { const v = KQ.q.map((x) => x.t), k = QP.T / sum(v); return v.map((x) => x * k); }   // totales por cuarto de Kalshi
      const tot = QM ? QM.tot : qLeague, sa = qShare(P.away), sh = qShare(P.home);
      const v = [0, 1, 2, 3].map((i) => QP.T * tot[i] * (1 + 0.5 * ((sa[i] + sh[i]) / 2 / tot[i] - 1)));
      const k = QP.T / (sum(v) || 1);
      return v.map((x) => x * k);
    })();
    const qSplit = (sign) => {
      const mar = kqM ? (() => { const v = KQ.q.map((x) => x.m), t = sum(v); return Math.abs(t) > 0.3 ? v.map((x) => x / t) : (QM ? QM.mar : [0.25, 0.25, 0.25, 0.25]); })() : QM ? QM.mar : [0.25, 0.25, 0.25, 0.25];
      const q = QT.map((t, i) => Math.round((t + sign * QP.M * mar[i]) / 2));
      q[3] += Math.round((QP.T + sign * QP.M) / 2) - sum(q);
      return q;
    };
    const qA = qSplit(-1), qH = qSplit(1);
    const qFavHome = QP.M > 0;
    const favT = qFavHome ? P.home : P.away, favPct = Math.round(Phi(Math.abs(QP.M) / P.sdM) * 100);
    const half = (x) => Math.round(x - 0.5) + 0.5;
    const qLines = QM ? [0, 1, 2, 3].map((i) => {
      const t = kqT ? KQ.q[i].t : QT[i], m = Math.round((kqM ? KQ.q[i].m : QP.M * QM.mar[i]) * 2) / 2;
      return { t: half(t), m, h: m === 0 ? "Parejo" : `${qFavHome ? P.home : P.away} −${r1(Math.abs(m))}` };
    }) : null;
    const ins = (arr, x) => [arr[0], arr[1], x, arr[2], arr[3]];
    // Cada cuarto se pinta con el color del equipo que lo gana; Final con el color del ganador
    const qRow = (t, q, oq) => { const c = tcol(t), won = (a, b) => a > b;
      return `<div class="qr q5 qc"><b><i style="background:${c}"></i>${esc(t)}</b>${ins(q.map((v, i) => `<span${won(v, oq[i]) ? ` class="w" style="background:${c}40"` : ""}>${v}</span>`), `<span class="mt${won(q[0] + q[1], oq[0] + oq[1]) ? " w" : ""}">${q[0] + q[1]}</span>`).join("")}<em${won(sum(q), sum(oq)) ? ` class="w" style="background:${c}"` : ""}>${sum(q)}</em></div>`; };
    // Medio tiempo: marcador esperado al descanso y % de ir ganando (puede haber empate)
    const htM = (qH[0] + qH[1]) - (qA[0] + qA[1]);
    const htMr = QM ? QP.M * (QM.mar[0] + QM.mar[1]) : QP.M / 2;
    const sdH = P.sdM * 0.72, aM = Math.abs(htMr);
    const htFavHome = htMr === 0 ? qFavHome : htMr > 0;
    const htTie = Phi((0.5 - aM) / sdH) - Phi((-0.5 - aM) / sdH);
    const htP = Math.round((1 - Phi((0.5 - aM) / sdH)) * 100);
    const htT = qLines ? qLines[0].t + qLines[1].t : null, htH = qLines ? qLines[0].m + qLines[1].m : null;

    // ---------- Análisis del enfrentamiento (últimos N) ----------
    const N = st.aiN || 10;
    const form = (team) => {
      const rows = (TG[team] || []).slice(-N);
      const wp = rows.filter((r) => r[5] > 0);
      const pts = sum(wp.map((r) => r[3])), opp = sum(wp.map((r) => r[4])), poss = sum(wp.map((r) => r[5]));
      return {
        off: poss ? (pts / poss) * 100 : null, def: poss ? (opp / poss) * 100 : null, pace: wp.length ? poss / wp.length : null,
        w: rows.filter((r) => r[3] > r[4]).length, l: rows.filter((r) => r[3] < r[4]).length, n: rows.length,
        ppg: rows.length ? avg(rows.map((r) => r[3])) : null, opg: rows.length ? avg(rows.map((r) => r[4])) : null,
      };
    };
    const fA = form(P.away), fH = form(P.home);
    const h2 = (TG[P.home] || []).filter((r) => r[1] === P.away);
    const h2H = h2.filter((r) => r[3] > r[4]).length, h2A = h2.length - h2H;
    const adv = { a: 0, b: 0, n: 0 };
    const cmpRow = (label, a, b, fmt, lowBetter, ta, tb, note) => {
      if (a == null || b == null) return "";
      const best = a === b ? "" : (lowBetter ? a < b : a > b) ? "a" : "b";
      adv.n++; if (best) adv[best]++;
      const rel = Math.abs(a - b) / (((Math.abs(a) + Math.abs(b)) / 2) || 1);
      const w = best ? Math.min(100, Math.round(20 + rel * 900)) : 0;
      return `<div class="mrow2"><b class="${best === "a" ? "on" : ""}">${ta || fmt(a)}</b>
        <div><span>${label}${note ? ` <em>· ${note}</em>` : ""}</span>
          <div class="dbar"><span><i style="width:${best === "a" ? w : 0}%;background:${tcol(P.away)}"></i></span><u></u><span><i style="width:${best === "b" ? w : 0}%;background:${tcol(P.home)}"></i></span></div></div>
        <b class="${best === "b" ? "on" : ""}">${tb || fmt(b)}</b></div>`;
    };
    const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
    const claves = [];
    {
      const homeRows = (TG[P.home] || []).filter((r) => r[2] === 1), roadRows = (TG[P.home] || []).filter((r) => r[2] === 0);
      if (homeRows.length >= 4 && roadRows.length >= 4) {
        const d = avg(roadRows.map((r) => r[4])) - avg(homeRows.map((r) => r[4]));
        if (Math.abs(d) >= 3) claves.push({ i: "⌂", t: `${esc(H)} en casa`, v: `${d > 0 ? "−" : "+"}${Math.round(Math.abs(d))} pts permitidos`, c: d > 0 ? "g" : "r" });
      }
      if (P.b2bH || P.b2bA) claves.push({ i: "⚡", t: `${[P.b2bA ? esc(A) : null, P.b2bH ? esc(H) : null].filter(Boolean).join(" y ")} jugó ayer`, v: `−${r1(D.gm.b2b || 1.5)} pts`, c: "y" });
      const Lp = D.gm.Lp;
      if (P.poss > Lp + 1.5) claves.push({ i: "⏱", t: `Ritmo alto (${r1(P.poss)})`, v: "favorece Más", c: "b" });
      else if (P.poss < Lp - 1.5) claves.push({ i: "⏱", t: `Ritmo lento (${r1(P.poss)})`, v: "favorece Menos", c: "b" });
      [[P.ma, A], [P.mh, H]].forEach(([mm, t]) => {
        if (!mm.list.length) return;
        const names = mm.list.slice(0, 2).map((x) => esc(x.p.n) + (x.lvl === "dtd" ? " (duda)" : "")).join(" y ");
        claves.push({ i: "✚", t: `${esc(t)} sin ${names}`, v: `−${Math.round(mm.pts)} pts`, c: "r" });
      });
      [[fA, A], [fH, H]].forEach(([f, t]) => { if (f.n >= 5 && f.w / f.n >= 0.7) claves.push({ i: "🔥", t: `${esc(t)} ${f.w}-${f.l} en sus últimos ${f.n}`, v: "en racha", c: "g" }); else if (f.n >= 5 && f.l / f.n >= 0.7) claves.push({ i: "❄", t: `${esc(t)} ${f.w}-${f.l} en sus últimos ${f.n}`, v: "mala racha", c: "r" }); });
      if (h2.length) claves.push({ i: "⚔", t: `H2H: ${h2.map((r) => `${esc(H)} ${r[3]}–${r[4]}`).join(" · ")}`, v: "", c: "b" });
    }

    // ---------- % Cuotas del casino ----------
    const bookName = String((GL && GL.book) || D.oddsBook || "del casino").replace(/^Draft Kings$/i, "DraftKings");
    const cuotas = (() => {
      if (!GL) return [];
      const out = [], OPEN = (D.linesOpen || {})[g && g.id] || null;
      const HL = (D.oddsHist && D.oddsHist.games && g && D.oddsHist.games[g.id] && D.oddsHist.games[g.id].l) || [];
      // serie de un campo de la historia (con la apertura y el valor actual en los extremos)
      const ser = (i, open, now, f = (x) => x) => { const xs = HL.map((r) => r[i]).filter((x) => x != null).map(f);
        if (open != null && (!xs.length || xs[0] !== f(open))) xs.unshift(f(open)); if (now != null && (!xs.length || xs[xs.length - 1] !== f(now))) xs.push(f(now)); return xs; };
      const KS2 = g ? kalshiOf(g.id, P.home, P.away) : null;
      const sM = W.sH - W.sA, sT = W.sH + W.sA;              // solo estadísticas
      const mv = (a, b, sign) => (a == null || b == null || +a === +b ? "" : ` · abrió ${sign ? (a <= 0 ? "−" : "+") : ""}${r1(sign ? Math.abs(a) : +a)} → ${sign ? (b <= 0 ? "−" : "+") : ""}${r1(sign ? Math.abs(b) : +b)}`);
      const T0 = GL.total != null ? Number(GL.total) : null, S = GL.spreadHome != null ? Number(GL.spreadHome) : null;
      if (T0 != null) {
        const po = 1 - Phi((T0 - W.T) / W.sdT), ov = po >= 0.5;
        const ps = 1 - Phi((T0 - sT) / P.sdT), pf = fair(+GL.over, +GL.under);
        const kz = KS2 ? KS2.pOverAt(T0) : null;
        const oi = ov ? 2 : 3;
        out.push({ kind: `Total ${r1(T0)}`, pick: `${ov ? "Más" : "Menos"} de ${r1(T0)}`, team: null,
          lser: ser(1, OPEN && OPEN.total, T0, Number), oser: ser(oi, null, ov ? +GL.over : +GL.under, Number), lfmt: (x) => r1(x),
          chk: (T) => (T === T0 ? "push" : (T > T0) === ov ? "ok" : "ko"), k: `Total · ${r1(T0)}${OPEN ? mv(OPEN.total, T0) : ""}`, v: `${ov ? "Más" : "Menos"} de ${r1(T0)} pts`, p: ov ? po : 1 - po, st: ov ? ps : 1 - ps, cs: pf != null ? (ov ? pf : 1 - pf) : null, kz: kz != null ? (ov ? kz : 1 - kz) : null, o: ov ? GL.over : GL.under });
      }
      if (S != null) {
        const pc = 1 - Phi((-S - W.M) / W.sdM), homeSide = pc >= 0.5;
        const ps = 1 - Phi((-S - sM) / P.sdM), pf = fair(+GL.spreadHomeOdds, +GL.spreadAwayOdds);
        const team = homeSide ? H : A, ln = homeSide ? S : -S;
        const sgn = homeSide ? 1 : -1, sOdd = homeSide ? 5 : 6;
        out.push({ kind: "Hándicap", pick: `${esc(teamName(homeSide ? P.home : P.away))} ${ln > 0 ? "+" : ln < 0 ? "−" : ""}${r1(Math.abs(ln))}`, team: homeSide ? P.home : P.away,
          lser: ser(4, OPEN && OPEN.spreadHome, S, (x) => sgn * Number(x)), oser: ser(sOdd, null, homeSide ? +GL.spreadHomeOdds : +GL.spreadAwayOdds, Number),
          lfmt: (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${r1(Math.abs(x))}`,
          chk: (T, M) => (M === -S ? "push" : (M > -S) === homeSide ? "ok" : "ko"),
          k: `Hándicap · ${esc(homeSide ? P.home : P.away)} ${ln > 0 ? "+" : ln < 0 ? "−" : ""}${r1(Math.abs(ln))}${OPEN && OPEN.spreadHome != null ? mv(homeSide ? OPEN.spreadHome : -OPEN.spreadHome, ln, true) : ""}`,
          v: ln < 0 ? `${esc(team)} gana por más de ${r1(Math.abs(ln))}` : ln > 0 ? `${esc(team)} gana o pierde por menos de ${r1(Math.abs(ln))}` : `${esc(team)} gana`,
          p: homeSide ? pc : 1 - pc, st: homeSide ? ps : 1 - ps, cs: pf != null ? (homeSide ? pf : 1 - pf) : null,
          kz: (() => { const k = KS2 ? KS2.pHomeBy(-S) : null; return k == null ? null : homeSide ? k : 1 - k; })(), o: homeSide ? GL.spreadHomeOdds : GL.spreadAwayOdds });
      }
      if (GL.mlHome || GL.mlAway) {
        const pf = fair(+GL.mlHome, +GL.mlAway), ps = Phi(sM / P.sdM);
        out.push({ kind: "Ganador", pick: esc(W.favHome ? H : A), team: W.favHome ? P.home : P.away, lser: [], oser: ser(W.favHome ? 7 : 8, null, W.favHome ? +GL.mlHome : +GL.mlAway, Number),
          chk: (T, M) => ((M > 0) === W.favHome ? "ok" : "ko"), k: "Ganador", v: `${esc(W.favHome ? H : A)} gana`, p: Math.max(W.pHome, 1 - W.pHome), st: W.favHome ? ps : 1 - ps, cs: pf != null ? (W.favHome ? pf : 1 - pf) : null,
          kz: KS2 && KS2.pHome != null ? (W.favHome ? KS2.pHome : 1 - KS2.pHome) : null, o: W.favHome ? GL.mlHome : GL.mlAway });
      }
      return out;
    })();

    // ---------- Top 5 anotadores ----------
    const scT = st.scT && (st.scT === P.home || st.scT === P.away) ? st.scT : P.away;
    const scK = st.scK || "pts", SK = { pts: STATS[0], reb: STATS[1], ast: STATS[2] }[scK];
    const scorers = (L.lead[scK][scT] || []).map((x) => {
      const pl = x.c.p, bk = bookOf(pl.id, SK.k), ev = x.c[scK];
      const line = bk && bk.main ? bk.main[0] : Math.max(0.5, Math.round(ev) - 0.5);
      const lb = g && liveBox[g.id], gDone = !!(g && (g.done || (lb && lb.done)));
      let made = null;
      if (gDone) {
        const ps = lb && lb.ps && lb.ps[pl.id];
        if (ps && ps[3] > 0) made = val(ps, SK);
        else { const day = ymdET(g.utc), opp = pl.t === g.home ? g.away : g.home; const gg = pl.g.find((y) => y[1] === opp && ymdNear(y[0], day)); if (gg) made = gg[3] > 0 ? val(gg, SK) : null; }
      }
      // El mismo cálculo que la tarjeta de Props: lado, % y "esperamos" salen de model() (mezcla con DraftKings)
      const oppT = pl.t === P.home ? P.away : P.home, mm = model(pl, SK, oppT, pl.t === P.home, line);
      const ov = mm.pOver >= 0.5, pSide = ov ? mm.pOver : 1 - mm.pOver;
      const sideOdds = bk && bk.main ? (ov ? bk.main[1] : bk.main[2]) : null;
      return { pl, team: x.c.team, pts: mm.proj, pr: x.pr, prG: x.prG, line, gDone, made, real: !!(bk && bk.main), odds: sideOdds, ov, pSide,
        hits: [5, 10, 15, 20].map((k) => { const gs = pl.g.slice(-k); const h = gs.filter((g) => (ov ? val(g, SK) > line : val(g, SK) < line)).length; return { k, h, n: gs.length, c: gs.length && h / gs.length >= 0.7 ? "hi" : gs.length && h / gs.length >= 0.5 ? "md" : "lo" }; }) };
    });

    // ---------- Análisis al medio tiempo ----------
    const halfHTML = () => halfCardHTML({ g, P, QP, QM, GL, H, A, hf: g && D.half && D.half[g.id], K0: g && D.kalshi && D.kalshi[g.id] });
    box.innerHTML = `
    ${hNow ? finalCardHTML(hNow) : ""}
    <section class="card qcard">
      <div class="ch"><div><h2>Predicción por cuartos</h2><small>${esc(when)}</small></div><span class="iatag">IA</span></div>
      <div class="qt">
        <div class="qr q5 qh"><b></b><span>Q1</span><span>Q2</span><span class="mt">MT</span><span>Q3</span><span>Q4</span><em>Final</em></div>
        ${qRow(P.away, qA, qH)}${qRow(P.home, qH, qA)}
        <small class="qnote">El color marca quién gana cada cuarto</small>
      </div>
      <div class="wbox2">
        <div><small>Gana al descanso</small><p><b><i style="background:${tcol(htFavHome ? P.home : P.away)}"></i>${esc(teamName(htFavHome ? P.home : P.away))}</b><em>${htP}%</em></p><span class="fbar"><i style="width:${htP}%"></i></span><small>Esperado ${qA[0] + qA[1]}–${qH[0] + qH[1]} · empate ${Math.max(1, Math.round(htTie * 100))}%</small></div>
        <div><small>Gana el partido</small><p><b><i style="background:${tcol(favT)}"></i>${esc(teamName(favT))}</b><em>${favPct}%</em></p><span class="fbar"><i style="width:${favPct}%"></i></span><small>Esperado ${sum(qA)}–${sum(qH)}</small></div>
      </div>
      ${(() => {
        // Líneas de cada casa con el % de la Predicción IA para cada lado (el lado con más % en verde)
        const dkName = String((GL && GL.book) || D.oddsBook || "DraftKings").replace(/^Draft Kings$/i, "DraftKings");
        const KS3 = g ? kalshiOf(g.id, P.home, P.away) : null;
        const books = [];
        if (GL && (GL.total != null || GL.spreadHome != null)) {
          const OP = (D.linesOpen || {})[g && g.id] || {};
          books.push({ k: "dk", n: dkName, t: GL.total != null ? +GL.total : null, m: GL.spreadHome != null ? -GL.spreadHome : null, ot: OP.total != null ? +OP.total : null, om: OP.spreadHome != null ? -OP.spreadHome : null });
        }
        if (KS3 && (KS3.tot.length || KS3.mar.length)) {
          const near = (pts) => (pts.length ? pts.reduce((b, x) => (Math.abs(x[1] - 0.5) < Math.abs(b[1] - 0.5) ? x : b))[0] : null);
          const OK = (D.kalshiOpen || {})[g.id] || {};
          books.push({ k: "k", n: "Kalshi", t: near(KS3.tot), m: near(KS3.mar), ot: OK.t != null ? OK.t : null, om: OK.m != null ? OK.m : null });
        }
        if (!books.length) return "";
        const cur = books.find((b) => b.k === st.qBook) || books[0];
        const side = (lbl, p) => `<span class="${p > 50 ? "on" : ""}"><span>${lbl}</span><b>${p}%</b></span>`;   // 50-50: ninguno en verde
        const mv = (a, b) => { if (a == null || b == null || Math.abs(a - b) < 0.01) return ""; const d = b - a; return `<i class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${r1(Math.abs(d))} desde ${r1(a)}</i>`; };
        let rows = "";
        if (cur.t != null) {
          const po = Math.round((1 - Phi((cur.t - W.T) / W.sdT)) * 100);
          rows += `<div class="bkr"><div><b>Total ${r1(cur.t)}</b>${mv(cur.ot, cur.t)}</div><div class="bks">${side("Más", po)}${side("Menos", 100 - po)}</div></div>`;
        }
        if (cur.m != null) {
          const hf = cur.m >= 0, ft = hf ? P.home : P.away, L = Math.abs(cur.m);   // favorito y su línea
          const pHc = Math.round((1 - Phi((cur.m - W.M) / W.sdM)) * 100);         // local gana por más de m
          const pf = hf ? pHc : 100 - pHc, dt = hf ? P.away : P.home;
          const om = cur.om != null ? (hf ? cur.om : -cur.om) : null;
          rows += `<div class="bkr"><div><b>Hándicap ${esc(ft)} −${r1(L)}</b>${om == null || Math.abs(om - L) < 0.01 ? "" : `<i class="${L > om ? "up" : "dn"}">${L > om ? "▲" : "▼"} ${r1(Math.abs(L - om))} desde ${om >= 0 ? "−" : "+"}${r1(Math.abs(om))}</i>`}</div><div class="bks">${side(`${esc(ft)} −${r1(L)}`, pf)}${side(`${esc(dt)} +${r1(L)}`, 100 - pf)}</div></div>`;
        }
        return `<div class="bkbox">
          ${books.length > 1 ? `<div class="bktog" role="group" aria-label="Casa">${books.map((b) => `<button data-qbook="${b.k}" aria-pressed="${b === cur}" class="${b.k}">${esc(b.n)}</button>`).join("")}</div>` : `<div class="bkone">${esc(cur.n)}</div>`}
          <small class="bkh">% Predicción IA</small>
          ${rows}
        </div>`;
      })()}
      ${info(`${QP.casino ? `Base: total, hándicap y ganador de ${esc(String((GL && GL.book) || "el casino").replace(/^Draft Kings$/i, "DraftKings"))}${KQ ? " y Kalshi" : ""} sin el margen de la casa (85%) + nuestras estadísticas (15%: ataque, defensa, ritmo, forma y H2H). ${kqT ? "Los totales por cuarto son los de Kalshi." : "Se reparte por cuarto como pasa de verdad en la NBA."} Se congela al empezar el partido.` : "Sin líneas del casino todavía: solo nuestras estadísticas."} Cada cuarto puede variar unos 7 puntos.`)}
    </section>

    ${halfHTML()}
    ${(() => {
      const last5 = (t) => (TG[t] || []).slice(-5).map((r) => `<i class="${r[3] > r[4] ? "w" : "l"}"></i>`).join("");
      const tm = (t, f, side) => `<div class="mteam"><span class="mlogo" style="background:${tcol(t)}">${photoTeam(t)}</span><b>${esc(teamName(t))}</b><small>${f.w}-${f.l} · ${side}</small><span class="mform">${last5(t)}</span></div>`;
      const rows = cmpRow("Ataque", fA.off, fH.off, f1, false, null, null, "pts/100") + cmpRow("Defensa", fA.def, fH.def, f1, true, null, null, "menos es mejor")
        + cmpRow("Ritmo", fA.pace, fH.pace, f1, false, null, null, "posesiones") + cmpRow("Pts/partido", fA.ppg, fH.ppg, f1)
        + (h2.length ? cmpRow("H2H", h2A, h2H, (x) => String(x), false, null, null, "esta temporada") : `<div class="mrow2"><b>–</b><div><span>H2H <em>· sin duelos</em></span></div><b>–</b></div>`);
      const lead = adv.a === adv.b ? null : adv.a > adv.b ? A : H;
      return `<section class="card mcard">
      <div class="ch"><h2>Enfrentamiento</h2>
        <label class="ddsel"><span class="sr">Partidos a usar</span><select id="aiN">${[5, 10, 15, 20].map((n) => `<option value="${n}"${n === N ? " selected" : ""}>Últ. ${n}</option>`).join("")}</select></label></div>
      <div class="mvs">${tm(P.away, fA, "visitante")}<span class="vs">VS</span>${tm(P.home, fH, "local")}</div>
      <div class="mrows">${rows}</div>
      ${adv.n ? `<div class="madv">${lead ? `Ventaja en <b>${Math.max(adv.a, adv.b)} de ${adv.n}</b> · <b>${esc(lead)}</b>` : `Parejos: <b>${adv.a} a ${adv.b}</b>`}</div>` : ""}
      ${claves.length ? `<div class="keys2"><small>Claves</small>${claves.slice(0, 5).map((c) => `<div class="${c.c}"><i>${c.i}</i><span>${c.t}</span>${c.v ? `<b>${c.v}</b>` : ""}</div>`).join("")}</div>` : ""}
    </section>`; })()}

    ${cuotas.length ? `<section class="card ccard2">
      <div class="ch"><h2>Cuotas</h2><small>${esc(bookName)}${g && D.kalshi && D.kalshi[g.id] ? " + Kalshi" : ""} · ${esc(new Date(D.liveUpdated || D.updated).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }))}</small></div>
      <div class="cuh"><span>Stats</span><span>DK</span><span class="kz">Kalshi</span><span>Cuota</span></div>
      ${(() => { const RS = g && D.hist && D.hist[g.id] && D.hist[g.id].res; if (!RS || RS.hs == null) return "";
        const rs = cuotas.map((c) => c.chk && c.chk(RS.hs + RS.as, RS.hs - RS.as)).filter((r) => r && r !== "push"), ok = rs.filter((r) => r === "ok").length;
        return rs.length ? `<div class="hsum ${ok / rs.length >= 0.5 ? "ok" : "ko"}"><b>${ok}/${rs.length}</b><span>La Predicción IA <b>acertó ${ok} de ${rs.length}</b> con las líneas de ${esc(bookName)}. Final: ${esc(P.away)} ${RS.as} – ${RS.hs} ${esc(P.home)}</span></div>` : ""; })()}
      ${cuotas.map((c) => {
        const RSc = g && D.hist && D.hist[g.id] && D.hist[g.id].res, rr = RSc && RSc.hs != null && c.chk ? c.chk(RSc.hs + RSc.as, RSc.hs - RSc.as) : null;
        const edge = c.cs != null ? c.p - c.cs : 0, val = edge >= 0.03, pc = Math.round(c.p * 100);
        const pct = (x, cls = "") => `<span class="${cls}">${x == null ? "—" : Math.round(x * 100) + "%"}</span>`;
        // movimiento: escalones de la línea (o de la cuota si no hay línea) y chips de antes → ahora
        const sl = c.lser || [], so = c.oser || [];
        const moved = (xs) => xs.length > 1 && xs[0] !== xs[xs.length - 1];
        const base = moved(sl) ? sl : moved(so) ? so : null;
        let mvh = "";
        if (base) {
          const up = base[base.length - 1] > base[0], col = up ? "#4ADE80" : "#FF6B81", Wd = 300, Hd = 40;
          const lo = Math.min(...base), hi = Math.max(...base), n = base.length;
          const P2 = base.map((v, k) => [8 + (k * (Wd - 16)) / Math.max(1, n - 1), 6 + ((hi - v) / (hi - lo || 1)) * (Hd - 12)]);
          const d = `M${P2[0][0].toFixed(0)},${P2[0][1].toFixed(0)}` + P2.slice(1).map(([x, y]) => ` H${x.toFixed(0)} V${y.toFixed(0)}`).join("");
          const chip = (lbl, xs, f) => (moved(xs) ? `<span class="pill">${lbl} <b>${f(xs[0])}</b> → <b class="${xs[xs.length - 1] > xs[0] ? "up" : "dn"}">${f(xs[xs.length - 1])}</b></span>` : "");
          mvh = `<div class="cumv"><small>Movimiento desde que abrió</small>
            <svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${col}" stroke-width="2.5"/>${P2.map(([x, y]) => `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="3.5" fill="${col}"/>`).join("")}</svg>
            <div class="pills">${chip("Línea", sl, c.lfmt || ((x) => x))}${chip("Cuota", so, fmtDec)}</div></div>`;
        }
        return `<div class="cuit${val ? " val" : ""}${rr ? " r-" + rr : ""}">
          ${val ? `<div class="cuban"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg><b>CON VALOR</b><span>paga de más · <b>+${Math.round(edge * 100)} pts</b></span></div>` : ""}
          <div class="cubody">
            <div class="cutop"><div><small>${c.kind}</small><b>${c.team ? photoTeam(c.team) : ""}${c.pick}</b></div><div class="cup ${pc >= 55 ? "hi" : pc >= 52 ? "md" : "lo"}"><b>${pc}%</b><small>Predicción IA</small>${rr ? `<em class="hres ${rr}">${rr === "ok" ? "✓ Se dio" : rr === "ko" ? "✕ No se dio" : "= Se devuelve"}</em>` : ""}</div></div>
            <div class="custrip">${pct(c.st)}${pct(c.cs)}${pct(c.kz, "kz")}<span class="o">${c.o ? fmtDec(+c.o) : "—"}</span></div>
            ${mvh}
          </div></div>`; }).join("")}
      ${info(`<p><b>% grande</b> = Predicción IA: 85% mercado (DraftKings sin su margen y Kalshi a partes iguales) + 15% estadísticas.</p><p><b>Stats</b> = solo números. <b>DK</b> y <b>Kalshi</b> = lo que marca cada mercado.</p><p><b>CON VALOR</b> sale cuando nuestra predicción supera a la de DraftKings por 3 puntos o más: el casino paga de más.</p><p>El movimiento compara la línea y la cuota de cuando abrió con las de ahora (se congela al empezar).</p>`, "¿Qué significa cada número?")}
    </section>` : ""}

    <details class="card dd" open>
      <summary><div><h2>Líderes por equipo</h2><small>Top 4</small></div><i aria-hidden="true">▾</i></summary>
      <div class="lseg" role="group" aria-label="Estadística">${[["pts", "Puntos"], ["reb", "Rebotes"], ["ast", "Asist."]].map(([k, l]) => `<button data-sck="${k}" aria-pressed="${k === scK}">${l}</button>`).join("")}</div>
      <div class="lteams" role="group" aria-label="Equipo">${[P.away, P.home].map((t) => `<button data-sct="${t}" aria-pressed="${t === scT}">${photoTeam(t)}${esc(teamName(t))}</button>`).join("")}</div>
      <div class="lhead"><span>Jugador · su prop (igual que en Props)</span><span>% de ser el líder</span></div>
      <div class="lrows">${scorers.map((x, i) => { const pc = Math.round(x.pr * 100), cl = x.pr >= 0.4 ? "hi" : x.pr >= 0.15 ? "md" : "lo";
        const POSN = { G: "Base", F: "Alero", C: "Pívot" };
        return `<button class="lrow${i === 0 ? " top" : ""}" data-goto="${x.pl.id}" data-st="${SK.k}">
        <span class="lrk">${i + 1}</span>${photo(x.pl.id, x.pl.n, "pa")}
        <span class="lnm"><b>${esc(x.pl.n)} <em>${POSN[x.pl.pos] || ""}</em></b><small>${x.ov ? "Más" : "Menos"} de <b>${r1(x.line)}</b>${x.odds ? ` · ${fmtDec(x.odds)}` : x.real ? "" : " · estimada"} · <b class="${x.pSide >= 0.6 ? "lpg" : x.pSide >= 0.52 ? "lpy" : ""}">${Math.round(x.pSide * 100)}%</b> · esperamos <b>${r1(x.pts)}</b></small></span>
        <span class="lpc ${cl}">${pc}%<small>líder</small></span>
        <span class="lbar ${cl}"><i style="width:${Math.max(3, pc)}%"></i></span>
        <span class="lhits">${x.hits.map((h) => `<span class="${h.c}">${h.k} <b>${h.h}/${h.n}</b></span>`).join("")}</span>
        ${x.gDone ? (() => { const hit = x.made != null && (x.ov ? x.made > x.line : x.made < x.line);
          return `<span class="lres ${x.made == null ? "nd" : hit ? "ok" : "no"}">${x.made == null ? "No jugó o sin dato" : `${hit ? "✓ Cumplió" : "✕ No cumplió"} · hizo <b>${x.made}</b> · ${x.ov ? "Más" : "Menos"} de ${r1(x.line)}`}</span>`; })() : ""}
      </button>`; }).join("")}</div>
      ${info(`% grande = probabilidad de ser el que más ${SK.label.toLowerCase()} haga de su equipo (simulación de 4,000 partidos). Debajo del nombre va su prop con el mismo cálculo que la pestaña Props: el lado más probable (Más o Menos), su % y lo que esperamos que haga. Los cuadritos dicen cuántas veces pasó la línea en sus últimos 5, 10, 15 y 20. Toca un jugador para ver sus props.`)}
    </details>

    ${lineupsHTML(P.away, P.home, g)}
    ${injuriesHTML()}

    <details class="card dd more">
      <summary><div><h2>Más detalles</h2><small>¿De dónde sale?, ¿quién gana y por cuánto?, total con tu línea</small></div><i aria-hidden="true">▾</i></summary>
      <h3>¿De dónde sale?</h3>
      <div class="aitab">${W.rows.map((r) => `<div class="air"><div><b>${r.k}</b><small>${r.s}</small></div><span>${r.a == null ? "—" : `${Math.round(r.a)}–${Math.round(r.h)}`}</span><em>${r.a == null ? "" : r.pct + "%"}</em></div>`).join("")}</div>
      <div class="note">Marcador ${esc(A)}–${esc(H)} según cada fuente, y cuánto pesa en el resultado final.</div>
      <h3>¿Quién gana y por cuánto?</h3>
      ${W.outs.map((o) => `<div class="hwo ${o.best ? "best" : ""} ${o.home === W.favHome ? "fav" : ""}">
        <div class="hwt"><span>${esc(o.t)}</span><b>${Math.round(o.p * 100)}%</b></div>
        <div class="hwb"><i style="width:${(o.p / W.max) * 100}%"></i></div>
        <small>${o.best ? "Lo más probable · " : ""}${esc(o.s)}</small></div>`).join("")}
      <h3>¿Cuántos puntos en total?</h3>
      <p class="hwp">Esperamos unos <b>${Math.round(W.T)} puntos</b> entre los dos equipos. En ${W.in10} de cada 10 partidos así, el total queda <b>entre ${Math.round(W.T) - 10} y ${Math.round(W.T) + 10}</b>.</p>
      <div class="sub"><label for="tline">Línea de total${W.mixed ? " (empieza con la del casino; pon la de tu casa)" : " de tu casa"}</label></div>
      <div class="stepper">
        <button id="tDown" aria-label="Bajar la línea 1">−</button>
        <input id="tline" inputmode="decimal" value="${esc(st.tLine)}">
        <button id="tUp" aria-label="Subir la línea 1">+</button>
      </div>
      <div class="ou" id="ou"></div>
      <div class="gtiles">
        ${L.reb ? `<button class="tile lt" data-goto="${L.reb.c.p.id}" data-st="REB"><span class="k">Más rebotes</span><span class="v sm">${esc(L.reb.c.p.n)}</span><span class="s">≈ ${Math.round(L.reb.c.reb)} reb · ${fmtP(L.reb.pr)}</span></button>` : ""}
        ${L.ast ? `<button class="tile lt" data-goto="${L.ast.c.p.id}" data-st="AST"><span class="k">Más asistencias</span><span class="v sm">${esc(L.ast.c.p.n)}</span><span class="s">≈ ${Math.round(L.ast.c.ast)} ast · ${fmtP(L.ast.pr)}</span></button>` : ""}
      </div>
      <div class="note">El modelo de ataque y defensa se probó con ${T.games ? T.games.toLocaleString("es-MX") : "1,343"} partidos reales y acertó al ganador ${Math.round((T.winner || 0.67) * 100)}% de las veces.</div>
    </details>

    ${historyHTML()}`;
    box.querySelectorAll("[data-hl]").forEach((inp) => inp.addEventListener("change", () => {
      st.hl = st.hl || {}; st.hl[g.id] = st.hl[g.id] || {}; st.hl[g.id][inp.dataset.hl] = inp.value.replace("−", "-").replace(",", "."); keepScroll(renderGame);
    }));
    box.querySelectorAll("[data-qbook]").forEach((b) => b.addEventListener("click", () => { st.qBook = b.dataset.qbook; keepScroll(renderGame); }));
    box.querySelectorAll("[data-sck]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); st.scK = b.dataset.sck; keepScroll(renderGame); }));
    box.querySelectorAll("[data-sct]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); st.scT = b.dataset.sct; keepScroll(renderGame); }));
    const aiSel = $("#aiN");
    if (aiSel) aiSel.addEventListener("change", () => { st.aiN = +aiSel.value; keepScroll(renderGame); });
    box.querySelectorAll("details.dd").forEach((d, i) => d.addEventListener("toggle", () => { st.ddOpen = st.ddOpen || {}; st.ddOpen[i] = d.open; }));
    if (st.ddOpen) box.querySelectorAll("details.dd").forEach((d, i) => { if (i in st.ddOpen) d.open = st.ddOpen[i]; });
    bindHistory(box);

    const ou = () => {
      const v = parseFloat(String(st.tLine).replace(",", "."));
      const el = $("#ou");
      if (!isFinite(v)) { el.innerHTML = `<div class="note">Escribe la línea de total (por ejemplo 221.5).</div>`; return; }
      const po = 1 - Phi((v - W.T) / W.sdT);
      const best = po >= 0.55 ? "over" : po <= 0.45 ? "under" : "";
      el.innerHTML = `<div class="${best === "over" ? "on" : ""}"><span>MÁS de ${r1(v)}</span><b>${Math.round(po * 100)}%</b><small>probabilidad</small></div>
        <div class="${best === "under" ? "on" : ""}"><span>MENOS de ${r1(v)}</span><b>${Math.round((1 - po) * 100)}%</b><small>probabilidad</small></div>
        ${best ? "" : `<div class="ounote">Muy parejo con esta línea: las estadísticas no se inclinan claramente por ningún lado.</div>`}`;
    };
    ou();
    const tIn = $("#tline");
    tIn.addEventListener("input", () => { st.tLine = tIn.value; ou(); });
    const tb = (d) => { const v = parseFloat(String(st.tLine).replace(",", ".")); st.tLine = (isFinite(v) ? v + d : Math.round(W.T) + 0.5).toFixed(1); tIn.value = st.tLine; ou(); };
    $("#tDown").addEventListener("click", () => tb(-1));
    $("#tUp").addEventListener("click", () => tb(1));
    box.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => {
      const p = byId.get(+b.dataset.goto); if (!p) return;
      st.tab = "player"; st.team = p.t; st.pid = p.id; st.stat = b.dataset.st || "PTS"; autoLine();
      renderAll(); window.scrollTo(0, 0);
    }));
  }
  // ---------- Verificación del pronóstico ----------
  // Compara lo que dijo la app ANTES del partido (guardado en data/historial.json) con lo que pasó.
  function histChecks(h) {
    const p = h.pred, r = h.res, L = h.lines || {};
    if (!p || !r) return null;
    const nm = (t) => teamName(t);
    const out = [];
    const favH = p.pHome >= 0.5, won = r.hs > r.as ? h.home : h.away;
    out.push({ k: "G", t: "Ganador", said: `gana ${nm(favH ? h.home : h.away)} (${Math.round((favH ? p.pHome : 1 - p.pHome) * 100)} %)`,
      real: `ganó ${nm(won)}`, ok: (favH ? h.home : h.away) === won, conf: Math.max(p.pHome, 1 - p.pHome) });
    const tot = p.ph + p.pa, real = r.hs + r.as;
    if (L.total != null && real !== L.total) {
      const over = tot > L.total, pr = 1 - Phi((L.total - tot) / p.sdT);
      out.push({ k: "T", t: "Total de puntos", said: `${over ? "Más" : "Menos"} de ${r1(L.total)} (esperaba ${Math.round(tot)})`,
        real: `hicieron ${real} entre los dos`, ok: over === real > L.total, conf: over ? pr : 1 - pr });
    }
    if (L.spreadHome != null) {
      const S = +L.spreadHome, m = p.ph - p.pa, rm = r.hs - r.as;
      if (rm + S !== 0) {
        const homeCov = m + S > 0, pc = 1 - Phi((-S - m) / p.sdM);
        const side = homeCov ? h.home : h.away, line = homeCov ? S : -S;
        const fav = S <= 0 ? h.home : h.away, favLine = Math.abs(S), em = Math.abs(m), emW = m > 0 ? h.home : h.away;
        const lineTxt = `${nm(side)} ${line > 0 ? "+" : "−"}${r1(Math.abs(line))}`;
        const why = side === fav ? `esperaba que ${nm(fav)} ganara por ${r1(em)}, más que ${r1(favLine)}` : `esperaba que ${nm(emW)} ${emW === fav ? `ganara solo por ${r1(em)}, menos que ${r1(favLine)}` : `ganara por ${r1(em)}`}`;
        out.push({ k: "H", t: "Hándicap", said: `${lineTxt} (${why})`, real: `${nm(rm > 0 ? h.home : h.away)} ganó por ${Math.abs(rm)}`,
          ok: homeCov === rm + S > 0, conf: homeCov ? pc : 1 - pc });
      }
    }
    if (p.q && r.q) {
      let hit = 0, n = 0;
      for (let i = 0; i < 4; i++) {
        const pm = p.q[1][i] - p.q[0][i], rm = r.q[1][i] - r.q[0][i];
        if (rm === 0 || pm === 0) continue;
        n++; if ((pm > 0) === (rm > 0)) hit++;
      }
      if (n) out.push({ k: "Q", t: "Cuartos", said: p.q[0].map((a, i) => `${a}-${p.q[1][i]}`).join(" · "), real: `${r.q[0].map((a, i) => `${a}-${r.q[1][i]}`).join(" · ")} (atinó al ganador de ${hit} de ${n} cuartos)`, ok: hit / n > 0.5, conf: null });
    }
    if (p.top && r.top) {
      const ok = p.top.id === r.top.id;
      out.push({ k: "A", t: "Máximo anotador", said: p.top.n, real: ok ? `${r.top.n}, ${r.top.pts} pts` : `${r.top.n}, ${r.top.pts} pts`, ok, conf: null });
    }
    return out;
  }

  function finalCardHTML(h) {
    const cs = histChecks(h) || [], hit = cs.filter((c) => c.ok).length;
    const homeWon = h.res.hs > h.res.as;
    const SH = { G: "ganador", T: "total", H: "hándicap", Q: "cuartos", A: "máximo anotador" };
    const okTxt = cs.filter((c) => c.ok).map((c) => SH[c.k]);
    const verdict = hit === cs.length ? "¡La app acertó todo!" : `La app acertó ${hit} de ${cs.length}`;
    const sub = hit === 0 ? "Esta vez no se dio el pronóstico" : hit === cs.length ? "Todo el pronóstico se dio" : `Se dio: ${okTxt.join(", ")}`;
    const good = hit / Math.max(1, cs.length) >= 0.5;
    return `<section class="card fin">
      <div class="finhead"><span class="fintag">TERMINÓ</span><span>${new Date(h.utc).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" })}</span></div>
      <div class="finteams">
        <div class="ft ${homeWon ? "lost" : ""}">${photoTeam(h.away)}<b>${esc(teamName(h.away))}</b><span>${h.res.as}</span><small>esperado ${Math.round(h.pred.pa)}</small></div>
        <div class="fdash">–</div>
        <div class="ft ${homeWon ? "" : "lost"}">${photoTeam(h.home)}<b>${esc(teamName(h.home))}</b><span>${h.res.hs}</span><small>esperado ${Math.round(h.pred.ph)}</small></div>
      </div>
      <div class="finverd ${good ? "ok" : "no"}"><i>${good ? "✓" : "✕"}</i><div><b>${verdict}</b><small>${sub}</small></div></div>
      ${cs.map((c) => `<div class="fchk"><div><b>${c.t}</b><span><em>La app dijo:</em> ${esc(c.said)}</span><span><em>Pasó:</em> ${esc(c.real)}</span></div>
        <span class="fseal ${c.ok ? "ok" : "no"}">${c.ok ? "✓<br>Acertó" : "✕<br>Falló"}</span></div>`).join("")}
    </section>`;
  }

  function historyHTML() {
    const all = Object.entries(D.hist || {}).filter(([, h]) => h.res && h.pred).sort((a, b) => Date.parse(a[1].utc) - Date.parse(b[1].utc));
    const head = `<div class="hhead"><h2>Historial de aciertos</h2></div>`;
    if (!all.length) {
      return `<section class="card hist">${head}<p class="iaintro">La app guarda su pronóstico antes de cada partido y, cuando termina, revisa si se dio. Aquí vas a ver qué tanto acierta en cuanto terminen los primeros partidos guardados.</p></section>`;
    }
    const TABS = { G: "Ganador", T: "Total", H: "Hándicap", Q: "Cuartos", A: "Anotador" };
    const NAME = { G: "al ganador", T: "al total (Más o Menos)", H: "al hándicap", Q: "a la mayoría de los cuartos", A: "al máximo anotador" };
    const k = st.hTab;
    const rows = all.map(([id, h]) => ({ id, h, c: (histChecks(h) || []).find((x) => x.k === k) })).filter((x) => x.c).slice(-30);
    const n = rows.length, hits = rows.filter((x) => x.c.ok).length, pct = n ? Math.round(hits / n * 100) : 0;
    let streak = 0; for (let i = rows.length - 1; i >= 0 && rows[i].c.ok; i--) streak++;
    const l10 = rows.slice(-10), h10 = l10.filter((x) => x.c.ok).length;
    const buckets = [[0.5, 0.6, "50–60 %"], [0.6, 0.7, "60–70 %"], [0.7, 1.01, "70 % o más"]].map(([a, b, l]) => {
      const xs = rows.filter((x) => x.c.conf != null && x.c.conf >= a && x.c.conf < b), w = xs.filter((x) => x.c.ok).length;
      return { l, n: xs.length, w, p: xs.length ? Math.round(w / xs.length * 100) : null };
    });
    const sel = st.hSel && D.hist[st.hSel] && D.hist[st.hSel].res ? D.hist[st.hSel] : null;
    const recent = all.slice(-8).reverse();
    // Marcador: Predicción IA (85% mercado + 15% estadísticas) contra la línea de DraftKings sola
    const vs = (() => {
      const xs = all.map(([, h]) => h).filter((h) => h.lines && h.lines.total != null && h.lines.spreadHome != null);
      if (xs.length < 3) return "";
      const acc = { ia: [0, 0, 0], dk: [0, 0, 0] };
      xs.forEach((h) => {
        const rm = h.res.hs - h.res.as, rt = h.res.hs + h.res.as;
        const dm = -h.lines.spreadHome, dt = +h.lines.total, sm = h.pred.ph - h.pred.pa, sT = h.pred.ph + h.pred.pa;
        const im = W_CASINO * dm + (1 - W_CASINO) * sm, it = W_CASINO * dt + (1 - W_CASINO) * sT;
        acc.ia[0] += (im > 0) === (rm > 0); acc.ia[1] += Math.abs(im - rm); acc.ia[2] += Math.abs(it - rt);
        acc.dk[0] += (dm > 0) === (rm > 0); acc.dk[1] += Math.abs(dm - rm); acc.dk[2] += Math.abs(dt - rt);
      });
      const n2 = xs.length, f = (v) => (v / n2).toFixed(1);
      const better = (a, b, low) => { if (low) { a = +(a / n2).toFixed(1); b = +(b / n2).toFixed(1); } return (low ? a < b : a > b) ? "ok" : ""; };
      return `<div class="hvs"><div class="hvsh"><span></span><b>Predicción IA</b><b>DraftKings</b></div>
        <div><span>Ganador</span><b class="${better(acc.ia[0], acc.dk[0])}">${acc.ia[0]}/${n2}</b><b class="${better(acc.dk[0], acc.ia[0])}">${acc.dk[0]}/${n2}</b></div>
        <div><span>Error diferencia</span><b class="${better(acc.ia[1], acc.dk[1], 1)}">${f(acc.ia[1])}</b><b class="${better(acc.dk[1], acc.ia[1], 1)}">${f(acc.dk[1])}</b></div>
        <div><span>Error total</span><b class="${better(acc.ia[2], acc.dk[2], 1)}">${f(acc.ia[2])}</b><b class="${better(acc.dk[2], acc.ia[2], 1)}">${f(acc.dk[2])}</b></div>
        <small>${n2} partidos guardados · error = puntos de diferencia con el resultado real (menos es mejor)</small></div>`;
    })();
    return `<section class="card hist" id="histCard">${head}
      ${vs}
      <div class="htabs">${Object.keys(TABS).map((t) => `<button data-htab="${t}" aria-pressed="${t === k}">${TABS[t]}</button>`).join("")}</div>
      ${n ? `<div class="hring"><div class="ring" style="--p:${pct * 3.6}deg"><span>${pct}%</span></div>
        <div><b>La app le atinó ${NAME[k]} en ${hits} de ${n}</b><small>últimos ${n} partido${n === 1 ? "" : "s"} verificado${n === 1 ? "" : "s"}</small></div></div>
      <div class="hsq" aria-label="${hits} aciertos de ${n}">${rows.map((x) => `<i class="${x.c.ok ? "ok" : ""}" title="${esc(x.h.away + " @ " + x.h.home)}"></i>`).join("")}</div>
      <div class="hsqk"><span>← más antiguos</span><span>más recientes →</span></div>
      <div class="hmini"><div><small>Últimos ${l10.length}</small><b>${h10} de ${l10.length}</b></div><div><small>Racha actual</small><b class="${streak ? "ok" : ""}">${streak ? `${streak} seguido${streak === 1 ? "" : "s"}` : "falló el último"}</b></div></div>
      ${k !== "A" && k !== "Q" && buckets.some((b) => b.n) ? `<div class="hconf"><b>Mientras más segura está la app, más acierta</b><small>Probabilidad que daba la app · % de aciertos</small>
        ${buckets.map((b) => `<div class="hbar"><span>${b.l}</span><div><i style="width:${b.p || 0}%" class="${b.p == null ? "" : b.p >= 65 ? "ok" : b.p >= 50 ? "mid" : "low"}"></i></div><span>${b.p == null ? "—" : `<b>${b.p}%</b> ${b.w}/${b.n}`}</span></div>`).join("")}</div>` : ""}`
      : `<p class="iaintro">Todavía no hay partidos con este dato.</p>`}
      <div class="hrec"><div class="hrect">PARTIDOS RECIENTES</div>
      ${recent.map(([id, h]) => { const cs = histChecks(h) || [];
        return `<button class="hgame" data-hsel="${id}" aria-expanded="${st.hSel === id}"><span class="hgm"><b>${esc(teamName(h.away))} ${h.res.as} – ${h.res.hs} ${esc(teamName(h.home))}</b><small>${new Date(h.utc).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}</small></span>
          <span class="hchips">${cs.map((c) => `<i class="${c.ok ? "ok" : "no"}">${c.ok ? "✓" : "✕"} ${c.t.split(" ")[0] === "Máximo" ? "Anotador" : c.t.split(" ")[0]}</i>`).join("")}</span></button>
          ${st.hSel === id ? finalCardHTML(h) : ""}`; }).join("")}</div>
    </section>`;
  }

  function bindHistory(box) {
    box.querySelectorAll("[data-htab]").forEach((b) => b.addEventListener("click", () => { st.hTab = b.dataset.htab; keepScroll(renderGame); }));
    box.querySelectorAll("[data-hsel]").forEach((b) => b.addEventListener("click", () => { st.hSel = st.hSel === b.dataset.hsel ? null : b.dataset.hsel; keepScroll(renderGame); }));
  }
  const keepScroll = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };

  const LOGO = { GSW: "gs", NYK: "ny", SAS: "sa", NOP: "no", UTA: "utah", WAS: "wsh" };
  const TCOL = { ATL: "#E03A3E", BOS: "#007A33", BKN: "#777D84", CHA: "#1D8CAB", CHI: "#CE1141", CLE: "#860038", DAL: "#00538C", DEN: "#0E2240", DET: "#C8102E", GSW: "#1D428A", HOU: "#CE1141", IND: "#002D62", LAC: "#C8102E", LAL: "#552583", MEM: "#5D76A9", MIA: "#98002E", MIL: "#00471B", MIN: "#236192", NOP: "#0C2340", NYK: "#F58426", OKC: "#007AC1", ORL: "#0077C0", PHI: "#006BB6", PHX: "#E56020", POR: "#E03A3E", SAC: "#5A2D81", SAS: "#8A8D8F", TOR: "#CE1141", UTA: "#002B5C", WAS: "#E31837" };
  const tcol = (t) => TCOL[t] || "#8A97AB";
  const photoTeam = (abbr) => `<span class="tlogo"><img src="https://a.espncdn.com/i/teamlogos/nba/500/${LOGO[abbr] || String(abbr).toLowerCase()}.png" alt="" loading="lazy" onerror="this.remove()">${esc(abbr)}</span>`;

  // ---------- Props IA ----------
  // Arma un parlay con las selecciones más sólidas de los partidos de hoy.
  // Momio de cada selección: lo estimamos como lo pondría una casa. En líneas "seguras" las casas cobran
  // mucho margen: pagan ~70 % de la ganancia justa (ej. probabilidad 90 % -> justo 1.11 -> casa ~1.08).
  // En SGP (varias del mismo partido) pagan todavía menos porque saben que están relacionadas.
  const VIG = 0.035;
  const PAY = 0.70, SGP_PAY = 0.85;
  const estOdds = (p) => Math.max(1.01, 1 + (1 / p - 1) * PAY);
  function ticketOdds(pick, oddsOf = (l) => l.odds) {
    const groups = {};
    pick.forEach((l) => { const k = l.gm.home + l.gm.away; (groups[k] = groups[k] || []).push(l); });
    return Object.values(groups).reduce((t, g) => {
      const o = g.reduce((x, l) => x * oddsOf(l), 1);
      return t * (g.length > 1 ? 1 + (o - 1) * SGP_PAY : o);
    }, 1);
  }
  const MIN_LINE = { PTS: 9.5, REB: 3.5, AST: 2.5, FG3M: 1.5, PR: 14.5, PRA: 17.5 };
  let iaCache = { key: "", cand: [] };

  // Regla: un jugador no se repite en varios boletos de la misma jornada
  // (si falla, no tumba todos los boletos a la vez)
  function usedElsewhere() {
    const skipId = st.ia.view || null, ids = new Map();
    const recent = Date.now() - 10 * 36e5;
    loadB().forEach((t) => {
      if (t.id === skipId) return;
      t.legs.forEach((l) => { if (l.utc && Date.parse(l.utc) >= recent) ids.set(l.pid, t); });
    });
    return ids;
  }

  function iaCandidates(recycle) {
    const games = (D.today || []).filter((g, i) => (!st.ia.games || st.ia.games.includes(i)) && !started(g));
    const used = recycle ? new Set() : usedElsewhere();       // en "Armar mi Props IA" sí se pueden repetir jugadores
    const key = JSON.stringify([games.map((g) => g.home + g.away), st.ia.types, D.updated, D.oddsUpdated, D.liveUpdated, [...used.keys()].sort()]);
    if (iaCache.key === key) return iaCache.cand;
    const cand = [];
    const hasBook = D.odds && Object.keys(D.odds).length > 0;
    games.forEach((gm) => {
      [[gm.home, gm.away, true], [gm.away, gm.home, false]].forEach(([team, opp, home]) => {
        teamPlayers(team).forEach((p) => {
          if (used.has(p.id)) return;                                              // ya está en otro boleto de hoy
          if (inactive(p) || injOf(p.id) || p.g.length < 8) return;             // fuera, duda o sin jugar: no
          const m10 = avg(p.g.slice(-10).map((g) => g[3]));
          if (m10 < 24) return;                                                    // solo titulares con minutos fijos
          if (starterOf(p) === "no") return;                                       // confirmado que sale de banca hoy
          STATS.filter((s) => st.ia.types.includes(s.k)).forEach((sd) => {
            const base = model(p, sd, opp, home, 0.5);
            // líneas que las casas sí suelen ofrecer: ni muy bajas ni muy lejos de su promedio
            const avg10 = avg(p.g.slice(-10).map((g) => val(g, sd)));
            const minLine = Math.max(MIN_LINE[sd.k] || 1.5, Math.floor(avg10 * 0.6) + 0.5);
            const ladder = [];
            const bk = bookOf(p.id, sd.k);
            if (hasBook) {
              // solo las líneas que la casa ofrece de verdad, con su momio real
              if (!bk) return;
              const offered = (bk.alt || []).map((x) => [x[0], x[1]]);
              if (bk.main && !offered.some((x) => Math.abs(x[0] - bk.main[0]) < 0.01)) offered.push([bk.main[0], bk.main[1]]);
              offered.sort((x, y) => y[0] - x[0]).forEach(([line, o]) => {
                if (line < (MIN_LINE[sd.k] || 0.5)) return;
                const m = model(p, sd, opp, home, line);
                if (m.pOver < 0.55 || o < 1.02) return;
                const l10 = p.g.slice(-10).filter((g) => val(g, sd) > line).length;
                ladder.push({ line, p: m.pOver, odds: o, real: true, l10, proj: m.proj });
              });
              if (ladder.length) cand.push({ pl: p, team, opp, home, gm, sd, ladder });
              return;
            }
            for (let line = Math.floor(base.proj) + 0.5; line >= minLine; line -= 1) {
              const m = model(p, sd, opp, home, line);
              if (m.pOver < 0.55) continue;
              const l10 = p.g.slice(-10).filter((g) => val(g, sd) > line).length;
              ladder.push({ line, p: m.pOver, odds: estOdds(m.pOver), l10, proj: m.proj });
              if (m.pOver > 0.95) break;
            }
            if (ladder.length) cand.push({ pl: p, team, opp, home, gm, sd, ladder });
          });
        });
      });
    });
    iaCache = { key, cand };
    return cand;
  }

  function iaBuild() {
    const cand = iaCandidates();
    const T = st.ia.target, Tmax = T * 1.25;
    let rnd = st.ia.seed * 9301 + 49297;
    const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    let best = null;
    const ns = st.ia.legs ? [st.ia.legs] : [2, 3, 4, 5, 6];
    for (const n of ns) {
      const oStar = Math.pow(T, 1 / n);                                      // momio por selección para llegar al objetivo
      // para cada jugador+tipo, la línea más segura que todavía paga al menos oStar
      const legs = [];
      cand.forEach((c) => {
        if (st.ia.excl.includes(c.pl.id + c.sd.k)) return;
        const opts = c.ladder.filter((x) => x.odds >= oStar * 0.97);
        if (!opts.length) return;
        const x = opts.reduce((a, b) => (b.p > a.p ? b : a));
        const solid = x.p + 0.01 * (x.l10 - 7) + (st.ia.seed ? rand() * 0.03 : 0);
        legs.push({ ...c, ...x, solid });
      });
      legs.sort((a, b) => b.solid - a.solid);
      const pick = [], usedP = new Set(), perGame = {};
      for (const l of legs) {
        if (pick.length >= n) break;
        const gk = l.gm.home + l.gm.away;
        if (usedP.has(l.pl.id) || (perGame[gk] || 0) >= 3) continue;
        pick.push(l); usedP.add(l.pl.id); perGame[gk] = (perGame[gk] || 0) + 1;
      }
      if (pick.length < n) continue;
      // ajuste fino: si el total no llega al objetivo, sube la línea de la selección más segura
      let odds = ticketOdds(pick);
      for (let k = 0; k < 6 && odds < T; k++) {
        const i = pick.reduce((bi, l, j) => (l.p > pick[bi].p ? j : bi), 0);
        const up = pick[i].ladder.filter((x) => x.odds > pick[i].odds).sort((x, y) => x.odds - y.odds)[0];
        if (!up) break;
        pick[i] = { ...pick[i], ...up };
        odds = ticketOdds(pick);
      }
      // y al revés: si se pasó del objetivo, baja líneas (más seguras) mientras el total siga llegando
      for (let k = 0; k < 20; k++) {
        let mv = null;
        pick.forEach((l, j) => {
          l.ladder.filter((x) => x.p > l.p).forEach((x) => {
            const o2 = ticketOdds(pick.map((y, jj) => (jj === j ? { ...y, odds: x.odds } : y)));
            if (o2 >= T * 0.985 && (!mv || x.p / l.p > mv.gain)) mv = { j, x, gain: x.p / l.p };
          });
        });
        if (!mv) break;
        pick[mv.j] = { ...pick[mv.j], ...mv.x };
        odds = ticketOdds(pick);
      }
      if (odds < T * 0.97 || odds > Tmax) continue;
      const prob = pick.reduce((t, l) => t * l.p, 1);
      if (!best || prob > best.prob) best = { n, pick, odds, prob };
    }
    return best;
  }

  // ---------- Mis boletos (se guardan en este navegador) ----------
  const BKEY = "propsnba_boletos";
  const liveBox = {};
  const gidOf = (l) => l.gid || ((D.today || []).find((g) => g.home === l.home && g.away === l.away) || {}).id;
  const loadB = () => { try { return JSON.parse(localStorage.getItem(BKEY) || "[]") || []; } catch (e) { return []; } };
  const saveB = (list) => { try { localStorage.setItem(BKEY, JSON.stringify(list.slice(0, 400))); return true; } catch (e) { return false; } };
  const ymdET = (iso) => { const t = new Date(new Date(iso).getTime() - 5 * 36e5); return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(); };
  const ymdNear = (a, b) => Math.abs(Date.UTC(a / 1e4 | 0, (a / 100 | 0) % 100 - 1, a % 100) - Date.UTC(b / 1e4 | 0, (b / 100 | 0) % 100 - 1, b % 100)) <= 864e5;
  // Resultado de una selección: win | loss | void | pend
  function legResult(l) {
    const p = byId.get(l.pid), sd = STATS.find((s) => s.k === l.k);
    if (!sd) return { s: "pend" };
    const u = l.side === "u";
    const opp = l.team === l.home ? l.away : l.home;
    const day = ymdET(l.utc);
    const g = p && p.g.find((x) => x[1] === opp && ymdNear(x[0], day));
    if (g && g[3] > 0) { const v = val(g, sd); return { s: (u ? v < l.line : v > l.line) ? "win" : "loss", v }; }
    // ¿El partido ya terminó? (algún compañero tiene ese partido en sus datos)
    const done = (byTeam.get(l.team) || []).some((x) => x.g.some((y) => y[1] === opp && ymdNear(y[0], day)));
    if (done || (g && g[3] === 0)) return { s: "void" };
    // Marcador en vivo / final directo de ESPN (si la actualización de datos aún no llega)
    const lb = liveBox[gidOf(l)];
    if (lb) {
      const ps = lb.ps[l.pid];
      if (ps && ps[3] > 0) {
        const v = val(ps, sd);
        if (u) {                                   // "Menos de": pierde en cuanto la pasa; gana al terminar debajo
          if (v > l.line) return { s: "loss", v };
          return lb.done ? { s: "win", v } : { s: "live", v };
        }
        if (v > l.line) return { s: "win", v, live: !lb.done };
        return lb.done ? { s: "loss", v } : { s: "live", v };
      }
      if (lb.done) return { s: "void" };
      if (lb.state === "in") return { s: "live", v: 0 };
    }
    if (l.utc && Date.parse(l.utc) <= Date.now()) return { s: "live", v: null };
    return { s: "pend" };
  }
  function ticketResult(t) {
    const rs = t.legs.map(legResult);
    const s = rs.some((r) => r.s === "loss") ? "loss" : rs.some((r) => r.s === "live") ? "live" : rs.some((r) => r.s === "pend") ? (t.legs.some((l) => l.utc && Date.parse(l.utc) <= Date.now()) ? "live" : "pend") : rs.every((r) => r.s === "void") ? "void" : "win";
    return { s, rs };
  }
  // Imagen del boleto para compartir (canvas → PNG → menú de compartir del celular o descarga en PC)
  async function shareTicket(t, btn) {
    const old = btn.innerHTML; btn.disabled = true; btn.textContent = "Creando imagen…";
    try {
      const r = ticketResult(t), S = 2, Wd = 360, rowH = 54, n = t.legs.length;
      const H = 70 + 92 + 10 + n * rowH + 14 + 42;
      const PAD = 12; const cv = document.createElement("canvas"); cv.width = (Wd + PAD * 2) * S; cv.height = (H + PAD * 2) * S;
      const c = cv.getContext("2d"); c.scale(S, S); c.fillStyle = "#0B0F17"; c.fillRect(0, 0, Wd + PAD * 2, H + PAD * 2); c.translate(PAD, PAD);
      await (document.fonts && document.fonts.ready);
      const F = (w, z, f) => `${w} ${z}px ${f === "d" ? "'Space Grotesk'," : ""} Inter, system-ui, sans-serif`;
      const rr = (x, y, w, h, rad) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, rad) : c.rect(x, y, w, h); };
      const ST = { win: ["GANADO", "#4ADE80", "#0B0F17", "#4ADE80"], loss: ["PERDIDO", "#FF6B81", "#0B0F17", "#FF6B81"], live: ["EN JUEGO", "#3A2E0A", "#F5B800", "#263042"], pend: ["PENDIENTE", "#1E2735", "#C3CCDA", "#263042"], void: ["ANULADO", "#1E2735", "#C3CCDA", "#263042"] }[r.s] || ["", "#1E2735", "#C3CCDA", "#263042"];
      // fondo
      const bgc = r.s === "win" ? "#123222" : r.s === "loss" ? "#33141B" : "#1A2232";
      const gr = c.createLinearGradient(0, 0, Wd * 0.6, H); gr.addColorStop(0, bgc); gr.addColorStop(0.7, "#0B0F17"); gr.addColorStop(1, "#0B0F17");
      rr(0, 0, Wd, H, 20); c.fillStyle = gr; c.fill();
      c.save(); rr(0, 0, Wd, H, 20); c.clip();
      // cabecera
      rr(18, 20, 32, 32, 8); c.fillStyle = "#FF8A3D"; c.fill();
      c.font = "18px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("🏀", 34, 37);
      c.textAlign = "left"; c.fillStyle = "#E8EDF5"; c.font = F(700, 17, "d"); c.fillText("Props NBA", 60, 37);
      const dd = new Date(t.saved || Date.now()).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " ");
      c.textAlign = "right"; c.fillStyle = "#8A97AB"; c.font = F(500, 12); c.fillText(dd.charAt(0).toUpperCase() + dd.slice(1), Wd - 18, 37);
      // cuota total
      rr(18, 70, Wd - 36, 82, 14); c.fillStyle = "#0F151F"; c.fill();
      c.textAlign = "left"; c.fillStyle = "#8A97AB"; c.font = F(600, 11); c.fillText("CUOTA TOTAL", 32, 92);
      c.fillStyle = r.s === "win" ? "#4ADE80" : "#E8EDF5"; c.font = F(700, 34, "d"); c.fillText(fmtDec(t.total), 32, 124);
      const done = r.rs.filter((x) => x.s === "win" && !x.live).length + r.rs.filter((x) => x.s === "win" && x.live).length;
      const tag = `${r.s === "win" ? "✓ " : r.s === "loss" ? "✕ " : ""}${ST[0]} · ${done}/${n}`;
      c.font = F(800, 12); const tw = c.measureText(tag).width + 20;
      rr(Wd - 32 - tw, 88, tw, 26, 8); c.fillStyle = ST[1]; c.fill();
      c.fillStyle = ST[2]; c.textAlign = "center"; c.fillText(tag, Wd - 32 - tw / 2, 101);
      c.fillStyle = "#8A97AB"; c.font = F(500, 11); c.textAlign = "right"; c.fillText(`${n} selecciones`, Wd - 32, 132);
      // logos
      const logo = (abbr) => new Promise((ok) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => ok(im); im.onerror = () => ok(null); im.src = `https://a.espncdn.com/i/teamlogos/nba/500/${LOGO[abbr] || String(abbr).toLowerCase()}.png`; setTimeout(() => ok(null), 4000); });
      const teams = t.legs.map((l) => l.team || (byId.get(l.pid) || {}).t || "");
      const imgs = await Promise.all(teams.map((x) => (x ? logo(x) : null)));
      const shortN = (nm) => { const w = nm.split(" "); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : nm; };
      const LC = { win: ["#4ADE80", "✓"], loss: ["#FF6B81", "✕"], live: ["#F5B800", "▸"], pend: ["#3A4557", "•"], void: ["#3A4557", "–"] };
      t.legs.forEach((l, i) => {
        const y = 162 + i * rowH, x = r.rs[i], lc = LC[x.s] || LC.pend;
        c.strokeStyle = "#1E2735"; c.lineWidth = 1; c.beginPath(); c.moveTo(18, y); c.lineTo(Wd - 18, y); c.stroke();
        const cy = y + rowH / 2;
        c.beginPath(); c.arc(29, cy, 11, 0, 7); c.fillStyle = lc[0]; c.fill();
        c.fillStyle = "#0B0F17"; c.font = F(800, 11); c.textAlign = "center"; c.fillText(lc[1], 29, cy + 1);
        c.beginPath(); c.arc(58, cy, 12, 0, 7); c.fillStyle = TCOL[teams[i]] || "#222C3B"; c.fill();
        if (imgs[i]) { c.save(); c.beginPath(); c.arc(58, cy, 12, 0, 7); c.fillStyle = "#1A2232"; c.fill(); c.clip(); c.drawImage(imgs[i], 46, cy - 12, 24, 24); c.restore(); }
        else { c.fillStyle = "#fff"; c.font = F(700, 7); c.fillText(teams[i], 58, cy + 1); }
        c.textAlign = "left"; c.fillStyle = "#E8EDF5"; c.font = F(700, 14); c.fillText(shortN(l.n), 80, cy - 8);
        c.fillStyle = "#8A97AB"; c.font = F(500, 12);
        c.fillText(`${l.side === "u" ? "Menos" : "Más"} de ${r1(l.line)} ${(STATS.find((q) => q.k === l.k) || {}).unit || ""}`, 80, cy + 10);
        const rt = x.s === "win" && x.live ? `Lleva ${r1(x.v)}` : x.s === "win" || x.s === "loss" ? `Hizo ${r1(x.v)}` : x.s === "void" ? "No jugó" : x.s === "live" ? (x.v != null ? `Lleva ${r1(x.v)}` : "En juego") : `${l.away} @ ${l.home}`;
        c.textAlign = "right"; c.fillStyle = x.s === "win" ? "#4ADE80" : x.s === "loss" ? "#FF6B81" : x.s === "live" ? "#F5B800" : "#8A97AB"; c.font = F(700, 13); c.fillText(rt, Wd - 18, cy);
      });
      // pie
      c.fillStyle = "#0F151F"; c.fillRect(0, H - 40, Wd, 40);
      c.fillStyle = "#8A97AB"; c.font = F(500, 11); c.textAlign = "center"; c.fillText("Análisis con estadísticas + Líneas DraftKings", Wd / 2, H - 20);
      c.restore();
      rr(0.75, 0.75, Wd - 1.5, H - 1.5, 20); c.lineWidth = 1.5; c.strokeStyle = ST[3]; c.stroke();   // borde al final, completo
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      const file = new File([blob], `boleto-${t.id}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "Mi boleto · Props NBA" }); } catch (e) { /* cancelado */ }
      } else {
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch (e) { alert("No se pudo crear la imagen del boleto."); }
    btn.disabled = false; btn.innerHTML = old;
  }
  function boletosHTML() {
    const all = loadB();
    if (!all.length) return "";
    const LBL = { win: "Ganado", loss: "Perdido", pend: "Pendiente", void: "Anulado", live: "En juego" };
    const LEG = { win: "✓", loss: "✕", pend: "•", void: "–", live: "▸" };
    const shortN = (n) => { const w = n.split(" "); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : n; };
    const today = dayKey(Date.now());
    const mode = st.ia.bMode || "hoy";
    const sel = mode === "hoy" ? today : (st.ia.bDay || today);
    const byDay = new Map();
    all.forEach((t) => { const k = ticketDay(t); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(t); });
    const dayStatus = (k) => {
      const rs = (byDay.get(k) || []).map((t) => ticketResult(t).s);
      if (!rs.length) return "";
      if (rs.some((x) => x === "live" || x === "pend")) return "live";
      return rs.some((x) => x === "win") ? "win" : rs.every((x) => x === "void") ? "void" : "loss";
    };
    const list = (byDay.get(sel) || []).slice().sort((x, y) => (x.saved < y.saved ? 1 : -1));
    const res = list.map((t) => ({ t, r: ticketResult(t) }));
    const fmtDay = (k) => { const d = new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100); let x = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" }).replace(".", "").replace(",", "").replace(/ de /g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };
    const todayTxt = (() => { const d = new Date(); return d.toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " "); })();

    let cal = "";
    if (mode === "cal") {
      const ym = st.ia.calM || Math.floor(sel / 100);
      const y = Math.floor(ym / 100), mo = ym % 100;
      const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
      const lead = (first.getDay() + 6) % 7;
      let mName = first.toLocaleDateString("es-MX", { month: "long", year: "numeric" }).replace(" de ", " ");
      mName = mName.charAt(0).toUpperCase() + mName.slice(1);
      const cells = [];
      for (let i = 0; i < lead; i++) cells.push(`<span></span>`);
      for (let d = 1; d <= days; d++) {
        const k = ym * 100 + d, stt = dayStatus(k);
        const cls = [k === sel ? "on" : "", k === today ? "today" : "", k > today ? "fut" : ""].join(" ");
        cells.push(stt ? `<button class="${cls}" data-bday="${k}" aria-pressed="${k === sel}" aria-label="${fmtDay(k)}: ${(byDay.get(k) || []).length} boletos">${d}<i class="${stt}"></i></button>` : `<span class="${cls}">${d}<i></i></span>`);
      }
      cal = `<div class="cal">
        <div class="calh"><button id="calPrev" aria-label="Mes anterior">‹</button><b>${esc(mName)}</b><button id="calNext" aria-label="Mes siguiente">›</button></div>
        <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div>
        <div class="call"><span><i class="win"></i>Ganado</span><span><i class="loss"></i>Perdido</span><span><i class="live"></i>En juego</span></div>
      </div>`;
    }
    const won = res.filter((x) => x.r.s === "win").length, live = res.filter((x) => x.r.s === "live" || x.r.s === "pend").length;
    return `<section class="card" id="misBoletos">
      <h2>Mis boletos</h2>
      <div class="bmode" role="group" aria-label="Ver boletos">
        <button data-bm="hoy" aria-pressed="${mode === "hoy"}">Hoy · ${esc(todayTxt)}</button>
        <button data-bm="cal" aria-pressed="${mode === "cal"}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Calendario</button>
      </div>
      ${cal}
      <div class="bday"><b>${mode === "hoy" ? "Hoy" : esc(fmtDay(sel))}</b><span>${list.length ? `${list.length} boleto${list.length === 1 ? "" : "s"} · ${won} ganado${won === 1 ? "" : "s"}${live ? ` · ${live} en juego` : ""}` : "sin boletos"}</span></div>
      ${res.length ? res.map(({ t, r }) => `<div class="bol ${r.s}">
        <div class="bt"><span class="bst">${LBL[r.s]}</span><span class="bd">${t.legs.length} selecciones</span><b>${fmtDec(t.total)}</b></div>
        <ul>${t.legs.map((l, i) => { const x = r.rs[i]; return `<li class="${x.s}"><i>${LEG[x.s]}</i><span><b>${esc(shortN(l.n))}</b> ${l.side === "u" ? "menos" : "más"} de ${r1(l.line)} ${esc((STATS.find((q) => q.k === l.k) || {}).unit || "")}</span><em>${x.s === "win" && x.live ? `lleva ${r1(x.v)}` : x.s === "win" || x.s === "loss" ? `hizo ${r1(x.v)}` : x.s === "void" ? "no jugó" : x.s === "live" ? (x.v != null ? `lleva ${r1(x.v)}` : "en juego") : esc(l.away) + " @ " + esc(l.home)}</em></li>`; }).join("")}</ul>
        <div class="bact"><button class="bopen" data-bopen="${t.id}">${t.legs.some((l) => l.utc && Date.parse(l.utc) <= Date.now()) ? "Ver boleto" : "Abrir boleto"}</button><button class="bshare" data-bshare="${t.id}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>Compartir</button><button class="bdel" data-bdel="${t.id}">Borrar</button></div>
      </div>`).join("") : `<div class="empty">${mode === "hoy" ? "Todavía no guardas boletos hoy." : "No guardaste boletos ese día."}</div>`}
      ${info(`"Más de": ✓ al pasar su línea, ✕ si su partido termina sin llegar. "Menos de": ✕ en cuanto pasa la línea, ✓ si termina debajo. Con una ✕ el boleto queda perdido. Se guardan solo en este navegador.`, "¿Cómo se marcan?")}
    </section>`;
  }

  const swapPanel = (forKey, label) => `<div class="swp">
              <label for="swpIn">${label}</label>
              <input id="swpIn" data-for="${forKey}" autocomplete="off" placeholder="Ej. Jokic, Doncic, Brunson…">
              <div class="chips">${STATS.filter((s) => s.k !== "SB").map((s) => `<button class="chip" data-swk="${s.k}" aria-pressed="${st.ia.swapK === s.k}">${s.label}</button>`).join("")}</div>
              <div class="swr" id="swpRes"><div class="note">Elige el tipo de apuesta y escribe el nombre. Solo jugadores de los partidos de hoy que no han empezado.</div></div>
            </div>`;
  // Cuotas con valor: donde las estadísticas dan más probabilidad que la que paga el momio
  function valueList() {
    const games = (D.today || []).filter((g, i) => (!st.ia.vGames || st.ia.vGames.includes(i)) && !started(g));
    const used = usedElsewhere(), out = [];
    games.forEach((gm) => {
      [[gm.home, gm.away, true], [gm.away, gm.home, false]].forEach(([team, opp, home]) => {
        teamPlayers(team).forEach((p) => {
          if (used.has(p.id) || inactive(p) || isOut(p) || starterOf(p) === "no") return;
          if (avg(p.g.slice(-10).map((x) => x[3])) < 24) return;              // solo jugadores con minutos fijos
          st.ia.types.forEach((k) => {
            const sd = STATS.find((s) => s.k === k), b = bookOf(p.id, k);
            if (!sd || !b || !b.main) return;
            const [line, o, u] = b.main;
            if (!o || !u || o < 1.3 || u < 1.3) return;
            if (MIN_LINE[k] && line < MIN_LINE[k]) return;                          // nada de líneas mínimas tipo "1.5 asistencias"
            const m = model(p, sd, opp, home, line), po = m.pOver;
            const fo = (1 / o) / (1 / o + 1 / u);
            [["over", po, fo, o], ["under", 1 - po, 1 - fo, u]].forEach(([side, pr, fair, odd]) => {
              const edge = pr - fair, ev = pr * odd - 1;
              // pr ya mezcla 65 % casino: +3 puntos aquí = las estadísticas se separan ~9 puntos del casino
              if (odd < 1.7 || pr < 0.5 || edge < 0.03 || ev < 0.02) return;   // cuota mínima 1.70
              const why = [];
              if (m.fDef > 1.04 && side === "over") why.push(`${teamName(opp)} permite ${Math.round((m.fDef - 1) * 100)} % más`);
              if (m.fDef < 0.96 && side === "under") why.push(`${teamName(opp)} permite ${Math.round((1 - m.fDef) * 100)} % menos`);
              if (starterOf(p) === "yes") why.push("titular confirmado");
              const mins = avg(p.g.slice(-10).map((x) => x[3]));
              if (m.expMin > mins + 2 && side === "over") why.push(`más minutos esperados (${Math.round(m.expMin)})`);
              out.push({ p, sd, gm, opp, home, line, side, pr, fair, odd, edge, ev, proj: m.proj, why });
            });
          });
        });
      });
    });
    // La más probable primero; las de diferencia sospechosa (posible noticia) al final
    out.sort((x, y) => (x.edge >= 0.08) - (y.edge >= 0.08) || y.pr - x.pr);
    const seen = new Set();
    return out.filter((x) => (seen.has(x.p.id) ? false : seen.add(x.p.id)));
  }
  // Menú desplegable de partidos (Props IA y Cuotas con valor usan la misma selección)
  function gamePicker(id) {
    const today = D.today || [];
    const open = id === "v" ? st.ia.vgOpen : st.ia.gOpen;
    const sel = id === "v" ? st.ia.vGames : st.ia.games, attr = id === "v" ? "data-vg" : "data-iag";
    const tm = (g) => (g.utc ? new Date(g.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "");
    const one = sel && sel.length === 1 ? today[sel[0]] : null;
    const opts = [`<button class="game${!sel ? " on" : ""}" ${attr}="all" aria-pressed="${!sel}"><span class="m">Todos los partidos</span><span class="t">${today.filter((g) => !started(g)).length} juegos</span></button>`]
      .concat(today.map((g, i) => `<button class="game${one === g ? " on" : ""}" ${attr}="${i}" aria-pressed="${one === g}"${started(g) ? " disabled" : ""}><span class="m">${esc(teamName(g.away))} @ ${esc(teamName(g.home))}</span><span class="t">${started(g) ? "ya empezó" : tm(g)}</span></button>`));
    return `<button class="gsel" data-gsel="${id}" aria-expanded="${!!open}" aria-controls="${id}GList"><span class="m">${one ? `${esc(teamName(one.away))} @ ${esc(teamName(one.home))}` : "Todos los partidos"}</span><span class="t">${one ? tm(one) : ""}</span><i aria-hidden="true">▾</i></button>
        <div class="games" id="${id}GList"${open ? "" : " hidden"}>${opts.join("")}</div>`;
  }
  function valueHTML() {
    if (!st.ia.vGo) {
      return `<section class="card vcard" id="iaValCard">
      <div class="tview man"><span>🔍 Cuotas con valor</span><span class="tvb"><button class="linkbtn" id="valBack">← Volver</button></span></div>
      <div class="sub">Partidos</div>
      ${gamePicker("v")}
      <button class="iabtn val" id="valGo">🔍 Buscar</button>
      <p class="iaintro">Elige un partido o todos y presiona <b>Buscar</b>. Te muestra la selección <b>más probable</b> donde el casino paga más de lo que debería, con cuotas de <b>1.70 o más</b>.</p>
    </section>`;
    }
    const all = valueList();
    const idx = all.length ? (st.ia.vIdx || 0) % all.length : 0;
    const xs = all.length ? [all[idx]] : [];
    const body = xs.length ? xs.map((x) => { const i = idx; return `<div class="vrow">
        <div class="vtop">${photo(x.p.id, x.p.n, "ph")}<div class="vname"><b>${esc(x.p.n)}</b><small>${esc(x.p.t)} ${x.home ? "vs" : "@"} ${esc(x.opp)} · ${new Date(x.gm.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</small></div><span class="vodd">${fmtDec(x.odd)}</span></div>
        <div class="vbet">${x.side === "over" ? "Más" : "Menos"} de ${r1(x.line)} ${esc(x.sd.unit)} <span>· esperamos ${r1(x.proj)}</span></div>
        <div class="vcmp"><span>Estadísticas</span><div><i class="cs" style="width:${Math.round(x.pr * 100)}%"></i></div><b>${Math.round(x.pr * 100)}%</b>
          <span>Según el momio</span><div><i class="bk" style="width:${Math.round(x.fair * 100)}%"></i></div><b>${Math.round(x.fair * 100)}%</b></div>
        <div class="vedge">Ventaja de <b>+${Math.round(x.edge * 100)} puntos</b> · ganancia esperada <b style="white-space:nowrap">+${Math.round(x.ev * 100)} %</b></div>
        <div class="vhits"><small>Veces que ${x.side === "over" ? "pasó" : "quedó debajo de"} la línea de ${r1(x.line)}:</small><div class="hits">${[5, 10, 15, 20].map((k) => { const gs = x.p.g.slice(-k); const h = gs.filter((g) => (x.side === "over" ? val(g, x.sd) > x.line : val(g, x.sd) < x.line)).length; const avgK = avg(gs.map((g) => val(g, x.sd))); return `<span class="${gs.length && h / gs.length >= 0.7 ? "hi" : gs.length && h / gs.length >= 0.5 ? "md" : "lo"}"><small>Últ. ${k}</small><b>${h}/${gs.length}</b><small>prom. ${r1(avgK)}</small></span>`; }).join("")}</div></div>
        ${x.why.length ? `<div class="vwhy">${x.why.map((w) => `<i>${esc(w)}</i>`).join("")}</div>` : ""}
        ${x.edge >= 0.08 ? `<div class="alert dtd"><b>⚠️ Diferencia muy grande.</b> Cuando el casino se aleja tanto de las estadísticas, muchas veces sabe algo que la app todavía no tiene (minutos limitados, lesión, descanso). Revisa las noticias del jugador antes de apostar.</div>` : ""}
        <button class="tx vadd" data-vadd="${i}">＋ Agregar a Mi Props IA</button>
      </div>`; }).join("") : `<p class="iaintro">Ahora mismo no encontré cuotas con valor claro en ${st.ia.vGames ? "este partido" : "los partidos de hoy"} con los tipos de apuesta que elegiste. Prueba con más tipos de apuesta o vuelve más tarde: las líneas se mueven, sobre todo cuando salen lesiones.</p>`;
    st.ia.vals = all;
    return `<section class="card vcard" id="iaValCard">
      <div class="tview man"><span>🔍 Cuotas con valor</span><span class="tvb"><button class="linkbtn" id="valBack">← Volver</button></span></div>
      <div class="sub">Partidos</div>
      ${gamePicker("v")}
      ${all.length > 1 ? `<button class="iabtn alt" id="valNext">🔍 Buscar otra (${idx + 1} de ${all.length})</button>` : all.length === 1 ? `<button class="iabtn alt" disabled>Es la única opción (1 de 1)</button>` : `<button class="iabtn val" id="valGo">🔍 Buscar de nuevo</button>`}
      <p class="iaintro">La selección <b>más probable</b> donde, según las estadísticas, <b>el casino paga más de lo que debería</b>: la probabilidad de las estadísticas es claramente mayor que la que marca el momio de ${esc(String(D.oddsBook || "la casa").replace(/^Draft Kings$/i, "DraftKings"))}. Solo cuotas de <b>1.70 o más</b>.</p>
      ${body}
      ${info("Una cuota con valor no es una apuesta segura: significa que, a la larga, ese momio paga más de lo que vale. Usa las líneas principales del casino y no repite jugadores de tus otros boletos.", "¿Qué es una cuota con valor?")}
    </section>`;
  }

  // Armar mi Props IA: selecciones elegidas por el usuario
  function manualBest() {
    const pick = st.ia.mlegs.map((m) => { const pl = byId.get(m.pid); return pl ? legFor(pl, m.k, m.line, m.side) : null; }).filter(Boolean);
    return pick.length ? { n: pick.length, pick, odds: 0, prob: 0 } : null;
  }
  const started = (gm) => !!(gm && gm.utc && Date.parse(gm.utc) <= Date.now());
  // Cambiar jugador de una selección: arma la selección nueva con el jugador y el tipo elegidos
  function legFor(pl, k, line, side) {
    const sd = STATS.find((s) => s.k === k), g = gameOf(pl.t);
    if (!sd || !g) return null;
    const home = g.home === pl.t, opp = home ? g.away : g.home;
    if (line == null) {
      const b = bookOf(pl.id, k);
      line = b && b.main ? b.main[0] : Math.max(0.5, Math.floor(avg(pl.g.slice(-10).map((x) => val(x, sd)))) - 0.5);
    }
    const m = model(pl, sd, opp, home, line), bo = bookAt(pl.id, k, line), u = side === "u";
    const p = u ? 1 - m.pOver : m.pOver, bk = bo && (u ? bo.under : bo.over);
    return { pl, sd, line, side: u ? "u" : "o", p, proj: m.proj, odds: bk || estOdds(p), real: !!bk,
      team: pl.t, gm: { home: g.home, away: g.away, utc: g.utc }, opp, home, swapped: true };
  }
  function applySwaps(pick) {
    return pick.map((l) => {
      for (let i = 0; i < 6; i++) {
        const s = st.ia.swap[l.pl.id + l.sd.k];
        if (!s) break;
        const pl = byId.get(s.pid), nl = pl && legFor(pl, s.k);
        if (!nl) break;
        l = nl;
      }
      return l;
    });
  }
  const swapMatches = (q, skip) => {
    const n = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const qq = n(q.trim());
    if (qq.length < 2) return [];
    const teams = new Set((D.today || []).filter((g) => !started(g)).flatMap((g) => [g.home, g.away]));
    const used = st.ia.manual && !st.ia.view ? new Set() : usedElsewhere();
    return D.players.filter((p) => teams.has(p.t) && !skip.has(p.id) && !used.has(p.id) && !inactive(p) && !isOut(p) && n(p.n).includes(qq)).slice(0, 6);
  };

  // Abrir un boleto guardado para revisarlo con los datos de ahora
  function savedBest(t) {
    const pick = t.legs.map((l) => {
      const pl = byId.get(l.pid), sd = STATS.find((s) => s.k === l.k);
      if (!pl || !sd) return null;
      const home = l.team === l.home, opp = home ? l.away : l.home;
      const m = model(pl, sd, opp, home, l.line), p = l.side === "u" ? 1 - m.pOver : m.pOver;
      return { pl, sd, line: l.line, side: l.side === "u" ? "u" : "o", p, proj: m.proj, odds: l.odds || estOdds(p), real: false,
        team: l.team, gm: { home: l.home, away: l.away, utc: l.utc }, opp, home, res: legResult(l) };
    }).filter(Boolean);
    return pick.length ? { n: pick.length, pick, odds: 0, prob: 0, saved: t } : null;
  }

  // ---------- Odds: movimiento de líneas de los principales anotadores ----------
  // Lectura del movimiento de una línea de jugador [[t, línea, cuotaMás, cuotaMenos], ...]
  // Medido el 21 dic: lo que más acierta es hacia dónde se movió la LÍNEA (1 pt o más: 67%);
  // la cuota sola casi no dice nada, y cuando contradice a la línea, la línea manda.
  function oddsRead(seq) {
    const a = seq[0], b = seq[seq.length - 1], dL = b[1] - a[1];
    let oddsSide = null;
    if (a[2] != null && a[3] != null && b[2] != null && b[3] != null && (Math.abs(b[2] - a[2]) >= 0.03 || Math.abs(b[3] - a[3]) >= 0.03)) {
      if (b[3] < a[3] && b[2] >= a[2]) oddsSide = "u"; else if (b[2] < a[2] && b[3] >= a[3]) oddsSide = "o";
    }
    const lineSide = dL > 0 ? "o" : dL < 0 ? "u" : null;
    const side = lineSide || oddsSide;
    const force = !side ? "none" : lineSide && Math.abs(dL) >= 1 ? "strong" : lineSide ? "mid" : "weak";
    return { side, force, lineSide, oddsSide, dL };
  }
  // Odds · días pasados (calendario): movimiento de las líneas de puntos y si acertó el dinero
  function renderOddsPast() {
    const box = $("#gview");
    const all = Object.entries(D.hist || {}).filter(([, h]) => h && h.res && h.date);
    const byDay = new Map();
    all.forEach(([gid, h]) => { if (!byDay.has(h.date)) byDay.set(h.date, []); byDay.get(h.date).push([gid, h]); });
    const days = [...byDay.keys()].sort();
    const fmtDay = (k) => { const d = new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100); let x = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" }).replace(".", "").replace(",", "").replace(/ de /g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };
    if (!days.length) { box.innerHTML = `<section class="card"><h2>Calendario</h2><p class="note">Aún no hay partidos terminados guardados.</p></section>`; return; }
    const sel = st.oDay && byDay.has(st.oDay) ? st.oDay : days[days.length - 1];
    const arc = pastArc[sel];
    if (arc === undefined) { box.innerHTML = `<p class="note">Cargando…</p>`; loadDay(sel).then(() => { if (st.tab === "odds" && st.oMode === "cal") renderOddsPast(); }); return; }
    // ¿acertó el lado al que entró el dinero? (misma regla que la pestaña Odds)
    const money = (seq) => oddsRead(seq).side;
    const read = (a) => { let ok = 0, n = 0; if (!a || !a.p) return null;
      // los 4 de cada equipo con la línea más alta, igual que en la vista del partido
      const rows = Object.entries(a.p).map(([pid, seq]) => ({ pid, seq, t: (a.team || {})[pid] })).filter((r) => r.seq.length);
      [a.away, a.home].forEach((t) => rows.filter((r) => r.t === t).sort((x, y) => y.seq[y.seq.length - 1][1] - x.seq[x.seq.length - 1][1]).slice(0, 4).forEach((r) => {
        const m = money(r.seq), x = a.ps && a.ps[r.pid], L = r.seq[r.seq.length - 1][1];
        if (!m || !x || !(x[0] > 0) || x[1] === L) return; n++; if ((x[1] > L ? "o" : "u") === m) ok++; }));
      return n ? [ok, n] : null; };
    if (st.oGid && arc && arc[st.oGid]) {
      const a = arc[st.oGid];
      renderOdds({ g: { id: st.oGid, home: a.home, away: a.away, utc: a.utc, done: true }, p: a.p, ps: a.ps, team: a.team, dayTxt: fmtDay(sel) });
      return;
    }
    const ym = st.ocM || Math.floor(sel / 100), y = Math.floor(ym / 100), mo = ym % 100;
    const first = new Date(y, mo - 1, 1), nd = new Date(y, mo, 0).getDate(), lead = (first.getDay() + 6) % 7;
    let mName = first.toLocaleDateString("es-MX", { month: "long", year: "numeric" }).replace(" de ", " "); mName = mName.charAt(0).toUpperCase() + mName.slice(1);
    const cells = []; for (let i = 0; i < lead; i++) cells.push(`<span></span>`);
    for (let d = 1; d <= nd; d++) { const k = ym * 100 + d; cells.push(byDay.has(k) ? `<button class="${k === sel ? "on" : ""}" data-oday="${k}" aria-pressed="${k === sel}" aria-label="${fmtDay(k)}">${d}<i class="void"></i></button>` : `<span>${d}<i></i></span>`); }
    const list = (byDay.get(sel) || []).slice().sort((x, z) => Date.parse(x[1].utc) - Date.parse(z[1].utc));
    let tok = 0, tn = 0;
    const items = list.map(([gid, h]) => { const a = arc && arc[gid], rr = a && a.p ? read({ ...a }) : null; if (rr) { tok += rr[0]; tn += rr[1]; }
      return `<button class="pgm" data-ogid="${gid}"${a && a.p ? "" : " disabled"}>
        <div class="pgt"><div>${photoTeam(h.away)}<b>${esc(teamName(h.away))}</b><em class="${h.res.as > h.res.hs ? "w" : ""}">${h.res.as}</em></div><div>${photoTeam(h.home)}<b>${esc(teamName(h.home))}</b><em class="${h.res.hs > h.res.as ? "w" : ""}">${h.res.hs}</em></div></div>
        <div class="pgs">${rr ? `<b class="${rr[0] / rr[1] >= 0.5 ? "up" : "dn"}">${rr[0]}/${rr[1]}</b><small>acertó la lectura</small>` : `<small>${a && a.p ? "sin movimiento" : "sin datos"}</small>`}</div><i aria-hidden="true">›</i></button>`; }).join("");
    box.innerHTML = `<section class="card"><div class="cal">
        <div class="calh"><button id="oPrev" aria-label="Mes anterior">‹</button><b>${esc(mName)}</b><button id="oNext" aria-label="Mes siguiente">›</button></div>
        <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div></div></section>
      <div class="pdh"><b>${esc(fmtDay(sel))}</b><span>${tn ? `la lectura acertó <b class="${tok / tn >= 0.5 ? "up" : "dn"}">${tok}/${tn}</b> (${Math.round((tok / tn) * 100)}%)` : arc ? "" : "sin datos guardados ese día"}</span></div>
      <div class="plist2">${items}</div>`;
    box.querySelectorAll("[data-oday]").forEach((b) => b.addEventListener("click", () => { st.oDay = +b.dataset.oday; keepScroll(renderOddsPast); }));
    box.querySelectorAll("[data-ogid]").forEach((b) => b.addEventListener("click", () => { st.oGid = b.dataset.ogid; renderOddsPast(); window.scrollTo({ top: 0 }); }));
    const cm = (dx) => { let yy = y, mm = mo + dx; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.ocM = yy * 100 + mm; keepScroll(renderOddsPast); };
    $("#oPrev").addEventListener("click", () => cm(-1)); $("#oNext").addEventListener("click", () => cm(1));
  }

  function renderOdds(pc) {
    const box = $("#gview");
    if (!pc && st.oMode === "cal") { renderOddsPast(); return; }
    const g = pc ? pc.g : st.game && (D.today || []).find((x) => x.home === st.game.home && x.away === st.game.away);
    const book = String(D.oddsBook || "DraftKings").replace(/^Draft Kings$/i, "DraftKings");
    if (!g) { box.innerHTML = `<section class="card"><h2>Movimiento de líneas</h2><p class="note">Elige un partido de hoy.</p></section>`; return; }
    const HG = pc ? { p: pc.p || {} } : (D.oddsHist && D.oddsHist.games && D.oddsHist.games[g.id]) || { p: {} };
    const started = !!(g.utc && Date.parse(g.utc) <= Date.now());
    // jugadores: los que tienen historial o línea actual de puntos
    const ids = new Set(Object.keys(HG.p || {}).map(Number));
    if (!pc) [g.home, g.away].forEach((t) => (byTeam.get(t) || []).forEach((p) => { const o = D.odds && D.odds[p.id]; if (o && o.PTS && o.PTS.main) ids.add(p.id); }));
    const rows = [...ids].map((pid) => {
      const pl = byId.get(pid); if (!pl || (!pc && pl.t !== g.home && pl.t !== g.away)) return null;
      let seq = (HG.p[pid] || []).slice();
      const cur = !pc && D.odds && D.odds[pid] && D.odds[pid].PTS && D.odds[pid].PTS.main;
      if (!seq.length && cur) seq = [[D.oddsUpdated || new Date().toISOString(), cur[0], cur[1], cur[2]]];
      if (!seq.length) return null;
      return { pl, t: (pc && pc.team && pc.team[pid]) || pl.t, seq, first: seq[0], last: seq[seq.length - 1] };
    }).filter(Boolean);
    const oT = st.oT === g.home || st.oT === g.away ? st.oT : g.away;
    const top = [g.away, g.home].flatMap((t) => rows.filter((r) => r.t === t).sort((a, b) => b.last[1] - a.last[1]).slice(0, 4));
    if (!top.length) {
      box.innerHTML = `<section class="card"><h2>Movimiento de líneas</h2><p class="note">${esc(book)} todavía no publica las líneas de puntos de este partido. El movimiento empieza a guardarse en cuanto salgan.</p></section>`;
      return;
    }
    const tm = (iso) => new Date(iso).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
    const W = 320;
    const chart = (vals, H, color, stepped, lo, hi) => {
      const n = vals.length;
      const pts = vals.map((v, i) => [n === 1 ? W / 2 : 8 + (i * (W - 16)) / (n - 1), v == null ? null : 6 + ((hi - v) / (hi - lo || 1)) * (H - 12)]).filter((p) => p[1] != null);
      if (!pts.length) return "";
      let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
      if (pts.length === 1) d += ` H${(W - 8).toFixed(1)}`;
      pts.slice(1).forEach(([x, y]) => { d += stepped ? ` H${x.toFixed(1)} V${y.toFixed(1)}` : ` L${x.toFixed(1)},${y.toFixed(1)}`; });
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5"/>` + (stepped ? pts.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${color}"/>`).join("") : "");
    };
    // Partido terminado: puntos reales y si acertó el lado al que entró el dinero
    const lb = liveBox[g.id], gDone = !!(pc || g.done || (lb && lb.done));
    const madeOf = (pl) => {
      if (!gDone) return null;
      if (pc) { const x = pc.ps && pc.ps[pl.id]; return x && x[0] > 0 ? x[1] : null; }
      const ps = lb && lb.ps && lb.ps[pl.id];
      if (ps && ps[3] > 0) return val(ps, STATS[0]);
      const day = ymdET(g.utc), opp = pl.t === g.home ? g.away : g.home, gg = pl.g.find((y) => y[1] === opp && ymdNear(y[0], day));
      return gg ? (gg[3] > 0 ? val(gg, STATS[0]) : null) : null;
    };
    const moneyOf = (r) => oddsRead(r.seq).side;
    let nOk = 0, nRead = 0;
    if (gDone) top.forEach((r) => {
      r.made = madeOf(r.pl); r.money = moneyOf(r);
      if (r.made == null || r.made === r.last[1]) return;
      r.res = r.made > r.last[1] ? "o" : "u";
      if (r.money) { nRead++; if (r.money === r.res) nOk++; }
    });
    const chg = (k, a, b) => (a == null || b == null ? "" : `<span class="pill">${k} <b>${fmtDec(a)}</b> → <b class="${b < a ? "dn" : b > a ? "up" : ""}">${fmtDec(b)}</b></span>`);
    let nUp = 0, nDn = 0, nEq = 0;
    const cards = top.map((r) => {
      const d = r.last[1] - r.first[1], tr = d > 0 ? "up" : d < 0 ? "down" : "flat";
      if (tr === "up") nUp++; else if (tr === "down") nDn++; else nEq++;
      const col = tr === "up" ? "#4ADE80" : tr === "down" ? "#FF6B81" : "#8A97AB";
      const lines = r.seq.map((x) => x[1]), lo = Math.min(...lines) - 0.5, hi = Math.max(...lines) + 0.5;
      const ov = r.seq.map((x) => x[2]), un = r.seq.map((x) => x[3]);
      if (r.t !== oT) return "";
      return `<article class="ocard">
        <div class="och">${photo(r.pl.id, r.pl.n, "pa")}<div class="ocn"><b>${esc(r.pl.n)} <em>· ${esc(r.t)}</em></b><small>Línea de puntos</small></div>
          <span class="otag ${tr}">${tr === "up" ? `▲ +${r1(d)}` : tr === "down" ? `▼ −${r1(-d)}` : "= Igual"}</span></div>
        <div class="obig"><span>${r1(r.first[1])}</span><i>→</i><b class="${tr}">${r1(r.last[1])}</b><small>${esc(tm(r.first[0]))} → ${esc(tm(r.last[0]))}</small></div>
        ${(() => {
          // Gráfica detallada: cuota de Más (azul) y de Menos (roja) a lo largo del día
          const PO = r.seq.filter((x) => x[2] != null).map((x) => [Date.parse(x[0]), x[2]]);
          const PU = r.seq.filter((x) => x[3] != null).map((x) => [Date.parse(x[0]), x[3]]);
          if (PO.length < 2 && PU.length < 2) return "";
          const Wc = 320, Hc = 120, L0 = 34, R0 = 6, T0 = 8, B0 = 18;
          const all2 = PO.concat(PU), ts = all2.map((p) => p[0]), vs = all2.map((p) => p[1]);
          const t0 = Math.min(...ts), t1 = Math.max(...ts);
          const lo2 = Math.min(...vs) - 0.02, hi2 = Math.max(...vs) + 0.02;
          const X = (t) => L0 + ((t - t0) / (t1 - t0 || 1)) * (Wc - L0 - R0), Y = (v) => T0 + ((hi2 - v) / (hi2 - lo2)) * (Hc - T0 - B0);
          const path = (P3) => "M" + P3.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(" L");
          const area = (P3) => `${path(P3)} L${X(P3[P3.length - 1][0]).toFixed(1)},${Hc - B0} L${X(P3[0][0]).toFixed(1)},${Hc - B0} Z`;
          const grid = [0, 1, 2, 3].map((k) => { const v = lo2 + 0.02 + ((hi2 - lo2 - 0.04) * k) / 3; return `<line x1="${L0}" x2="${Wc - R0}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#263042" stroke-dasharray="4 4"/><text x="${L0 - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${v.toFixed(2)}</text>`; }).join("");
          const hrs = [t0, (t0 + t1) / 2, t1].map((t, k) => `<text x="${X(t).toFixed(1)}" y="${Hc - 4}" text-anchor="${k === 0 ? "start" : k === 2 ? "end" : "middle"}">${esc(tm(new Date(t).toISOString()))}</text>`).join("");
          const gid2 = `og${r.pl.id}`;
          const one = (P3, c, gname) => (P3.length < 2 ? "" : `<path d="${area(P3)}" fill="url(#${gname})"/>`);
          const ln = (P3, c) => (P3.length < 2 ? "" : `<path d="${path(P3)}" fill="none" stroke="${c}" stroke-width="2"/>`);
          return `<svg viewBox="0 0 ${Wc} ${Hc}" class="osvg2" role="img" aria-label="Cuotas de Más y Menos de ${esc(r.pl.n)} durante el día"><defs><linearGradient id="${gid2}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38BDF8" stop-opacity=".28"/><stop offset="1" stop-color="#38BDF8" stop-opacity="0"/></linearGradient><linearGradient id="${gid2}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF6B81" stop-opacity=".22"/><stop offset="1" stop-color="#FF6B81" stop-opacity="0"/></linearGradient></defs>${grid}${one(PU, "#FF6B81", gid2 + "r")}${one(PO, "#38BDF8", gid2 + "b")}${ln(PU, "#FF6B81")}${ln(PO, "#38BDF8")}${hrs}</svg>`;
        })()}
        <div class="pills osides">${chg("Más", ov[0], ov[ov.length - 1]).replace('<span class="pill">', '<span class="pill"><i class="ok2 b"></i>')}${chg("Menos", un[0], un[un.length - 1]).replace('<span class="pill">', '<span class="pill"><i class="ok2 r"></i>')}</div>
        ${(() => { const st2 = [lines[0]]; lines.forEach((v) => { if (v !== st2[st2.length - 1]) st2.push(v); }); return st2.length > 1 ? `<div class="olsteps">Línea durante el día: ${st2.map((v) => `<b>${r1(v)}</b>`).join(" <i>→</i> ")}</div>` : ""; })()}
        ${(() => {
          // Qué significa: la línea dice cuántos puntos espera la casa; la cuota que baja es el lado al que le está entrando dinero
          const o0 = ov[0], o1 = ov[ov.length - 1], u0 = un[0], u1 = un[un.length - 1], dO = o1 - o0, dU = u1 - u0;
          const parts = [];
          if (tr === "up") parts.push(`La casa ahora espera <b>más puntos</b> (${r1(r.first[1])} → ${r1(r.last[1])}).`);
          else if (tr === "down") parts.push(`La casa ahora espera <b>menos puntos</b> (${r1(r.first[1])} → ${r1(r.last[1])}).`);
          if (o0 != null && u0 != null && (Math.abs(dO) >= 0.03 || Math.abs(dU) >= 0.03)) {
            if (dU < 0 && dO >= 0) parts.push(`Está entrando dinero al <b class="dn">Menos</b>: su cuota bajó y la del Más subió.`);
            else if (dO < 0 && dU >= 0) parts.push(`Está entrando dinero al <b class="up">Más</b>: su cuota bajó y la del Menos subió.`);
            else if (dO < 0 && dU < 0) parts.push("Bajaron las dos cuotas: la casa subió su margen.");
            else parts.push("Subieron las dos cuotas: la casa bajó su margen.");
          }
          if (!parts.length) parts.push("Sin movimiento importante: la casa no ha cambiado de opinión.");
          { const rd = oddsRead(r.seq); if (rd.lineSide && rd.oddsSide && rd.lineSide !== rd.oddsSide) parts.push(`La línea manda: la lectura es <b class="${rd.lineSide === "o" ? "up" : "dn"}">${rd.lineSide === "o" ? "Más" : "Menos"}</b>.`); }
          if (gDone) parts.forEach((x, i) => (parts[i] = x.replace("Está entrando", "Entraba").replace("ahora espera", "esperaba")));
          return `<p class="omean"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg><span>${parts.join(" ")}</span></p>`;
        })()}
        ${gDone && r.made != null ? (() => {
          const L = r1(r.last[1]), push = !r.res, ok = r.res === "o";
          const side = push ? `Igual a ${L}: se devuelve` : `${ok ? "Más" : "Menos"} de ${L}${r.money === r.res ? " ✓" : ""}`;
          const mn = r.money === "o" ? "Más" : "Menos";
          const read = push || !r.money ? `<div class="ores2 na"><span>Sin lectura: ${push ? "quedó en la línea" : "no hubo movimiento claro"}</span></div>`
            : `<div class="ores2 ${r.money === r.res ? "ok" : "ko"}"><b>${r.money === r.res ? "✓" : "✕"}</b><span>La lectura ${r.money === r.res ? "acertó" : "falló"}: apuntaba al ${mn}</span></div>`;
          return `<div class="ores ${push ? "na" : r.money ? (r.money === r.res ? "ok" : "ko") : "na"}"><div class="ores1"><span>Hizo <b>${r.made}</b> pts</span><em class="${ok ? "up" : push ? "" : "dn"}">${side}</em></div>${read}</div>`;
        })() : gDone ? `<div class="ores na"><div class="ores2 na"><span>Esperando el resultado de ESPN…</span></div></div>` : ""}
      </article>`;
    }).join("");
    box.innerHTML = `<section class="card">
        <div class="ch"><h2>Movimiento de líneas</h2><small>${esc(book)}${gDone ? " · final" : started ? " · congelado" : ""}</small></div>
        ${gDone && nRead ? `<div class="oacc"><div><b class="${nOk / nRead >= 0.5 ? "up" : "dn"}">${nOk}/${nRead}</b><small>${Math.round((nOk / nRead) * 100)}%</small></div><p>La lectura del movimiento <b>acertó ${nOk} de ${nRead}</b> veces en este partido.</p></div>` : ""}
        <div class="osum"><div class="up"><b>▲ ${nUp}</b><small>Subieron</small></div><div class="down"><b>▼ ${nDn}</b><small>Bajaron</small></div><div class="flat"><b>= ${nEq}</b><small>Igual</small></div></div>
        <div class="lteams" role="group" aria-label="Equipo">${[g.away, g.home].map((t) => `<button data-ot="${t}" aria-pressed="${t === oT}">${photoTeam(t)}${esc(teamName(t))}</button>`).join("")}</div>
      </section>
      ${cards}
      ${info("La línea se revisa cada ~4 minutos desde que sale hasta que empieza el partido. Si sube, la casa espera más puntos; si baja, menos. Si la cuota de Más o Menos baja, está entrando más dinero a ese lado.", "¿Qué significa que suba o baje?")}`;
    box.querySelectorAll("[data-ot]").forEach((b) => b.addEventListener("click", () => { st.oT = b.dataset.ot; keepScroll(() => renderOdds(pc)); }));
    if (pc) {
      box.insertAdjacentHTML("afterbegin", `<button class="pback" id="oBack">‹ Volver a ${esc(pc.dayTxt)}</button>`);
      $("#oBack").addEventListener("click", () => { st.oGid = null; renderOddsPast(); window.scrollTo({ top: 0 }); });
    }
  }

  function renderIA() {
    const box = $("#gview");
    const today = D.today || [];
    if (!today.length) { box.innerHTML = `<div class="card">Props IA usa los partidos de hoy y en este momento no hay partidos próximos.</div>`; return; }
    const sel = st.ia.games || today.map((_, i) => i);
    const TARGETS = [1.5, 1.88, 2.0, 2.5, 3.0];
    const vt = st.ia.view ? loadB().find((t) => t.id === st.ia.view) : null;
    if (st.ia.view && !vt) st.ia.view = null;
    const man = !vt && st.ia.manual;
    const best = vt ? savedBest(vt) : man ? manualBest() : st.ia.made ? iaBuild() : null;
    const maxProbTxt = (T) => Math.round(Math.pow(1 / (1 + (Math.sqrt(T) - 1) / PAY), 2) * 100); // mejor caso: 2 selecciones
    const shortN = (n) => { const w = n.split(" "); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : n; };

    let ticket = "";
    if (st.ia.val && !vt && !man) {
      ticket = valueHTML();
    } else if (man && !best) {
      ticket = `<section class="card" id="iaEmpty"><div class="tview man"><span>Armando mi Props IA</span><span class="tvb"><button class="linkbtn" id="manBack">← Volver</button></span></div><h2>Mi Props IA</h2>
        <p class="iaintro">Arma tu boleto con los jugadores que tú quieras. La app calcula la probabilidad de cada selección, la del boleto completo y el momio total.</p>
        ${swapPanel("__add", "Escribe el jugador de tu primera selección")}</section>`;
    } else if (!st.ia.made && !vt && !man) {
      ticket = "";
    } else if (best) {
      best.pick = applySwaps(best.pick);
      // líneas que cambiaste por la de tu casa: se recalcula la probabilidad de esa selección
      best.pick = best.pick.map((l) => {
        const v = parseFloat(String(st.ia.lines[l.pl.id + l.sd.k] || "").replace(",", "."));
        if (!isFinite(v) || v <= 0 || v === l.line) return l;
        const m = model(l.pl, l.sd, l.opp, l.home, v), u = l.side === "u";
        const bo = bookAt(l.pl.id, l.sd.k, v), p = u ? 1 - m.pOver : m.pOver, bk = bo && (u ? bo.under : bo.over);
        return { ...l, line: v, p, odds: bk || estOdds(p), real: !!bk, l10: l.pl.g.slice(-10).filter((g) => (u ? val(g, l.sd) < v : val(g, l.sd) > v)).length, changed: true };
      });
      best.prob = best.pick.reduce((t, l) => t * l.p, 1);
      // agrupar por partido, como en el boleto
      const groups = [];
      best.pick.forEach((l) => {
        const k = l.gm.home + l.gm.away;
        let g = groups.find((x) => x.k === k);
        if (!g) groups.push((g = { k, gm: l.gm, legs: [] }));
        g.legs.push(l);
      });
      const realOdds = (l) => parseOdds(st.ia.odds[l.pl.id + l.sd.k]) || l.odds;
      const productOdds = best.pick.reduce((t, l) => t * realOdds(l), 1);
      const userTotal = parseOdds(st.ia.total);
      const totalOdds = userTotal || productOdds;
      const typed = best.pick.some((l) => parseOdds(st.ia.odds[l.pl.id + l.sd.k]));
      // En cuanto empieza el primer partido del boleto, ya no se puede modificar
      const lk = best.pick.some((l) => started(l.gm)) ? " disabled" : "";
      const usedNow = usedElsewhere();
      const sig = best.pick.map((l) => l.pl.id + l.sd.k + l.line).join("|") + "@" + fmtDec(totalOdds);
      if (st.ia.savedSig === "open") st.ia.savedSig = sig;
      ticket = `
      <section class="ticket">
        ${vt ? `<div class="tview"><span>Boleto guardado el ${new Date(vt.saved).toLocaleDateString("es-MX", { day: "numeric", month: "short" })} · ${{ win: "Ganado", loss: "Perdido", pend: "Pendiente", void: "Anulado", live: "🔒 En juego" }[ticketResult(vt).s]}</span><button class="linkbtn" id="iaClose">Cerrar</button></div>` : ""}
        ${man ? `<div class="tview man"><span>Armando mi Props IA</span><span class="tvb"><button class="linkbtn" id="manBack">← Volver</button></span></div>` : ""}
        ${!vt && !man ? `<div class="tview man"><span>Props IA generado</span><span class="tvb"><button class="linkbtn" id="genBack">← Volver</button></span></div>` : ""}
        ${lk ? `<div class="tlock top">🔒 Boleto cerrado: ya empezó el primer partido</div>` : ""}
        <div class="thead"><span>${vt ? "Boleto guardado" : man ? "Mi Props IA" : "Props IA"} · Parlay de ${best.pick.length}</span><b>${fmtDec(totalOdds)}</b></div>
        ${groups.map((g) => `<div class="tgame">
          <div class="tgh"><b>${esc(teamName(g.gm.away))} @ ${esc(teamName(g.gm.home))}</b>${g.legs.length > 1 ? `<i class="sgp">SGP</i>` : ""}<span>${g.gm.utc ? new Date(g.gm.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : ""}</span></div>
          ${g.legs.map((l) => `<div class="tleg">
            ${photo(l.pl.id, l.pl.n, "ph")}
            <div class="tli"><b>${esc(shortN(l.pl.n))} (${esc(l.team)})</b>${starterTag(l.pl) ? `<span class="tst">${starterTag(l.pl)}</span>` : ""}${!lk && usedNow.has(l.pl.id) ? `<span class="tst"><i class="inj dtd">${st.ia.manual && !st.ia.view ? "También en otro boleto" : "Ya está en otro boleto"}</i></span>` : ""}
              <span class="tline"><span>${l.side === "u" ? "Menos de" : "Más de"}</span>
                <button${lk} data-lstep="${l.pl.id + l.sd.k}" data-d="-1" data-cur="${l.line}" aria-label="Bajar línea">−</button>
                <input${lk} data-line="${l.pl.id + l.sd.k}" inputmode="decimal" value="${r1(l.line)}" aria-label="Línea de tu casa para ${esc(l.pl.n)}" class="${l.changed ? "chg" : ""}">
                <button${lk} data-lstep="${l.pl.id + l.sd.k}" data-d="1" data-cur="${l.line}" aria-label="Subir línea">+</button></span>
              <small>${l.sd.label}${l.odds ? ` · ${fmtDec(realOdds(l))}` : ""}</small>
              <span class="hits">${[5, 10, 15, 20].map((k) => { const gs = l.pl.g.slice(-k); const h = gs.filter((g) => (l.side === "u" ? val(g, l.sd) < l.line : val(g, l.sd) > l.line)).length; return `<span class="${h / gs.length >= 0.7 ? "hi" : h / gs.length >= 0.5 ? "md" : "lo"}"><small>Últ. ${k}</small><b>${h}/${gs.length}</b></span>`; }).join("")}</span>
              <span class="texp">Esperamos <b>${r1(l.proj)}</b></span>
              <span class="tprob"><i style="width:${Math.round(l.p * 100)}%"></i></span>
              ${l.res && l.res.s !== "pend" ? `<span class="tres ${l.res.s}">${l.res.s === "win" ? `✓ Acertó · ${l.res.live ? "lleva" : "hizo"} ${r1(l.res.v)}` : l.res.s === "loss" ? `✕ Falló · hizo ${r1(l.res.v)}` : l.res.s === "live" ? (l.res.v != null ? (l.side === "u" ? `▸ En juego · lleva ${r1(l.res.v)}, debe quedar debajo de ${r1(l.line)}` : `▸ En juego · lleva ${r1(l.res.v)} de ${r1(l.line)}`) : "▸ En juego") : "– Anulada: no jugó"}</span>` : ""}</div>
            <div class="tlo"><span>${Math.round(l.p * 100)}%</span>
              <input${lk} data-odd="${l.pl.id + l.sd.k}" inputmode="decimal" placeholder="${fmtDec(l.odds)}" value="${esc(st.ia.odds[l.pl.id + l.sd.k] || "")}" aria-label="Momio de tu casa para ${esc(l.pl.n)}"></div>
            ${lk ? "" : `<div class="tacts">${vt ? "" : man ? `<button class="tx" data-rm="${l.pl.id + l.sd.k}">✕ Quitar</button><button class="tx" data-flip="${l.pl.id + l.sd.k}">⇅ ${l.side === "u" ? "Más" : "Menos"}</button><button class="tx sug" data-sug="${l.pl.id + l.sd.k}" data-o="${l.odds}">💡 Sugerir</button>` : `<button class="tx" data-ex="${l.pl.id + l.sd.k}">↻ Otra</button>`}
              <button class="tx" data-swap="${l.pl.id + l.sd.k}" aria-expanded="${st.ia.swapOpen === l.pl.id + l.sd.k}">⇄ Cambiar</button></div>`}
            ${!lk && st.ia.swapOpen === l.pl.id + l.sd.k ? swapPanel(l.pl.id + l.sd.k, "Escribe el jugador que quieres poner") : ""}
          </div>`).join("")}
        </div>`).join("")}
        ${man && !lk ? (st.ia.swapOpen === "__add" ? `<div class="tadd">${swapPanel("__add", "Escribe el jugador que quieres agregar")}</div>` : `<button class="tadd addbtn" data-swap="__add">＋ Agregar jugador</button>`) : ""}
        ${(() => {
          const pct = Math.round(best.prob * 100);
          const lv = pct >= 55 ? "hi" : pct >= 40 ? "md" : "lo";
          const sorted = best.pick.slice().sort((x, y) => x.p - y.p);
          const weakest = sorted[0], strongest = sorted[sorted.length - 1];
          const avgP = Math.round(best.pick.reduce((t, l) => t + l.p, 0) / best.pick.length * 100);
          const hi = best.pick.filter((l) => l.p >= 0.75).length;
          const lvA = avgP >= 75 ? "hi" : avgP >= 60 ? "md" : "lo";
          return `<div class="tsum">
            <div><small>Cuota total${userTotal ? " (tu casa)" : best.pick.every((l) => l.real) || typed ? "" : " (estimada)"}</small><b>${fmtDec(totalOdds)}</b></div>
            <div class="${lv}"><small>Acertar todo</small><b>${pct}%</b></div>
          </div>
          <div class="pills">${chip("Promedio", avgP + "%", lvA === "hi" ? "g" : "")}${chip("Más sólida", esc(shortN(strongest.pl.n)), "g")}${best.pick.length > 1 ? chip("Más débil", esc(shortN(weakest.pl.n)), "y") : ""}</div>
          ${info(`<p><b>Acertar todo</b> = todas las selecciones a la vez (se multiplican), por eso es menor que cada una. ${hi} de ${best.pick.length} tienen 75% o más.</p><p>Cada % = 65% línea de DraftKings sin margen + 35% estadísticas.</p>${best.pick.length > 1 ? `<p>Para subir el %, baja la línea de ${esc(shortN(weakest.pl.n))} o cámbiala.</p>` : ""}<p>El total multiplica los momios; en las SGP cada casa lo ajusta a su manera, así que si tu casa muestra otro, escríbelo abajo.</p>`)}`;
        })()}
        <div class="ttotal"><label for="iaTotal">Total de tu casa <span>(opcional)</span></label>
          <input${lk} id="iaTotal" inputmode="decimal" placeholder="${fmtDec(productOdds)}" value="${esc(st.ia.total || "")}"></div>
        ${lk ? `<div class="tlock">🔒 Ya empezó el primer partido del boleto: ya no se puede modificar. Se revisa solo al terminar.</div>` : vt ? `<button class="iabtn save" id="iaSave"${st.ia.savedSig === sig ? " disabled" : ""}>${st.ia.savedSig === sig ? "✓ Cambios guardados" : "Guardar cambios del boleto"}</button>` : `<button class="iabtn save" id="iaSave"${st.ia.savedSig === sig ? " disabled" : ""}>${st.ia.savedSig === sig ? "✓ Boleto guardado" : "Guardar boleto"}</button>`}
      </section>`;
      st.ia.cur = { sig, total: totalOdds, legs: best.pick.map((l) => ({ pid: l.pl.id, n: l.pl.n, team: l.pl.t, k: l.sd.k, line: l.line, side: l.side === "u" ? "u" : "o", odds: realOdds(l), home: l.gm.home, away: l.gm.away, utc: l.gm.utc || new Date().toISOString(), gid: l.gm.id || ((D.today || []).find((g) => g.home === l.gm.home && g.away === l.gm.away) || {}).id })) };
    } else {
      ticket = (D.today || []).every((g) => started(g)) ? `<div class="card" id="iaEmpty">Ya empezaron todos los partidos de hoy. Props IA arma boletos solo con partidos que no han comenzado.</div>` : `<div class="card" id="iaEmpty">No encontré selecciones suficientes para ese momio con los partidos elegidos. Prueba con más partidos, otro momio o más tipos de apuesta.</div>`;
    }

    // Monto por pick (se guarda en este teléfono)
    const stakeGet = () => { try { const v = +localStorage.getItem("propsnba_stake"); return v > 0 ? v : 100; } catch (e) { return 100; } };
    const money = (v) => "$" + Math.round(v).toLocaleString("es-MX");
    // Rendimiento de las cuotas con valor (guardadas por GitHub al empezar cada partido)
    const perf = (() => {
      const all = Object.values((D.valor && D.valor.games) || {}).sort((a, b) => Date.parse(a.utc) - Date.parse(b.utc));
      const cut = st.ia.vRange === "all" ? 0 : Date.now() - 7 * 864e5;
      const xs = all.filter((g) => Date.parse(g.utc) >= cut).flatMap((g) => (g.picks || []).map((p) => ({ ...p, utc: g.utc, home: g.home, away: g.away })))
        .filter((p) => p.r === "win" || p.r === "loss");
      const open = true;
      const head = `<div class="vph"><b>Cuotas con valor</b><div class="vpr">${[["7", "7 días"], ["all", "Todo"]].map(([k, l]) => `<button data-vr="${k}" aria-pressed="${(st.ia.vRange || "7") === k}">${l}</button>`).join("")}</div></div>`;
      if (!open) return "";
      if (!xs.length) return `<div class="vperf">${head}<p class="vpe">Se guardan solas al empezar cada partido y se califican al terminar. Aquí verás qué tan acertadas fueron en cuanto termine el primer partido medido.</p></div>`;
      const n = xs.length, w = xs.filter((p) => p.r === "win").length, pct = Math.round(w / n * 100);
      const units = xs.reduce((t, p) => t + (p.r === "win" ? p.odds - 1 : -1), 0);
      const avgO = xs.reduce((t, p) => t + p.odds, 0) / n, need = Math.round(100 / avgO);
      let c = 0; const cum = [0].concat(xs.map((p) => (c += p.r === "win" ? p.odds - 1 : -1)));
      const lo = Math.min(...cum), hi = Math.max(...cum), Wd = 300, Hd = 64, y = (v) => 6 + ((hi - v) / (hi - lo || 1)) * (Hd - 12);
      const pts = cum.map((v, i) => `${((i * Wd) / Math.max(1, cum.length - 1)).toFixed(1)},${y(v).toFixed(1)}`);
      const R = 30, C = 2 * Math.PI * R, col = pct >= need ? "#4ADE80" : "#FF6B81";
      const K = { PTS: "pts", REB: "reb", AST: "ast", FG3M: "triples", PR: "pts+reb", PRA: "pts+reb+ast" };
      const shortN = (n2) => { const ww = n2.split(" "); return ww.length > 1 ? ww.slice(1).join(" ") : n2; };
      const list = xs.slice().reverse().slice(0, st.ia.vAll ? 100 : 3);
      const d0 = new Date(xs[0].utc).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
      return `<div class="vperf">${head}
        <div class="vpm"><svg width="76" height="76" viewBox="0 0 76 76" aria-label="${pct}% acertadas"><circle cx="38" cy="38" r="${R}" fill="none" stroke="#222C3B" stroke-width="7"/><circle cx="38" cy="38" r="${R}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/><text x="38" y="44" text-anchor="middle" class="vpt">${pct}%</text></svg>
          <div class="vps"><div><span>Acertadas</span><b>${w} de ${n}</b></div><div><span>Ganancia</span><b class="${units >= 0 ? "up" : "dn"}">${units >= 0 ? "+" : "−"}${Math.abs(units).toFixed(1)} u</b></div><div><span>Cuota media</span><b>${avgO.toFixed(2)} <small>necesita ${need}%</small></b></div></div></div>
        <div class="vstk" data-n="${n}" data-u="${units.toFixed(4)}">
          <label><span>Apuesta por pick</span><i>$<input id="vStake" inputmode="decimal" aria-label="Apuesta por pick" value="${esc(String(stakeGet()))}"></i></label>
          <div class="vstk2"><div><small>Apostado</small><b id="vStkIn">${money(stakeGet() * n)}</b></div><div class="${units >= 0 ? "up" : "dn"}" id="vStkBox"><small>Resultado</small><b id="vStkOut">${(units >= 0 ? "+" : "−") + money(Math.abs(units * stakeGet()))}</b></div></div>
        </div>
        ${n > 1 ? `<svg viewBox="0 0 ${Wd} ${Hd}" class="vpc" preserveAspectRatio="none"><defs><linearGradient id="vpg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".25"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
          <line x1="0" y1="${y(0).toFixed(1)}" x2="${Wd}" y2="${y(0).toFixed(1)}" stroke="#3A4250" stroke-dasharray="3 3"/><path d="M${pts.join(" L")} L${Wd},${Hd} L0,${Hd} Z" fill="url(#vpg)"/><path d="M${pts.join(" L")}" fill="none" stroke="${col}" stroke-width="2"/></svg>
        <div class="vpx"><span>${esc(d0)}</span><span>Ganancia acumulada</span><span>hoy</span></div>` : ""}
        <div class="vpl"><small>ÚLTIMAS</small>${list.map((p) => `<div class="vpi">${photo(p.pid, p.n, "pa")}<div><b>${esc(shortN(p.n))} · ${p.side === "u" ? "Menos" : "Más"} de ${r1(p.line)} ${K[p.k] || ""}</b><small>${esc(p.away)} @ ${esc(p.home)} · ${fmtDec(p.odds)}</small></div><span class="${p.r === "win" ? "ok" : "no"}">${p.r === "win" ? "✓" : "✕"} ${p.v != null ? r1(p.v) : ""}</span></div>`).join("")}
          ${n > 3 ? `<button class="vpall" id="vpAll">${st.ia.vAll ? "Ver menos" : `Ver las ${n} ›`}</button>` : ""}</div>
      </div>`;
    })();

    const iaSeg = `<div class="bktog iaseg" role="tablist" aria-label="Sección">${[["gen", "Props IA"], ["perf", "Rendimiento"]].map(([k, l]) => `<button role="tab" data-iaseg="${k}" aria-pressed="${(st.ia.sec || "gen") === k}">${l}</button>`).join("")}</div>`;
    if (st.ia.sec === "perf") {
      box.innerHTML = `<section class="card">${iaSeg}${perf}
        ${info("Al empezar cada partido se guardan todas sus cuotas con valor (Puntos, Rebotes y Asistencias, con la línea y la cuota finales de DraftKings) y al terminar se marcan solas. Ganancia = si se apostara 1 unidad a cada una. Cuota media: el % que hace falta acertar para no perder.", "¿Cómo se cuenta?")}</section>`;
      box.querySelectorAll("[data-iaseg]").forEach((b) => b.addEventListener("click", () => { st.ia.sec = b.dataset.iaseg; keepScroll(renderIA); }));
      box.querySelectorAll("[data-vr]").forEach((b) => b.addEventListener("click", () => { st.ia.vRange = b.dataset.vr; keepScroll(renderIA); }));
      const va2 = $("#vpAll"); if (va2) va2.addEventListener("click", () => { st.ia.vAll = !st.ia.vAll; keepScroll(renderIA); });
      const sk = $("#vStake"), skb = box.querySelector(".vstk");
      if (sk && skb) sk.addEventListener("input", () => {
        const v = +sk.value.replace(",", "."), ok = v > 0 ? v : 0, n2 = +skb.dataset.n, u2 = +skb.dataset.u;
        if (v > 0) { try { localStorage.setItem("propsnba_stake", String(v)); } catch (e) { /* sin almacenamiento */ } }
        $("#vStkIn").textContent = money(ok * n2); $("#vStkOut").textContent = (u2 >= 0 ? "+" : "−") + money(Math.abs(u2 * ok));
      });
      return;
    }

    box.innerHTML = `
    <section class="card">
      ${iaSeg}
      <div class="sub">Momio total</div>
      <div class="seg wide" role="group" aria-label="Momio objetivo">${TARGETS.map((t) => `<button data-tg="${t}" aria-pressed="${t === st.ia.target}">${fmtDec(t)}</button>`).join("")}</div>
      <div class="sub">Selecciones</div>
      <div class="seg wide" role="group" aria-label="Selecciones">${[0, 2, 3, 4, 5, 6].map((n) => `<button data-lg="${n}" aria-pressed="${n === st.ia.legs}">${n || "Auto"}</button>`).join("")}</div>
      <div class="sub">Tipos de apuesta</div>
      <div class="chips">${STATS.slice(0, 5).map((s) => `<button class="chip" data-ty="${s.k}" aria-pressed="${st.ia.types.includes(s.k)}">${s.label}</button>`).join("")}</div>
      <div class="sub">Partidos</div>
      ${gamePicker("ia")}
      <div class="iabtns">
        <button class="iabtn" id="iaGen"><i aria-hidden="true">✨</i>${st.ia.made && !st.ia.manual ? "Otra" : "Generar"}</button>
        <button class="iabtn alt" id="iaMan"><i aria-hidden="true">✎</i>${!st.ia.manual && st.ia.mlegs.length ? `Seguir (${st.ia.mlegs.length})` : "Armar"}</button>
        <button class="iabtn alt" id="iaVal"><i aria-hidden="true">⌕</i>Valor</button>
      </div>
      ${info("<p><b>Generar</b>: la app elige las selecciones. <b>Armar</b>: tú eliges a los jugadores. <b>Valor</b>: donde el casino paga de más.</p><p>Generar y Valor no repiten jugadores que ya están en tus otros boletos de hoy. En Armar sí puedes repetirlos.</p>", "¿Qué hace cada botón?")}
      ${st.ia.excl.length ? `<button class="linkbtn" id="iaReset">Volver a incluir ${st.ia.excl.length} selección(es) cambiada(s)</button>` : ""}
    </section>
    ${ticket}
    ${boletosHTML()}
    ${info("<p>Cada selección tiene su % de acierto: sus últimos partidos, el rival, local o visitante, minutos, lesiones y la línea de DraftKings.</p><p>El boleto completo es la <b>multiplicación</b>: 3 selecciones de 80% dan 51%.</p><p>Más % = menos selecciones o líneas más bajas. Más momio = más selecciones o líneas más altas.</p>", "¿Cómo funciona Props IA?")}`;

    const re = () => { const y = window.scrollY; renderIA(); window.scrollTo(0, y); };
    box.querySelectorAll("[data-iaseg]").forEach((b) => b.addEventListener("click", () => { st.ia.sec = b.dataset.iaseg; re(); }));
    box.querySelectorAll("[data-tg]").forEach((b) => b.addEventListener("click", () => { st.ia.target = +b.dataset.tg; st.ia.seed = 0; st.ia.made = false; re(); }));
    box.querySelectorAll("[data-lg]").forEach((b) => b.addEventListener("click", () => { st.ia.legs = +b.dataset.lg; st.ia.seed = 0; st.ia.made = false; re(); }));
    box.querySelectorAll("[data-ty]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.ty, t = st.ia.types;
      st.ia.types = t.includes(k) ? (t.length > 1 ? t.filter((x) => x !== k) : t) : t.concat(k); st.ia.seed = 0; st.ia.made = false; re();
    }));
    box.querySelectorAll("[data-gsel]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.gsel === "v") st.ia.vgOpen = !st.ia.vgOpen; else st.ia.gOpen = !st.ia.gOpen;
      const y = window.scrollY; re(); window.scrollTo(0, y);
    }));
    box.querySelectorAll("[data-iag]").forEach((b) => b.addEventListener("click", () => {
      st.ia.games = b.dataset.iag === "all" ? null : [+b.dataset.iag]; st.ia.gOpen = false; st.ia.seed = 0; st.ia.made = false;
      const y = window.scrollY; re(); window.scrollTo(0, y);
    }));
    box.querySelectorAll("[data-vg]").forEach((b) => b.addEventListener("click", () => {
      st.ia.vGames = b.dataset.vg === "all" ? null : [+b.dataset.vg]; st.ia.vgOpen = false; st.ia.vIdx = 0; st.ia.vGo = false;
      const y = window.scrollY; re(); window.scrollTo(0, y);
    }));
    const vgo = $("#valGo");
    if (vgo) vgo.addEventListener("click", () => { st.ia.vGo = true; st.ia.vIdx = 0; const y = window.scrollY; re(); window.scrollTo(0, y); });
    $("#iaVal").addEventListener("click", () => {
      st.ia.val = true; st.ia.vIdx = 0; st.ia.vGo = false; st.ia.vGames = null; st.ia.vgOpen = false; st.ia.manual = false; st.ia.view = null; st.ia.made = false; re();
      const t = box.querySelector("#iaValCard"); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const vn = $("#valNext");
    if (vn) vn.addEventListener("click", () => { st.ia.vIdx = (st.ia.vIdx || 0) + 1; const y = window.scrollY; re(); window.scrollTo(0, y); });
    const vb = $("#valBack");
    if (vb) vb.addEventListener("click", () => { st.ia.val = false; re(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    box.querySelectorAll("[data-vadd]").forEach((b) => b.addEventListener("click", () => {
      const x = (st.ia.vals || [])[+b.dataset.vadd]; if (!x) return;
      if (!st.ia.manual) { st.ia.mlegs = st.ia.mlegs || []; }
      if (!st.ia.mlegs.some((m) => m.pid === x.p.id)) st.ia.mlegs.push({ pid: x.p.id, k: x.sd.k, line: x.line, side: x.side === "under" ? "u" : "o" });
      st.ia.val = false; st.ia.manual = true; st.ia.view = null; st.ia.made = false; st.ia.swapOpen = null; re();
      const t = box.querySelector(".ticket"); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    $("#iaMan").addEventListener("click", () => {
      st.ia.val = false;
      const resume = !st.ia.manual && st.ia.mlegs.length > 0;
      st.ia.manual = true; st.ia.view = null; st.ia.made = false;
      if (!resume) {
        st.ia.mlegs = []; st.ia.sugSeen = {}; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {};
        st.ia.total = ""; st.ia.savedSig = null; st.ia.swapOpen = "__add"; st.ia.swapK = "PTS";
      }
      re();
      const t = box.querySelector("#iaEmpty, .ticket"); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
      const inp = $("#swpIn"); if (inp) inp.focus({ preventScroll: true });
    });
    // Sugerir jugador: la selección más sólida de hoy con un momio parecido, que no esté ya en el boleto
    box.querySelectorAll("[data-sug]").forEach((b) => b.addEventListener("click", () => {
      const key = b.dataset.sug, o0 = parseFloat(b.dataset.o) || 1.3;
      const i = st.ia.mlegs.findIndex((m) => m.pid + m.k === key);
      if (i < 0) return;
      const used = new Set(st.ia.mlegs.map((m) => m.pid));
      const seen = (st.ia.sugSeen = st.ia.sugSeen || {})[i] || (st.ia.sugSeen[i] = []);
      seen.push(key);
      const opts = [];
      iaCandidates(true).forEach((c) => {
        if (used.has(c.pl.id) || seen.includes(c.pl.id + c.sd.k) || started(c.gm)) return;
        const ok = c.ladder.filter((x) => x.odds >= o0 * 0.9);
        const x = ok.length ? ok.reduce((p, q) => (q.p > p.p ? q : p)) : c.ladder.reduce((p, q) => (q.odds > p.odds ? q : p));
        opts.push({ c, x, solid: x.p + 0.01 * ((x.l10 || 7) - 7) });
      });
      opts.sort((p, q) => q.solid - p.solid);
      const s = opts[0];
      if (!s) { b.textContent = "Sin más sugerencias"; b.disabled = true; return; }
      st.ia.mlegs[i] = { pid: s.c.pl.id, k: s.c.sd.k, line: s.x.line };
      st.ia.sugSeen[i].push(s.c.pl.id + s.c.sd.k);
      re();
    }));
    const mb = $("#manBack");
    if (mb) mb.addEventListener("click", () => { st.ia.manual = false; st.ia.swapOpen = null; re(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    const mc = $("#manCancel");
    if (mc) mc.addEventListener("click", () => {
      if (st.ia.mlegs.length && !confirm("¿Cancelar todo? Se borran las selecciones que llevas.")) return;
      st.ia.manual = false; st.ia.mlegs = []; st.ia.sugSeen = {}; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {};
      st.ia.total = ""; st.ia.swapOpen = null; re(); window.scrollTo({ top: 0, behavior: "smooth" });
    });
    box.querySelectorAll("[data-flip]").forEach((b) => b.addEventListener("click", () => {
      const m = st.ia.mlegs.find((x) => x.pid + x.k === b.dataset.flip); if (!m) return;
      m.side = m.side === "u" ? "o" : "u"; delete st.ia.odds[b.dataset.flip]; st.ia.savedSig = null; re();
    }));
    box.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => {
      st.ia.mlegs = st.ia.mlegs.filter((m) => m.pid + m.k !== b.dataset.rm); re();
    }));
    $("#iaGen").addEventListener("click", () => {
      st.ia.manual = false; st.ia.val = false;
      st.ia.view = null; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {}; st.ia.swapOpen = null;
      if (st.ia.made) st.ia.seed += 1; else st.ia.made = true;
      st.ia.total = "";
      re();
      const t = box.querySelector(".ticket, #iaEmpty");
      if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    box.querySelectorAll("[data-line]").forEach((inp) => inp.addEventListener("change", () => { st.ia.lines[inp.dataset.line] = inp.value; re(); }));
    box.querySelectorAll("[data-lstep]").forEach((b) => b.addEventListener("click", () => {
      st.ia.lines[b.dataset.lstep] = String(Math.max(0.5, parseFloat(b.dataset.cur) + +b.dataset.d)); re();
    }));
    const sv = $("#iaSave");
    if (sv) sv.addEventListener("click", () => {
      const c = st.ia.cur; if (!c) return;
      const used = usedElsewhere(), rep = c.legs.filter((l) => used.has(l.pid));
      if (rep.length && !(st.ia.manual && !st.ia.view)) {
        alert(`No se puede guardar: ${rep.map((l) => l.n).join(", ")} ya ${rep.length > 1 ? "están" : "está"} en otro boleto de hoy. Cámbialo por otro jugador para no repetir jugadores entre boletos.`);
        return;
      }
      const list = loadB();
      const old = vt && list.find((t) => t.id === vt.id);
      if (old) { old.total = c.total; old.legs = c.legs; }
      else list.unshift({ id: Date.now().toString(36), saved: new Date().toISOString(), total: c.total, legs: c.legs });
      if (!saveB(list)) { alert("No se pudo guardar en este navegador."); return; }
      st.ia.savedSig = c.sig; re();
    });
    box.querySelectorAll("[data-bopen]").forEach((b) => b.addEventListener("click", () => {
      const t = loadB().find((x) => x.id === b.dataset.bopen); if (!t) return;
      st.ia.view = t.id; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {}; st.ia.swapOpen = null; st.ia.savedSig = "open";
      const prod = t.legs.reduce((x, l) => x * (l.odds || 1), 1);
      st.ia.total = Math.abs(prod - t.total) > 0.005 ? fmtDec(t.total) : "";
      re();
      const tk = box.querySelector(".ticket"); if (tk) tk.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    const cl = $("#iaClose");
    if (cl) cl.addEventListener("click", () => { st.ia.view = null; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {}; st.ia.swapOpen = null; st.ia.total = ""; re(); });
    box.querySelectorAll("[data-bshare]").forEach((b) => b.addEventListener("click", () => {
      const t = loadB().find((x) => x.id === b.dataset.bshare); if (t) shareTicket(t, b);
    }));
    box.querySelectorAll("[data-bdel]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("¿Borrar este boleto?")) return;
      saveB(loadB().filter((t) => t.id !== b.dataset.bdel)); re();
    }));
    box.querySelectorAll("[data-bm]").forEach((b) => b.addEventListener("click", () => { st.ia.bMode = b.dataset.bm; st.ia.bDay = null; st.ia.calM = null; re(); }));
    box.querySelectorAll("[data-bday]").forEach((b) => b.addEventListener("click", () => { st.ia.bDay = +b.dataset.bday; re(); }));
    const cm = (d) => { const base = st.ia.calM || Math.floor((st.ia.bDay || dayKey(Date.now())) / 100); let y = Math.floor(base / 100), m = base % 100 + d; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } st.ia.calM = y * 100 + m; re(); };
    const cp = $("#calPrev"); if (cp) cp.addEventListener("click", () => cm(-1));
    const cn = $("#calNext"); if (cn) cn.addEventListener("click", () => cm(1));
    const gb = $("#genBack"); if (gb) gb.addEventListener("click", () => { st.ia.made = false; st.ia.swapOpen = null; re(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    showUpdated();
    const tt = $("#iaTotal"); if (tt) tt.addEventListener("change", () => { st.ia.total = tt.value; re(); });
    box.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => { st.ia.excl.push(b.dataset.ex); re(); }));
    box.querySelectorAll("[data-swap]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.swap;
      st.ia.swapOpen = st.ia.swapOpen === k ? null : k;
      if (st.ia.swapOpen) st.ia.swapK = STATS.find((s) => k.endsWith(s.k) && s.k !== "SB") ? STATS.filter((s) => k.endsWith(s.k)).pop().k : "PTS";
      re();
      const inp = $("#swpIn"); if (inp) inp.focus();
    }));
    const swIn = $("#swpIn");
    if (swIn) {
      const draw = () => {
        const res = $("#swpRes"), sd = STATS.find((s) => s.k === st.ia.swapK);
        // En "Armar mi Props IA" el mismo jugador puede ir con otro tipo de apuesta (ej. rebotes y puntos)
        const manualNow = st.ia.manual && !st.ia.view;
        const used = new Set((best ? best.pick : []).filter((l) => !manualNow || l.sd.k === st.ia.swapK).map((l) => l.pl.id));
        const ms = swapMatches(swIn.value, used);
        res.innerHTML = swIn.value.trim().length < 2 ? `<div class="note">Escribe al menos 2 letras. Solo jugadores de los partidos de hoy.</div>`
          : ms.length ? ms.map((p) => { const g = gameOf(p.t); const lg = legFor(p, st.ia.swapK);
            return `<button class="swo" data-swpid="${p.id}">${photo(p.id, p.n, "ph")}<span><b>${esc(p.n)}</b><small>${esc(p.t)} · ${g ? esc(g.away + " @ " + g.home) : ""}</small></span>${lg ? `<em>Más de ${r1(lg.line)} ${esc(sd.unit)}<b>${Math.round(lg.p * 100)}%</b></em>` : ""}</button>`; }).join("")
          : `<div class="note">No encontré a ese jugador en los partidos de hoy. ${st.ia.manual && !st.ia.view ? "Puede estar fuera por lesión o ya estar en este boleto con ese tipo de apuesta." : "Puede estar fuera por lesión o ya estar en otro de tus boletos de hoy."}</div>`;
        res.querySelectorAll("[data-swpid]").forEach((x) => x.addEventListener("click", () => {
          const f = swIn.dataset.for, pid = +x.dataset.swpid;
          if (f === "__add") { if (!st.ia.mlegs.some((m) => m.pid === pid && m.k === st.ia.swapK)) st.ia.mlegs.push({ pid, k: st.ia.swapK }); }
          else if (st.ia.manual && !st.ia.view) { const i = st.ia.mlegs.findIndex((m) => m.pid + m.k === f); if (i >= 0) st.ia.mlegs[i] = { pid, k: st.ia.swapK }; }
          else st.ia.swap[f] = { pid, k: st.ia.swapK };
          st.ia.swapOpen = null; re();
        }));
      };
      swIn.addEventListener("input", draw);
      box.querySelectorAll("[data-swk]").forEach((b) => b.addEventListener("click", () => {
        st.ia.swapK = b.dataset.swk;
        box.querySelectorAll("[data-swk]").forEach((y) => y.setAttribute("aria-pressed", y === b));
        draw();
      }));
    }
    const rs = $("#iaReset"); if (rs) rs.addEventListener("click", () => { st.ia.excl = []; re(); });
    box.querySelectorAll("[data-odd]").forEach((inp) => inp.addEventListener("change", () => { st.ia.odds[inp.dataset.odd] = inp.value; re(); }));
  }

  // ---------- Buscador ----------
  function setupSearch() {
    const q = $("#q"), box = $("#results");
    const close = () => { box.hidden = true; box.innerHTML = ""; };
    q.addEventListener("input", () => {
      const s = norm(q.value.trim());
      if (s.length < 2) return close();
      const found = D.players.filter((p) => norm(p.n).includes(s)).slice(0, 8);
      if (!found.length) { box.innerHTML = `<button disabled>Sin resultados</button>`; box.hidden = false; return; }
      box.innerHTML = found.map((p) => `<button data-pid="${p.id}"><span>${esc(p.n)}</span><small>${esc(teamName(p.t))}</small></button>`).join("");
      box.hidden = false;
      box.querySelectorAll("[data-pid]").forEach((b) => b.addEventListener("click", () => { q.value = ""; close(); selectPlayer(+b.dataset.pid); }));
    });
    q.addEventListener("keydown", (e) => { if (e.key === "Escape") { q.value = ""; close(); } });
    document.addEventListener("click", (e) => { if (!e.target.closest(".search")) close(); });
  }

  // ---------- Inicio ----------
  // Fecha de los partidos que muestra la app (en la noche ya son los de mañana), no la del teléfono
  function slateDate() {
    const t = (D && D.today || []).map((g) => Date.parse(g.utc)).filter((x) => isFinite(x));
    return t.length ? new Date(Math.min(...t)) : new Date();
  }
  function showUpdated() {
    const el = $("#updated");
    const times = [D.updated, D.liveUpdated, D.oddsUpdated].map((x) => Date.parse(x)).filter((x) => isFinite(x));
    const last = times.length ? new Date(Math.max(...times)) : null;
    const now = slateDate();
    let day = now.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" }).replace(".", "").replace(",", "").replace(/ de /g, " ");
    day = day.charAt(0).toUpperCase() + day.slice(1);
    const n = (D.today || []).length;
    const hr = last ? last.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "";
    const real = new Date(), sameDay = last && real - last < 20 * 36e5;
    const upd = last ? `Actualizado ${sameDay ? hr : last.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) + " " + hr}` : "";
    const hm = (x) => { const d = new Date(x); return isNaN(d) ? "" : (real - d < 20 * 36e5 ? "" : d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) + " ") + d.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }); };
    const bookN = String(D.oddsBook || "DraftKings").replace(/^Draft Kings$/i, "DraftKings");
    const oc = D.oddsUpdated ? `Cuotas ${esc(bookN)} ${esc(hm(D.oddsUpdated))}${D.oddsChanged && hm(D.oddsChanged) !== hm(D.oddsUpdated) ? ` · cambiaron ${esc(hm(D.oddsChanged))}` : ""}` : "";
    el.innerHTML = `${esc(day)} · ${n ? `${n} partido${n === 1 ? "" : "s"}` : "sin partidos"}${D.demo ? `<span class="demo-tag">DATOS DE PRUEBA</span>` : ""}`;
    // Última actualización de cada fuente, con un punto de color según qué tan reciente es
    const sb = $("#srcs");
    if (sb) {
      const upcoming = (D.today || []).some((g) => !started(g));
      const box = (name, iso, cls, live) => {
        const t = Date.parse(iso), age = isFinite(t) ? (Date.now() - t) / 60000 : null;
        const dot = age == null ? "na" : !live ? "na" : age > 60 ? "lo" : age > 15 ? "md" : "ok";
        return `<div class="src ${cls}"><span><i class="${dot}"></i>${name}</span><b>${age == null ? "—" : esc(hm(iso))}</b></div>`;
      };
      const espn = [D.updated, D.liveUpdated, D.resUpdated].filter(Boolean).sort().pop();
      sb.innerHTML = `<div class="srow">${box("Datos ESPN", espn, "", true)}${box(esc(bookN), D.oddsUpdated, "", upcoming)}${box("Kalshi", D.kalshiUpdated, "kz", upcoming)}</div>
        <div class="slg"><span><i class="ok"></i>al día</span><span><i class="md"></i>más de 15 min</span><span><i class="lo"></i>más de 1 h</span></div>`;
    }
    const tk = $("#tkN");
    if (tk) tk.textContent = todayTickets().length;
  }
  // Boletos guardados para los partidos de hoy
  const dayKey = (d) => { const x = new Date(d); return x.getFullYear() * 10000 + (x.getMonth() + 1) * 100 + x.getDate(); };
  const ticketDay = (t) => dayKey((t.legs[0] && t.legs[0].utc) || t.saved);
  const todayTickets = () => loadB().filter((t) => ticketDay(t) === dayKey(Date.now()));

  async function start(saved) {
    try {
      const r = await fetch("data/nba.json?h=" + Math.floor(Date.now() / 600000), { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      D = await r.json();
    } catch (e) {
      view.innerHTML = `<div class="err"><b>No se pudieron cargar los datos.</b><br>
        Revisa que exista <code>data/nba.json</code> (ejecuta <code>actualizar_datos.bat</code>) y que abras la app con <code>abrir_app.bat</code>, no con doble clic al archivo.<br><small>${esc(e.message)}</small></div>`;
      $("#updated").textContent = "Sin datos";
      return;
    }
    // Revisión rápida (cada 15 min en horario de partidos): titulares, lesiones y líneas más recientes
    try {
      const r3 = await fetch("data/historial.json?h=" + Math.floor(Date.now() / 300000), { cache: "no-store" });
      if (r3.ok) D.hist = (await r3.json()).games || {};
    } catch (e) { /* sin historial todavía */ }
    D.hist = D.hist || {};
    await loadResults();
    await loadLive();
    D.starters = D.starters || {};
    D.injuries = D.injuries || [];
    D.injById = new Map(D.injuries.filter((i) => i.id).map((i) => [i.id, i]));
    D.latest = Math.max(0, ...D.players.map((p) => (p.g.length ? p.g[p.g.length - 1][0] : 0)));
    D.players.forEach((p) => { byId.set(p.id, p); if (!byTeam.has(p.t)) byTeam.set(p.t, []); byTeam.get(p.t).push(p); });
    showUpdated();
    const today = (D.today || []).filter((g) => D.teams[g.home] && D.teams[g.away]);
    D.today = today;
    if (today.length) setGame(today.find((g) => !g.done && !(liveBox[g.id] && liveBox[g.id].done)) || today[0], false);
    else {
      const ab = Object.keys(D.teams).sort();
      setGame({ away: ab[0], home: ab[1] }, true);
    }
    setTeam(st.game.away);
    // Si la página se recarga (por ejemplo al instalar una versión nueva), recupera lo que tenías elegido
    if (saved && saved.game && byId.has(saved.pid)) Object.assign(st, saved);
    const hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => JSON.parse(JSON.stringify(st)));
    setupSearch();
    $("#tkBtn").addEventListener("click", () => {
      st.tab = "ia"; st.ia.bDay = null; renderAll();
      const b = $("#misBoletos"); if (b) b.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    renderAll();
    liveStarters(); liveResults();
    liveScoreboard().then((c) => { if (c && st.tab !== "player") { const y = window.scrollY; renderAll(); window.scrollTo(0, y); } });
    // Cada minuto mientras haya partidos en juego o por empezar; si no, cada 3 minutos
    let tick = 0;
    const typing = () => document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    const rerender = () => { if (typing()) return; const y = window.scrollY; renderAll(); window.scrollTo(0, y); };
    const liveWindow = () => (D.today || []).some((g) => { const t = Date.parse(g.utc), lb = liveBox[g.id]; return t && Date.now() > t - 40 * 6e4 && Date.now() < t + 4 * 36e5 && !(g.done || (lb && lb.done)); });
    let busy = false, lastRefresh = Date.now();
    // Versión de la app: si se publicó una nueva, se recarga sola (sin perder lo que tenías elegido)
    // La versión va escrita dentro de app.js: así se nota si el teléfono tomó un app.js viejo de su memoria
    const myVer = APP_VER;
    const verOf = async () => { try { const r = await fetch("sw.js?v=" + Date.now(), { cache: "no-store" }); const m = r.ok && (await r.text()).match(/propsnba-v\d+/); return m ? m[0] : null; } catch (e) { return null; } };
    const newVersion = async () => {
      const v = await verOf();
      if (!v || v === myVer || typing()) return false;
      let tries = 0; try { tries = +(sessionStorage.getItem("propsnba-try-" + v) || 0); sessionStorage.setItem("propsnba-try-" + v, tries + 1); } catch (e) { /* sin almacenamiento */ }
      if (tries >= 3) return false;                       // no recargar sin fin si el servidor aún no la entrega
      try { const c = await caches.keys(); await Promise.all(c.map((k) => caches.delete(k))); } catch (e) { /* sin caché */ }
      try { sessionStorage.setItem("propsnba-st", JSON.stringify({ tab: st.tab, game: st.game, pid: st.pid, stat: st.stat, n: st.n, team: st.team })); } catch (e) { /* sin almacenamiento */ }
      const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg) { try { await reg.update(); } catch (e) { /* sigue */ } }
      location.reload();
      return true;
    };
    const refresh = async (force) => {
      if (busy) return;
      busy = true;
      try {
        if (await newVersion()) return;                 // hay versión nueva de la app: se recarga sola
        const sbChanged = await liveScoreboard();
        liveStarters(); liveResults();
        let ch = false;
        if (await loadLive()) { ch = st.tab !== "player"; }
        if (await loadResults()) ch = true;
        lastRefresh = Date.now();
        showUpdated();
        if ((ch || sbChanged || force) && st.tab !== "player") rerender();
        else if (ch && st.tab === "player") renderResult();
      } finally { busy = false; }
    };
    setInterval(() => {
      tick++;
      if (document.hidden) return;                     // en segundo plano no gasta: al volver se actualiza al momento
      refresh(false);                                   // cada minuto mientras la app está abierta
    }, 60 * 1000);
    // Al volver a la app (desde otra app, al desbloquear el celular o al cambiar de pestaña): actualizar ya
    const onBack = () => { if (!document.hidden && Date.now() - lastRefresh > 20 * 1000) refresh(true); };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("pageshow", onBack);
    window.addEventListener("focus", onBack);
    window.addEventListener("online", onBack);
  }

  // Revisión rápida de GitHub (cada ~4 min los días de partido): titulares, lesiones, líneas y cuotas
  async function loadLive() {
    try {
      const r2 = await fetch("data/titulares.json?h=" + Math.floor(Date.now() / 120000), { cache: "no-store" });
      if (!r2.ok) return false;
      const LV = await r2.json();
      if (LV.injuries && LV.injUpdated && (!D.injUpdated || LV.injUpdated > D.injUpdated)) {
        D.injuries = LV.injuries; D.injUpdated = LV.injUpdated;
        D.injById = new Map(D.injuries.filter((i) => i.id).map((i) => [i.id, i]));
      }
      (D.today || []).forEach((g) => { if (LV.lines && LV.lines[g.id]) g.lines = LV.lines[g.id]; });
      D.starters = LV.starters || D.starters || {};
      if (LV.odds && D.odds) Object.keys(LV.odds).forEach((k) => { if (!D.odds[k]) D.odds[k] = LV.odds[k]; });   // líneas de partidos ya empezados
      if (LV.odds && LV.oddsUpdated && (!D.oddsUpdated || LV.oddsUpdated > D.oddsUpdated)) {
        D.odds = Object.assign({}, D.odds || {}, LV.odds);
        D.oddsUpdated = LV.oddsUpdated;
        D.oddsChanged = LV.oddsChanged || LV.oddsUpdated;
        if (LV.oddsBook) D.oddsBook = LV.oddsBook;
      }
      D.liveUpdated = LV.updated;
      if (LV.linesOpen) D.linesOpen = LV.linesOpen;
      if (LV.kalshi) { D.kalshi = LV.kalshi; D.kalshiUpdated = LV.kalshiUpdated; }
      if (LV.kalshiOpen) D.kalshiOpen = LV.kalshiOpen;
      try {
        const r3 = await fetch("data/odds_hist.json?h=" + Math.floor(Date.now() / 120000), { cache: "no-store" });
        if (r3.ok) D.oddsHist = await r3.json();
      } catch (e) { /* sin historial todavía */ }
      try {
        const r4 = await fetch("data/valor.json?h=" + Math.floor(Date.now() / 120000), { cache: "no-store" });
        if (r4.ok) D.valor = await r4.json();
      } catch (e) { /* todavía sin cuotas con valor guardadas */ }
      return true;
    } catch (e) { return false; }
  }

  // Estadísticas en vivo que guarda la revisión de GitHub (data/resultados.json)
  async function loadResults() {
    try {
      const r = await fetch("data/resultados.json?h=" + Math.floor(Date.now() / 120000), { cache: "no-store" });
      if (!r.ok) return false;
      const j = await r.json();
      let ch = false;
      D.resUpdated = j.updated;
      Object.entries(j.games || {}).forEach(([gid, g]) => {
        const cur = liveBox[gid];
        if (cur && cur.done && !g.done) return;
        const ps = {};
        Object.entries(g.ps || {}).forEach(([pid, v]) => { ps[+pid] = [0, "", 0, ...v]; });
        const pv = liveBox[gid];
        liveBox[gid] = pv && pv.boxDone ? { ...pv, done: true } : { ...(pv || {}), done: !!g.done || !!(pv && pv.done), state: pv && pv.done ? pv.state : g.state, ps };
        if (g.half) { D.half = D.half || {}; D.half[gid] = g.half; }
        ch = true;
      });
      return ch;
    } catch (e) { return false; }
  }

  // Resultados en vivo / finales de los boletos guardados, directo de ESPN
  let resBusy = false;
  // Marcador de toda la jornada directo de ESPN (una sola consulta): estado de cada partido al momento
  async function liveScoreboard() {
    const today = D.today || [];
    if (!today.length) return false;
    try {
      const day = ymdET(today[0].utc);
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${day}`, { cache: "no-store" });
      if (!r.ok) return false;
      const j = await r.json();
      let ch = false;
      const sel = st.game && today.find((g) => g.home === st.game.home && g.away === st.game.away);
      for (const e of j.events || []) {
        const stt = ((e.status || {}).type) || {};
        const prev = liveBox[e.id] || { ps: {} };
        const done = !!stt.completed, state = stt.state;
        if (prev.done !== done || prev.state !== state) ch = true;
        liveBox[e.id] = { ...prev, done: done || prev.done, state };
        // Al terminar (o en juego) el partido que estás viendo, sus estadísticas también se bajan al momento
        if (sel && sel.id === e.id && (state === "in" || (done && !prev.boxDone))) {
          const b = await fetchBox(e.id);
          if (b) { liveBox[e.id] = { ...liveBox[e.id], ps: b.ps, boxDone: b.done }; ch = true; }
        }
      }
      return ch;
    } catch (e) { return false; }
  }
  async function fetchBox(id) {
    try {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${id}`, { cache: "no-store" });
      if (!r.ok) return null;
      const d = await r.json();
      const stt = ((((d.header || {}).competitions || [])[0] || {}).status || {}).type || {};
      const ps = {};
      ((d.boxscore || {}).players || []).forEach((side) => {
        const b = (side.statistics || [])[0] || {}, lab = b.labels || [];
        const ix = (k) => lab.indexOf(k);
        (b.athletes || []).forEach((at) => {
          const v = at.stats || [];
          if (!v.length || at.didNotPlay) return;
          const n = (k) => { const i = ix(k); return i < 0 ? 0 : parseFloat(String(v[i]).split("-")[0]) || 0; };
          ps[+(at.athlete || {}).id] = [0, "", 0, n("MIN"), n("PTS"), n("REB"), n("AST"), n("3PT"), n("STL"), n("BLK")];
        });
      });
      return { done: !!stt.completed, state: stt.state, ps };
    } catch (e) { return null; }
  }

  async function liveResults() {
    if (resBusy || !D) return;
    resBusy = true;
    const want = new Set();
    loadB().forEach((t) => t.legs.forEach((l) => {
      if (!l.utc || Date.parse(l.utc) > Date.now() || Date.now() - Date.parse(l.utc) > 36 * 36e5) return;
      const r = legResult(l), id = gidOf(l);
      if (id && (r.s === "live" || r.s === "pend" || (r.s === "win" && r.live)) && !(liveBox[id] && liveBox[id].done)) want.add(id);
    }));
    let changed = false;
    try {
      for (const id of want) {
        try {
          const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${id}`, { cache: "no-store" });
          if (!r.ok) continue;
          const d = await r.json();
          const stt = ((((d.header || {}).competitions || [])[0] || {}).status || {}).type || {};
          const ps = {};
          ((d.boxscore || {}).players || []).forEach((side) => {
            const b = (side.statistics || [])[0] || {}, lab = b.labels || [];
            const ix = (k) => lab.indexOf(k);
            (b.athletes || []).forEach((at) => {
              const v = at.stats || [];
              if (!v.length || at.didNotPlay) return;
              const n = (k) => { const i = ix(k); return i < 0 ? 0 : parseFloat(String(v[i]).split("-")[0]) || 0; };
              ps[+(at.athlete || {}).id] = [0, "", 0, n("MIN"), n("PTS"), n("REB"), n("AST"), n("3PT"), n("STL"), n("BLK")];
            });
          });
          liveBox[id] = { done: !!stt.completed, state: stt.state, ps };
          changed = true;
        } catch (e) { /* sin conexión con ESPN */ }
      }
    } finally { resBusy = false; }
    if (changed && st.tab === "ia" && (!document.activeElement || !/INPUT|SELECT/.test(document.activeElement.tagName))) {
      const y = window.scrollY; renderAll(); window.scrollTo(0, y);
    }
  }

  // Titulares en vivo desde el celular/PC: se piden directo a ESPN cuando falta poco para cada partido
  // (no depende de la revisión de GitHub, que a veces se retrasa)
  let liveBusy = false;
  async function liveStarters() {
    if (liveBusy || !D || !D.today) return;
    liveBusy = true;
    const https = (u) => String(u || "").replace(/^http:/, "https:");
    const get = async (u) => { const r = await fetch(https(u), { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); };
    let changed = false;
    try {
      for (const g of D.today) {
        const t0 = Date.parse(g.utc), mins = (t0 - Date.now()) / 60000;
        if (!(mins <= 75 && mins >= -20) || !g.id) continue;
        const have = D.starters[g.id] || {};
        if (have[g.home] && have[g.away]) continue;
        const base = `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${g.id}/competitions/${g.id}/competitors`;
        try {
          const list = await get(base);
          for (const it of list.items || []) {
            const c = it.$ref ? await get(it.$ref) : it;
            const team = c.homeAway === "home" ? g.home : c.homeAway === "away" ? g.away : null;
            if (!team || have[team]) continue;
            const ros = await get((c.roster && c.roster.$ref) || `${base}/${c.id}/roster`);
            const ids = (ros.entries || ros.items || []).filter((e) => e.starter).map((e) => +(e.playerId || String((e.athlete || {}).$ref || "").split("/").pop().split("?")[0])).filter(Boolean);
            if (ids.length >= 5) { have[team] = ids.slice(0, 5); changed = true; }
          }
          if (Object.keys(have).length) D.starters[g.id] = have;
        } catch (e) { /* ESPN no respondió: se queda lo de la revisión de GitHub */ }
      }
    } finally { liveBusy = false; }
    if (changed) {
      D.liveUpdated = new Date().toISOString();
      const y = window.scrollY;
      if (!document.activeElement || !/INPUT|SELECT/.test(document.activeElement.tagName)) { renderAll(); window.scrollTo(0, y); }
    }
  }

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready((d) => start(d || {}));
  else {
    // Tras recargarse sola por una versión nueva, vuelve a lo que tenías elegido
    let prev = null;
    try { prev = JSON.parse(sessionStorage.getItem("propsnba-st") || "null"); sessionStorage.removeItem("propsnba-st"); } catch (e) { /* sin almacenamiento */ }
    start((hot && hot.data) || prev || {});
  }
})();
