/* Props NBA · Pestaña Props: diseño general de la página y tarjeta del jugador. */
"use strict";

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
  <div id="sSlot" class="sslot">${st.tab === "player" ? `<button class="acbtn${st.acOpen ? " on" : ""}" id="acBtn" aria-label="Aciertos de la app">📊 <span>${acBtnTxt()}</span></button>` : ""}</div>
  <div class="layout">
    <aside class="side"${st.tab === "ia" || (st.tab === "player" && st.acOpen) ? " hidden" : ""}>
      ${st.tab === "game" || st.tab === "odds" ? `<div class="bmode gmode" role="group" aria-label="Ver">${[["hoy", `${slateDate().toDateString() === new Date().toDateString() ? "Hoy" : slateDate().toDateString() === new Date(Date.now() + 864e5).toDateString() ? "Mañana" : "Partidos"} · ${esc(slateDate().toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " "))}`], ["cal", `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Calendario`]].map(([k, l]) => `<button data-gm="${k}" aria-pressed="${((st.tab === "odds" ? st.oMode : st.gMode) || "hoy") === k}">${l}</button>`).join("")}</div>` : ""}
      ${(st.tab === "game" && st.gMode === "cal") || (st.tab === "odds" && st.oMode === "cal") ? "" : gSel}
      <div class="games" id="gamesList"${st.gOpen && !(st.tab === "game" && st.gMode === "cal") && !(st.tab === "odds" && st.oMode === "cal") ? "" : " hidden"}>
        ${gameBtns || `<div class="empty">No hay partidos hoy. Elige los equipos a mano.</div>`}
        <button class="linkbtn" id="manualBtn" aria-expanded="${st.manual}">${st.manual ? "Partido elegido a mano" : "Otro partido…"}</button>
      </div>
      ${manualForm}
    </aside>

    <main class="main">
      ${st.tab !== "player" ? `<div id="gview" style="display:flex;flex-direction:column;gap:20px"></div>` : st.acOpen ? `<div id="acView" style="display:flex;flex-direction:column;gap:12px"></div>` : `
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
  if (st.tab === "player") { $("#sSlot").insertBefore(sb, $("#acBtn")); sb.hidden = false; } else { sb.hidden = true; document.body.appendChild(sb); }
  const acB = $("#acBtn");
  if (acB) acB.addEventListener("click", () => { st.acOpen = !st.acOpen; renderAll(); window.scrollTo(0, 0); });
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
  if (st.acOpen) { renderAciertos(); return; }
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
// Reloj de ESPN a minutos: "7:32" = 7.53; con menos de 1 minuto viene en segundos ("22.2")
const clkMin = (c) => { const t = String(c || "0:00"); if (t.includes(":")) { const [a, b] = t.split(":").map((x) => parseFloat(x) || 0); return a + b / 60; } return (parseFloat(t) || 0) / 60; };
const clkTxt = (c) => { const t = String(c || ""); if (!t || t.includes(":")) return t; const s0 = Math.floor(parseFloat(t) || 0); return `0:${String(s0).padStart(2, "0")}`; };
function renderResult() {
  const res = $("#res");
  const p = player();
  const sd = statDef();
  const hint = $("#lineHint");
  const bk = bookOf(st.pid, st.stat);
  // Etiqueta de la línea: principal, alterna o no está en DraftKings
  const bkN0 = String(D.oddsBook || "Casa").replace(/^Draft Kings$/i, "DraftKings");
  const lv = parseFloat(String(st.line).replace(",", "."));
  const alt = bk && isFinite(lv) ? (bk.alt || []).find((x) => Math.abs(x[0] - lv) < 0.01) : null;
  let hk = "";
  if (bk && bk.main && st.oddsAuto && Math.abs(lv - bk.main[0]) < 0.01) { hint.textContent = `línea ${bkN0} · ${fmtDec(bk.main[1])} / ${fmtDec(bk.main[2])}`; hk = "dk"; }
  else if (alt && st.oddsAuto) { hint.textContent = `alterna ${bkN0} · Más ${fmtDec(alt[1])}`; hk = "alt"; }
  else if (st.lineAuto) hint.textContent = "sugerida · pon la de tu casa";
  else if (bk && st.oddsAuto) { hint.textContent = `no está en ${bkN0} · tu línea`; hk = "no"; }
  else hint.textContent = "tu línea";
  hint.className = hint.className.replace(/\s*lh-\w+/g, "") + (hk ? " lh-" + hk : "");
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
  const preOver = over;
  // ---------- Props en vivo: lo que lleva + proyección hasta el final (ESPN cada 20 s) + Kalshi en vivo ----------
  const liveHTML = (() => {
    const g = gCur, lb = g && liveBox[g.id];
    if (!g || !lb || !g.utc || Date.parse(g.utc) > Date.now()) return "";
    const state = lb.state, done = !!(lb.done || g.done);
    if (state !== "in" && !done) return "";
    const ck = lb.clk || {}, P0 = ck.p || 0;
    const cl = Math.max(0, Math.min(12, clkMin(ck.c)));
    const Ttot = 48 + Math.max(0, P0 - 4) * 5;
    const mp0 = lb.ps && lb.ps[p.id] ? lb.ps[p.id][3] || 0 : 0;   // sin reloj todavía: se estima por sus minutos jugados
    const E0 = done ? Ttot : P0 <= 0 ? Math.min(47, mp0 / 0.7) : P0 <= 4 ? (P0 - 1) * 12 + (12 - cl) : 48 + (P0 - 5) * 5 + (5 - cl);
    const E = Math.max(0, Math.min(Ttot, E0));   // nunca fuera de 0..fin del partido
    const qTxt = done ? "Final" : P0 <= 0 ? "cargando reloj…" : cl <= 0.001 && ck.c ? (P0 === 2 ? "Medio tiempo" : P0 <= 4 ? `Fin del Q${P0}` : "Fin del tiempo extra") : P0 <= 4 ? `Q${P0} ${clkTxt(ck.c)}` : `T. extra ${clkTxt(ck.c)}`;
    const scoreTxt = ck.h != null ? `${esc(g.away)} ${ck.a} – ${ck.h} ${esc(g.home)}` : "";
    const ps = lb.ps && lb.ps[p.id];
    const head = `<div class="lvh"><span>${done ? "" : `<i class="lvdot"></i>`}${done ? "Terminó" : "En vivo"} · ${qTxt}</span><b>${scoreTxt}</b></div>`;
    if (!ps || !(ps[3] > 0)) return `<section class="pcard pclive">${head}<p class="lvwait">${done ? `${esc(p.n)} no jugó en este partido.` : `${esc(p.n)} todavía no entra a la cancha. En cuanto juegue, aquí sale lo que lleva y su proyección.`}</p></section>`;
    const cur = val(ps, sd), mp = ps[3], pf = ps[10], fg = ps[11];
    const mExp = Math.max(8, avg(p.g.slice(-10).map((x) => x[3])) || 24);
    const preRate = m.proj / mExp;
    // Minutos que le quedan: mezcla su reparto normal con lo que va jugando hoy; con 5 faltas juega menos
    const share = Math.min(0.95, (mp + 12 * (mExp / 48)) / (E + 12));
    let remMin = done ? 0 : Math.max(0, share * (Ttot - E));
    if (!done && pf >= 5 && E < 44) remMin *= 0.7;
    // En la cancha o en la banca (cambios de ESPN) y cómo cambia lo que le queda por jugar
    const gm = (pp, c) => { const r = clkMin(c); return pp <= 4 ? (pp - 1) * 12 + (12 - r) : 48 + (pp - 5) * 5 + (5 - r); };
    const oc = lb.oc && lb.oc[p.id];
    const brk = !done && P0 > 0 && !!ck.c && cl <= 0.001;   // descanso entre cuartos: nadie está en la cancha
    const onC = oc && !brk ? oc[0] === 1 : null, since = oc ? gm(oc[1], oc[2]) : null, sat = oc && !onC ? Math.max(0, E - since) : 0;
    const mar = ck.h != null ? Math.abs(ck.h - ck.a) : 0, isStar = mExp >= 28;
    let ocWhy = "";
    if (!done && onC === false) {
      if (P0 >= 4 && mar >= 18 && E >= 40) { remMin *= 0.25; ocWhy = "Partido decidido y está en la banca: casi seguro ya no regresa."; }
      else if (pf >= 4 && P0 <= 3) { remMin *= 0.8; ocWhy = "Está sentado con 4 faltas: puede jugar menos."; }
      else if (sat >= 8 && P0 >= 4) { remMin *= 0.75; ocWhy = "Lleva rato en la banca en el último cuarto."; }
    } else if (!done && onC === true && P0 >= 4 && mar <= 8 && isStar) { remMin = Math.min(Ttot - E, remMin * 1.12); ocWhy = "Partido cerrado y está en la cancha: suele jugar el final."; }
    // Su ritmo: lo de hoy, jalado hacia su ritmo normal (con pocos minutos pesa más lo normal)
    const rate = (cur + 15 * preRate) / (mp + 15);
    const remExp = rate * remMin, proj = cur + remExp;
    const CF = { PTS: 2.3, REB: 1.4, AST: 1.5, FG3M: 1.2, PR: 2.6, PRA: 2.8 }[sd.k] || 1.6;
    const sdR = Math.sqrt(Math.max(0.01, remExp * CF + Math.pow(0.15 * remExp, 2) + Math.pow(rate * 0.25 * remMin, 2)));   // + duda de cuántos minutos juega
    const pOurs = cur > line ? 1 : remMin <= 0.05 ? 0 : 1 - Phi((line - cur - remExp) / sdR);
    // Kalshi en vivo: su precio a esta línea (interpolado entre sus líneas)
    // Kalshi EN VIVO: solo precios de durante el partido y recientes (menos de 3 min); los de antes del partido no se usan aquí
    const kLiveOk = D.kalshiLiveUpdated && Date.now() - Date.parse(D.kalshiLiveUpdated) < 180000;
    const kp = kLiveOk && gCur && D.kalshiLive && D.kalshiLive[gCur.id] && D.kalshiLive[gCur.id].props && D.kalshiLive[gCur.id].props[String(p.id)];
    const kl = kp && kp[sd.k] ? kp[sd.k].slice().sort((a, b) => a[0] - b[0]) : null;
    let pK = null;
    if (!done && cur <= line && kl && kl.length && line >= kl[0][0] && line <= kl[kl.length - 1][0]) {
      for (let i = 0; i < kl.length; i++) { if (Math.abs(kl[i][0] - line) < 0.01) { pK = kl[i][1]; break; }
        if (i && kl[i][0] > line) { const [x0, y0] = kl[i - 1], [x1, y1] = kl[i]; pK = y0 + ((line - x0) / (x1 - x0)) * (y1 - y0); break; } }
    }
    const pAll = pK != null ? 0.5 * pOurs + 0.5 * pK : pOurs;
    if (![pAll, proj, remMin, remExp].every(isFinite)) return `<section class="pcard pclive">${head}<p class="lvwait">Actualizando el reloj del partido…</p></section>`;
    const ov = pAll >= 0.5, pSide = ov ? pAll : 1 - pAll, pct = Math.round(pSide * 100);
    const lvC2 = pct >= 60 ? "hi" : pct >= 52 ? "md" : "lo";
    const sideT = ov ? "Más" : "Menos";
    const unit = { PTS: "pts", REB: "reb", AST: "ast", FG3M: "triples", PR: "p+r", PRA: "p+r+a" }[sd.k] || "";
    // Barra: lo que lleva, la línea y la proyección
    const top = Math.max(line * 1.25, proj * 1.1, cur * 1.05, 1), X = (v) => Math.max(0, Math.min(100, (v / top) * 100));
    const preTxt = `${Math.round((preOver ? m.pOver : 1 - m.pOver) * 100)}% ${preOver ? "Más" : "Menos"}`;
    const need = Math.max(0, Math.floor(line - cur) + 1);   // lo que le falta para pasar la línea
    const stChip = done ? `<span class="lvchip fin">Terminó</span>` : brk ? `<span class="lvchip fin">⏸ Descanso</span>` : onC == null ? "" : `<span class="lvchip ${onC ? "on" : "off"}">${onC ? "🟢 En la cancha" : "🪑 En la banca"}</span>`;
    const who = `<div class="lvwho">${photo(p.id, p.n, "pa")}<div><b>${esc(p.n)}</b><small>${esc(sd.label)} · línea ${r1(line)}</small></div>${stChip}</div>`;
    // 1) La respuesta en grande
    let big;
    if (cur > line) big = `<div class="lvbig ok"><div><b>✓ ${done ? "Se dio" : "Ya se dio"} el MÁS</b><small>${done ? "Hizo" : "Lleva"} <b>${r1(cur)} ${unit}</b> · la línea era ${r1(line)}</small></div></div>`;
    else if (done) big = cur < line ? `<div class="lvbig ok"><div><b>✓ Se dio el MENOS</b><small>Hizo <b>${r1(cur)} ${unit}</b> · la línea era ${r1(line)}</small></div></div>` : `<div class="lvbig eq"><div><b>Se devuelve</b><small>Hizo justo la línea (${r1(line)})</small></div></div>`;
    else big = `<div class="lvbig ${ov ? "ok" : "no"}"><div><small>La IA dice</small><b>${ov ? "MÁS" : "MENOS"} de ${r1(line)}</b><small>Esperamos que termine con ~${Math.round(proj)} ${unit}</small></div><em>${pct}%<small>de que se dé</small></em></div>`;
    // 2) Su avance
    const prog = done || cur > line ? "" : `<div class="lvprog"><div class="lvph"><b>${r1(cur)}</b><span>de ${r1(line)} ${unit}</span><i>le ${need === 1 ? "falta" : "faltan"} ${need}</i></div>
      <div class="lvtrk"><i class="cur" style="width:${X(cur)}%"></i><i class="prj" style="left:${X(cur)}%;width:${Math.max(0, X(proj) - X(cur))}%"></i><u style="left:${X(line)}%"></u></div>
      <div class="lvlg"><span>■ lleva</span><span class="ln">| línea ${r1(line)}</span><span class="pj">■ esperamos ~${r1(proj)}</span></div></div>`;
    // 3) Una frase que lo explica
    let why = "";
    if (!done && cur <= line) {
      why = ocWhy ? ocWhy + " " : "";
      why += remMin < 0.5 ? "Ya casi no le queda tiempo de juego." : `Le ${need === 1 ? "falta" : "faltan"} <b>${need} ${unit}</b> y le quedan unos <b>${Math.round(remMin)} min</b>: a su ritmo esperamos <b>${r1(remExp)}</b> más.`;
      if (ov !== preOver) why += ` Antes del partido la IA veía ${preOver ? "Más" : "Menos"}; ahora cambió a <b>${ov ? "Más" : "Menos"}</b>.`;
    } else if (!done && cur > line) why = "El Más ya se cumplió aunque falte tiempo.";
    else why = `Antes del partido la IA veía <b>${preTxt}</b>${(preOver ? cur > line : cur < line) ? ": acertó" : ": no se dio"}.`;
    // 3a) Líneas sugeridas en vivo: las más seguras (80%+) y las que pagan 1.70 o más
    let sgHTML = "";
    if (!done && remMin > 0.5) {
      const pAtS = (L) => (cur > L ? 1 : 1 - Phi((L - cur - remExp) / sdR));
      const lo0 = Math.floor(cur) + 0.5, Ls = [];
      for (let L = lo0; L <= cur + remExp + 3 * sdR + 1; L += 1) Ls.push(L);
      const P = Ls.map((L) => ({ L, o: pAtS(L), u: 1 - pAtS(L) }));
      const safeO = P.filter((x) => x.o >= 0.8 && x.L > cur).pop();
      const safeU = P.find((x) => x.u >= 0.8);
      const midO = P.filter((x) => x.o >= 0.52 && x.o <= 0.59).sort((a, b) => b.o - a.o)[0];
      const midU = P.filter((x) => x.u >= 0.52 && x.u <= 0.59).sort((a, b) => b.u - a.u)[0];
      const fair = (p0) => (Math.ceil((1 / p0) * 100) / 100).toFixed(2);
      // Kalshi con valor y cuota 1.70+
      let kv = null;
      if (kl && kl.length) kl.filter((x) => x[0] > cur).forEach((x) => [["Más", x[1], pAtS(x[0])], ["Menos", 1 - x[1], 1 - pAtS(x[0])]].forEach(([sdn, kpp, ia]) => {
        if (kpp > 0.02 && 1 / kpp >= 1.7 && ia - kpp >= 0.08 && ia >= 0.4 && (!kv || ia - kpp > kv.ia - kv.k)) kv = { sd: sdn, L: x[0], k: kpp, ia };
      }));
      const row = (cls, tag, sdn, L, p0, sub, right) => `<button data-kline="${L}" class="lvsg ${cls}"><div><em>${tag}</em><b>${sdn} de ${r1(L)}</b><small>${sub}</small></div><span><b>${Math.round(p0 * 100)}%</b><small>${right}</small></span></button>`;
      const seg = [], alt = [];
      if (safeO) seg.push(row("o", "SEGURA · MÁS", "Más", safeO.L, safeO.o, `Le faltan ${Math.floor(safeO.L - cur) + 1} ${unit} · quedan ~${Math.round(remMin)} min`, `cuota justa ${fair(safeO.o)}`));
      if (safeU) seg.push(row("u", "SEGURA · MENOS", "Menos", safeU.L, safeU.u, `Se pierde solo si hace ${Math.floor(safeU.L - cur) + 1} ${unit} más`, `cuota justa ${fair(safeU.u)}`));
      if (kv) alt.push(row("v", "★ CON VALOR · KALSHI", kv.sd, kv.L, kv.ia, `Kalshi la paga ${(1 / kv.k).toFixed(2)} (${Math.round(kv.k * 100)}%) · la IA ve ${Math.round(kv.ia * 100)}%`, `paga ${(1 / kv.k).toFixed(2)}`));
      if (midO && !(kv && kv.sd === "Más" && Math.abs(kv.L - midO.L) < 0.01)) alt.push(row("o", "MÁS · PARA TU CASA", "Más", midO.L, midO.o, `Vale la pena si tu casa paga ${fair(midO.o)} o más`, `pide ${fair(midO.o)}+`));
      if (midU && !(kv && kv.sd === "Menos" && Math.abs(kv.L - midU.L) < 0.01)) alt.push(row("u", "MENOS · PARA TU CASA", "Menos", midU.L, midU.u, `Vale la pena si tu casa paga ${fair(midU.u)} o más`, `pide ${fair(midU.u)}+`));
      if (seg.length || alt.length) sgHTML = `<div class="lvsgs"><b class="lvsgt">Líneas sugeridas ahora</b>${seg.join("")}${alt.length ? `<div class="lvsgh">Cuota 1.70 o más <small>· ganan más de lo que pierden, pero no son seguras</small></div>${alt.join("")}` : ""}</div>`;
    }
    // 3b) Líneas de Kalshi en vivo de este jugador, lado Más o Menos (el "No" de Kalshi = Menos)
    let kHTML = "";
    if (!done && kl && kl.length) {
      const kSide = st.kSide === "o" || st.kSide === "u" ? st.kSide : ov ? "o" : "u", isO = kSide === "o";
      const pAt = (L) => (cur > L ? 1 : remMin <= 0.05 ? 0 : 1 - Phi((L - cur - remExp) / sdR));
      let ks = kl.filter((x) => x[0] > cur && x[1] >= 0.04 && x[1] <= 0.96).map((x) => { const pa = pAt(x[0]); return { L: x[0], k: isO ? x[1] : 1 - x[1], ia: isO ? pa : 1 - pa }; });
      ks = ks.sort((a, b) => Math.abs(a.L - proj) - Math.abs(b.L - proj)).slice(0, 4).sort((a, b) => a.L - b.L);
      const best = ks.filter((x) => x.ia - x.k >= 0.08 && x.ia >= 0.4).sort((a, b) => (b.ia - b.k) - (a.ia - a.k))[0];
      if (ks.length) {
        const q = (p0) => { const d = 1 / p0; return d < 10 ? d.toFixed(2) : d.toFixed(1); };
        const sw = isO ? "Más" : "Menos";
        kHTML = `<div class="lvk"><div class="lvkh"><b>Kalshi en vivo <small class="lvkt">· hace ${Math.max(1, Math.round((Date.now() - Date.parse(D.kalshiLiveUpdated)) / 1000))} s</small></b><div class="lvks" role="group" aria-label="Lado"><button data-kside="o" aria-pressed="${isO}">Más</button><button data-kside="u" aria-pressed="${!isO}" class="un">Menos</button></div></div>
          <div class="lvkr">${ks.map((x) => { const mine = Math.abs(x.L - line) < 0.01, val = best && x === best;
            return `<button data-kline="${x.L}" class="${mine ? "mine" : val ? "val" : ""}">${mine ? "<em>TU LÍNEA</em>" : val ? "<em>CON VALOR</em>" : ""}<b>${sw} ${r1(x.L)}</b><span class="q">cuota ${q(x.k)}</span><span class="k">Kalshi ${Math.round(x.k * 100)}%</span><span class="i">IA ${Math.round(x.ia * 100)}%</span></button>`; }).join("")}</div>
          ${best ? `<small><b>${sw} ${r1(best.L)}</b> tiene valor: paga <b>${q(best.k)}</b> (Kalshi ${Math.round(best.k * 100)}%) y la IA le da ${Math.round(best.ia * 100)}%.</small>` : `<small>Toca una línea para usarla.</small>`}</div>`;
      }
    }
    // 4) Lo técnico, escondido
    const dt = (k, v) => `<div><small>${k}</small><b>${v}</b></div>`;
    const det = `<details class="lvdet"><summary>Ver detalles</summary><div class="lvdg">
      ${dt("Minutos jugados", Math.round(mp))}${dt("Faltas", pf != null ? pf : "—")}${dt("Tiros", fg ? fg.replace("-", " de ") : "—")}
      ${done ? "" : dt("Le quedan", `~${Math.round(remMin)} min`) + dt("Su ritmo", `${rate.toFixed(2)} por min`)}
      ${!done && cur <= line ? dt("Nuestro cálculo", `${Math.round((ov ? pOurs : 1 - pOurs) * 100)}% ${sideT}`) + dt("Kalshi en vivo", pK != null ? `${Math.round((ov ? pK : 1 - pK) * 100)}% ${sideT}` : "sin línea") : ""}
      ${dt("Antes del partido", `${preTxt} de ${r1(line)}`)}
      ${onC != null && !done ? dt(onC ? "En la cancha desde" : "En la banca desde", `${oc[1] <= 4 ? "Q" + oc[1] : "T. extra"} ${esc(clkTxt(oc[2]))}`) : ""}</div>
      ${info(`<p>La proyección suma lo que lleva y lo que esperamos en lo que le queda: sus minutos normales y su ritmo de hoy. También ve si está en la cancha o en la banca: sentado con 4 faltas, mucho rato en la banca en el último cuarto o con el partido decidido le quita minutos; en un final cerrado, a los titulares les suma.</p><p>${pK != null ? "El % mezcla mitad nuestro cálculo y mitad Kalshi en vivo." : "Kalshi no tiene esta línea en vivo: el % es solo nuestro cálculo."} La línea es la de antes del partido. Se actualiza solo cada 20 segundos.</p>`)}</details>`;
    return `<section class="pcard pclive${done ? " fin" : ""}" aria-live="polite">${head}${who}${big}${prog}<div class="lvwhy"><span aria-hidden="true">💬</span><span>${why}</span></div>${sgHTML}${kHTML}${det}</section>`;
  })();
  const verdictHTML = `
  <section class="pcard pcard3" aria-live="polite">
    <div class="pch">
      ${photo(p.id, p.n, "pa")}
      <div class="pcn"><b>${esc(p.n)}</b><small>${vsTxt}</small></div>
      ${ii ? `<span class="ptag ${ii.lvl}">${esc(ii.txt)}</span>` : starterOf(p) === "yes" ? `<span class="ptag ok">✓ Titular</span>` : starterOf(p) === "no" ? `<span class="ptag no">Banca</span>` : ""}
    </div>
    <div class="pcm">
      <div><div class="pck">${esc(sd.label)}${liveHTML ? " · antes del partido" : ""}</div><div class="pcl">${over ? "Más" : "Menos"} de ${r1(line)}</div></div>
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

  res.innerHTML = liveHTML + verdictHTML + (st.whyOpen ? `<div class="row2" id="whyBox">${whyHTML(p, sd, m, o, home, line, over)}${rivalHTML(p, sd, m, o)}</div>` + gamesHTML(p, sd, m, o, line) : "") + injuriesHTML();
  const wb = $("#whyBtn"); if (wb) wb.addEventListener("click", () => { st.whyOpen = !st.whyOpen; keepScroll(renderResult); });
  const ti = $("#toIA"); if (ti) ti.addEventListener("click", () => {
    st.ia.mlegs = st.ia.mlegs || [];
    if (!st.ia.mlegs.some((x) => x.pid === p.id && x.k === sd.k)) st.ia.mlegs.push({ pid: p.id, k: sd.k, line, side: over ? "o" : "u" });
    st.ia.manual = true; st.ia.view = null; st.ia.val = false; st.ia.sec = "gen"; st.tab = "ia"; renderAll(); window.scrollTo(0, 0);
  });

  res.querySelectorAll("[data-kside]").forEach((b) => b.addEventListener("click", () => { st.kSide = b.dataset.kside; keepScroll(renderResult); }));
  res.querySelectorAll("[data-kline]").forEach((b) => b.addEventListener("click", () => { st.line = (+b.dataset.kline).toFixed(1); st.lineAuto = false; syncOdds(); keepScroll(renderAll); }));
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
    <div class="rival-head"><div class="shield" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg></div>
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
