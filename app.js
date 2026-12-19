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
    showAll: false,
    n: 10,
    filter: "all",     // all | h2h | others
  };

  const $ = (s, el = document) => el.querySelector(s);
  const view = $("#view");

  // ---------- Utilidades ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const avg = (a) => (a.length ? sum(a) / a.length : 0);
  const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "");
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const statDef = () => STATS.find((s) => s.k === st.stat);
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

  // ---------- Modelo de proyección ----------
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
    // 0.88: pequeño ajuste para no exagerar la confianza (calibrado con pruebas)
    const pOver = clamp(0.5 + 0.88 * (0.75 * pN + 0.25 * pE - 0.5), 0.03, 0.97);

    return { G, proj, base, expMin, rawDef, fDef, fHA, fH2H, dDef, dHA, dH2H, pOver, h2h, all, sdv, nGames: G.length };
  }

  // ---------- Partido / jugador actual ----------
  const opp = () => (st.team === st.game.home ? st.game.away : st.game.home);
  const isHome = () => st.team === st.game.home;
  const player = () => byId.get(st.pid);

  // Jugadores sin jugar en los últimos 10 días (lesionados, etc.) van al final de la lista
  const lastDate = (p) => (p.g.length ? p.g[p.g.length - 1][0] : 0);
  const daysBetween = (a, b) => (Date.UTC(+String(b).slice(0, 4), +String(b).slice(4, 6) - 1, +String(b).slice(6, 8)) - Date.UTC(+String(a).slice(0, 4), +String(a).slice(4, 6) - 1, +String(a).slice(6, 8))) / 864e5;
  const inactive = (p) => daysBetween(lastDate(p), D.latest) > 10;
  function teamPlayers(team) {
    const mins = (p) => avg(p.g.slice(-10).map((g) => g[3]));
    return (byTeam.get(team) || []).slice().sort((a, b) => ((inactive(a) || isOut(a)) - (inactive(b) || isOut(b))) || (mins(b) - mins(a)));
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
    if (st.lineAuto) st.line = suggestLine();
    const y = window.scrollY;
    renderAll();
    window.scrollTo(0, y);
  }

  function setTeam(team) {
    st.team = team; st.showAll = false;
    const ps = teamPlayers(team);
    st.pid = ps.length ? ps[0].id : null;
    st.line = suggestLine(); st.lineAuto = true;
  }

  function setGame(g, manual) {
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
    st.team = t; st.pid = pid; st.line = suggestLine(); st.lineAuto = true;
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
        <span class="t">${esc(g.status && /final|q\d|half/i.test(g.status) ? g.status : time)}</span></button>`;
    }).join("");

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
        <span class="pi"><span class="pn">${esc(x.n)}</span><span class="pp">${ii ? `<i class="inj ${ii.lvl}">${ii.txt}</i> ` : ""}${POS_LABEL[x.pos] || "Jugador"}${off ? ` · sin jugar desde ${gDate(lastDate(x))}` : ` · ${x.g.length} partidos`}</span></span>
        <span class="pm">${off ? "—" : `<b>${minsL10(x)}</b><small>min</small>`}</span>
        <span class="pc" aria-hidden="true">${on ? "✓" : ""}</span></button>`;
    }).join("") + (ps.length > LIMIT ? `<button class="plmore" id="plMore">${st.showAll ? "Ver menos" : `Ver todos (${ps.length})`}</button>` : "");
    const statAvg = (s) => (p ? r1(avg(p.g.slice(-st.n).map((g) => val(g, s)))) : "–");

    view.innerHTML = `
    <div class="layout">
      <aside class="side">
        <div class="step"><b>1</b>Elige el partido</div>
        <div class="games">
          ${gameBtns || `<div class="empty">No hay partidos hoy. Elige los equipos a mano.</div>`}
          <button class="linkbtn" id="manualBtn" aria-expanded="${st.manual}">${st.manual ? "Partido elegido a mano" : "Otro partido…"}</button>
        </div>
        ${manualForm}
      </aside>

      <main class="main">
        <section class="card" aria-labelledby="s2">
          <div class="step" id="s2"><b>2</b>Elige jugador y apuesta</div>
          <div class="seg teams" role="group" aria-label="Equipo">
            <button data-team="${st.game.away}" aria-pressed="${st.team === st.game.away}">${esc(teamName(st.game.away))}<small>visitante</small></button>
            <button data-team="${st.game.home}" aria-pressed="${st.team === st.game.home}">${esc(teamName(st.game.home))}<small>local</small></button>
          </div>
          <div class="nrow"><span>Promedios con sus últimos … partidos</span>
            <div class="seg" role="group" aria-label="Cuántos partidos usar">${N_OPTIONS.map((k) => `<button data-n2="${k}" aria-pressed="${k === st.n}">${k}</button>`).join("")}</div></div>
          <div class="sub">Jugador <span>· min = minutos por partido (últimos ${st.n})</span></div>
          <div class="players" id="players" role="group" aria-label="Jugador">${playerCards || `<div class="empty">Sin jugadores con partidos esta temporada.</div>`}</div>
          <div class="sub">Tipo de apuesta <span>· su promedio en los últimos ${st.n} partidos</span></div>
          <div class="stats" role="group" aria-label="Tipo de apuesta">
            ${STATS.map((s) => `<button class="st" data-stat="${s.k}" aria-pressed="${s.k === st.stat}"><span>${s.label}</span><b>${statAvg(s)}</b></button>`).join("")}
          </div>
          <div class="sub"><label for="line">Línea de tu casa de apuestas</label></div>
          <div class="stepper">
            <button id="lineDown" aria-label="Bajar la línea 1">−</button>
            <input id="line" inputmode="decimal" value="${esc(st.line)}" aria-describedby="lineHint">
            <button id="lineUp" aria-label="Subir la línea 1">+</button>
          </div>
          <div class="hint" id="lineHint"></div>
          <details class="odds" id="odds"${st.oddsOpen || st.oOver || st.oUnder ? " open" : ""}>
            <summary>Momios <span>(opcional)</span></summary>
            <div class="fields">
              <div class="field"><label for="oOver">Momio MÁS</label><input id="oOver" inputmode="decimal" placeholder="ej. 1.87" value="${esc(st.oOver)}"></div>
              <div class="field"><label for="oUnder">Momio MENOS</label><input id="oUnder" inputmode="decimal" placeholder="ej. -115" value="${esc(st.oUnder)}"></div>
            </div>
          </details>
        </section>
        <div id="res" style="display:flex;flex-direction:column;gap:20px"></div>
      </main>
    </div>`;

    // Eventos
    view.querySelectorAll("[data-game]").forEach((b) => b.addEventListener("click", () => { setGame(today[+b.dataset.game], false); renderAll(); }));
    $("#manualBtn").addEventListener("click", () => {
      if (!st.manual) { st.manual = true; } else if (today.length) { setGame(today[0], false); }
      renderAll();
    });
    const mA = $("#mAway"), mH = $("#mHome");
    if (mA) {
      const upd = () => { if (mA.value === mH.value) return; setGame({ away: mA.value, home: mH.value }, true); renderAll(); };
      mA.addEventListener("change", upd); mH.addEventListener("change", upd);
    }
    view.querySelectorAll("[data-team]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.team !== st.team) { setTeam(b.dataset.team); renderAll(); } }));
    view.querySelectorAll("[data-pid]").forEach((b) => b.addEventListener("click", () => { st.pid = +b.dataset.pid; st.showAll = false; st.line = suggestLine(); st.lineAuto = true; renderAll(); }));
    view.querySelectorAll("[data-n2]").forEach((b) => b.addEventListener("click", () => setN(+b.dataset.n2)));
    const more = $("#plMore");
    if (more) more.addEventListener("click", () => { st.showAll = !st.showAll; renderAll(); });
    const bump = (d) => { const v = parseFloat(String(st.line).replace(",", ".")); st.line = (isFinite(v) ? Math.max(0.5, v + d) : 0.5).toFixed(1); st.lineAuto = false; $("#line").value = st.line; renderResult(); };
    $("#lineDown").addEventListener("click", () => bump(-1));
    $("#lineUp").addEventListener("click", () => bump(1));
    $("#odds").addEventListener("toggle", (e) => { st.oddsOpen = e.target.open; });
    view.querySelectorAll("[data-stat]").forEach((b) => b.addEventListener("click", () => { st.stat = b.dataset.stat; st.line = suggestLine(); st.lineAuto = true; renderAll(); }));
    $("#line").addEventListener("input", (e) => { st.line = e.target.value; st.lineAuto = false; renderResult(); });
    $("#oOver").addEventListener("input", (e) => { st.oOver = e.target.value; renderResult(); });
    $("#oUnder").addEventListener("input", (e) => { st.oUnder = e.target.value; renderResult(); });

    renderResult();
  }

  // ---------- Resultado + explicaciones ----------
  function renderResult() {
    const res = $("#res");
    const p = player();
    const sd = statDef();
    const hint = $("#lineHint");
    hint.textContent = st.lineAuto ? `Sugerida según sus últimos ${st.n} partidos. Cámbiala por la de tu casa (con − y + o escribiéndola).` : "";
    if (!p) { res.innerHTML = `<div class="card">Este equipo no tiene jugadores con partidos esta temporada.</div>`; return; }
    const line = parseFloat(String(st.line).replace(",", "."));
    if (!isFinite(line)) { res.innerHTML = `<div class="card">Escribe la línea (por ejemplo 24.5) para ver el análisis.</div>`; return; }

    const o = opp(), home = isHome();
    const m = model(p, sd, o, home, line);
    const over = m.pOver >= 0.5;
    const pp = over ? m.pOver : 1 - m.pOver;
    const sideTxt = over ? "MÁS" : "MENOS";
    const dec = parseOdds(over ? st.oOver : st.oUnder);
    const fair = 1 / pp;
    const ev = dec ? pp * dec - 1 : null;

    let lvl;
    if (m.nGames < 5) lvl = "mid";
    else if (dec) lvl = pp >= 0.57 && ev >= 0.02 ? "good" : (pp < 0.53 || ev < -0.02 ? "bad" : "mid");
    else lvl = pp >= 0.6 ? "good" : pp >= 0.54 ? "mid" : "bad";
    const title = { good: "BUENA APUESTA", mid: "APUESTA DUDOSA", bad: "MEJOR EVÍTALA" }[lvl];
    const pick = lvl === "bad"
      ? `Sin ventaja clara. Si apuestas, mejor <b>${sideTxt} de ${r1(line)} ${sd.unit}</b>`
      : `Apuesta a <b>${sideTxt} de ${r1(line)} ${sd.unit}</b>`;

    let oddsTile;
    if (dec) {
      const verdict = ev >= 0.02 ? ["Sí conviene", "good"] : ev > -0.02 ? ["Está justo", ""] : ["No conviene", "bad"];
      oddsTile = `<div class="tile"><span class="k">Tu momio ${esc((over ? st.oOver : st.oUnder).trim())}</span><span class="v ${verdict[1]}">${verdict[0]}</span><span class="s">conviene desde ${fmtDec(fair)} (${toAmerican(fair)})</span></div>`;
    } else {
      const otherGiven = parseOdds(over ? st.oUnder : st.oOver);
      oddsTile = `<div class="tile"><span class="k">${otherGiven ? `Falta tu momio ${sideTxt} · mínimo` : `Momio mínimo para ${sideTxt}`}</span><span class="v">${fmtDec(fair)}</span><span class="s">${toAmerican(fair)} · si te pagan más, conviene</span></div>`;
    }

    const lightCls = { good: "g", mid: "m", bad: "b" }[lvl];
    const verdictHTML = `
    <section class="verdict ${lvl === "good" ? "" : lvl}" aria-labelledby="s3" aria-live="polite">
      <div class="step" id="s3"><b>3</b>Resultado</div>
      <div class="vtop">
        <div><div class="vtitle">${title}</div><div class="vpick">${pick}</div></div>
        <div class="light" role="img" aria-label="Semáforo: ${title.toLowerCase()}">
          <span class="${lvl === "good" ? "on " + lightCls : ""}">Buena</span>
          <span class="${lvl === "mid" ? "on " + lightCls : ""}">Dudosa</span>
          <span class="${lvl === "bad" ? "on " + lightCls : ""}">Evítala</span>
        </div>
      </div>
      <div class="tiles">
        <div class="tile"><span class="k">Acierta</span><span class="v">${Math.round(pp * 10)} de 10</span><span class="s">veces (${Math.round(pp * 100)} %)</span></div>
        <div class="tile"><span class="k">Esperamos</span><span class="v">≈ ${r1(m.proj)}</span><span class="s">${sd.unit} · la línea es ${r1(line)}</span></div>
        ${oddsTile}
      </div>
      ${(() => { const i = injOf(p.id); if (!i) return inactive(p) ? `<div class="alert dtd">Ojo: no juega desde el ${gDate(lastDate(p))}. Revisa si está lesionado antes de apostar.</div>` : "";
        const ii = injInfo(i); return `<div class="alert ${ii.lvl}"><b>${ii.lvl === "out" ? "No apuestes todavía:" : "Ojo:"}</b> ${esc(p.n)} aparece como <b>${ii.txt}</b>${i.part ? ` (${esc(partEs(i.part))})` : ""} en el reporte de lesiones.</div>`; })()}
      ${m.nGames < 8 ? `<div class="note">Tiene pocos partidos esta temporada (${m.nGames}); el cálculo es menos seguro.</div>` : ""}
    </section>`;

    res.innerHTML = verdictHTML + injuriesHTML() + `<div class="row2">${whyHTML(p, sd, m, o, home, line, over)}${rivalHTML(p, sd, m, o)}</div>` + gamesHTML(p, sd, m, o, line);

    res.querySelectorAll("[data-n]").forEach((b) => b.addEventListener("click", () => setN(+b.dataset.n)));
    res.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { st.filter = b.dataset.f; renderResult(); }));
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
  function showUpdated() {
    const el = $("#updated");
    const d = new Date(D.updated);
    const txt = isNaN(d) ? "" : d.toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    el.innerHTML = `Actualizado: ${esc(txt)}${D.demo ? `<span class="demo-tag">DATOS DE PRUEBA</span>` : ""}`;
  }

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
    D.injuries = D.injuries || [];
    D.injById = new Map(D.injuries.filter((i) => i.id).map((i) => [i.id, i]));
    D.latest = Math.max(0, ...D.players.map((p) => (p.g.length ? p.g[p.g.length - 1][0] : 0)));
    D.players.forEach((p) => { byId.set(p.id, p); if (!byTeam.has(p.t)) byTeam.set(p.t, []); byTeam.get(p.t).push(p); });
    showUpdated();
    const today = (D.today || []).filter((g) => D.teams[g.home] && D.teams[g.away]);
    D.today = today;
    if (today.length) setGame(today[0], false);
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
    renderAll();
  }

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready((d) => start(d || {}));
  else start((hot && hot.data) || {});
})();
