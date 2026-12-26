/* Props NBA · Pestaña Análisis IA: pronóstico, cuartos, cuotas, medio tiempo, historial y calendario. */
"use strict";

// ---------- Pronóstico del partido ----------
// Puntos por partido de los jugadores que faltarán, contando sus últimos 10 partidos de equipo (0 si no jugó).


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
  const L = (a && a.lines) || h.lines || {}, p = shownPred(h), r = h.res;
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
// Líderes de un partido pasado: lo que de verdad hizo cada jugador y cómo salió su prop (data/aciertos.json)
const PSTAT = [["PTS", "Puntos"], ["REB", "Rebotes"], ["AST", "Asistencias"], ["FG3M", "Triples"], ["PR", "P+R"], ["PRA", "P+R+A"]];
function pastLeaders(gid) {
  const G = D.aciertos && D.aciertos.games && D.aciertos.games[gid];
  return G && Array.isArray(G.p) ? G.p.filter((x) => x[6] != null) : [];
}
function pastLeadersHTML(gid, h) {
  const ps = pastLeaders(gid);
  if (!ps.length) return `<section class="card"><h2>Líderes</h2><p class="note">De este partido no quedaron guardadas las props de los jugadores.</p></section>`;
  const k = PSTAT.some(([x]) => x === st.plK) ? st.plK : "PTS", lbl = PSTAT.find(([x]) => x === k)[1];
  const tm = st.plT === h.home || st.plT === h.away ? st.plT : h.away;
  const rows = ps.filter((x) => x[1] === k).map((x) => { const pl = byId.get(+x[0]); return { x, pl, t: pl ? pl.t : null }; }).filter((r) => r.pl);
  const ofT = (t) => rows.filter((r) => r.t === t).sort((a, b) => b.x[6] - a.x[6]);
  const list = ofT(tm).slice(0, 4), lead = list[0];
  const graded = rows.filter((r) => r.x[7] === 0 || r.x[7] === 1), okN = graded.filter((r) => r.x[7] === 1).length;
  const top = k === "PTS" ? (() => { const p = shownPred(h); return p && p.top && h.res && h.res.top ? { ok: p.top.id === h.res.top.id, said: p.top.n, real: `${h.res.top.n}, ${h.res.top.pts}` } : null; })() : null;
  return `<section class="card plead">
    <div class="pleadh"><h2>Líderes</h2><label class="lsel"><span class="sr">Estadística</span><select id="plK">${PSTAT.map(([x, l]) => `<option value="${x}"${x === k ? " selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <div class="pltiles">
      ${top ? `<div class="${top.ok ? "ok" : "ko"}"><small>Líder del partido</small><b>${top.ok ? "✓ Acertó" : "✕ Falló"}</b><span>IA: ${esc(top.said)} · fue ${esc(top.real)}</span></div>` : ""}
      ${graded.length ? `<div class="${okN / graded.length >= 0.5 ? "ok" : "ko"}"><small>Props de ${esc(lbl.toLowerCase())}</small><b>${okN / graded.length >= 0.5 ? "✓" : "✕"} ${okN} de ${graded.length}</b><span>acertadas en el partido</span></div>` : ""}
    </div>
    <div class="lteams" role="group" aria-label="Equipo">${[h.away, h.home].map((t) => `<button data-plt="${t}" aria-pressed="${t === tm}">${photoTeam(t)}${esc(teamName(t))}</button>`).join("")}</div>
    <div class="plrows">${list.length ? list.map((r) => { const x = r.x, hit = x[7] === 1, miss = x[7] === 0;
      return `<div class="plrow">${photo(r.pl.id, r.pl.n, "pa")}<div><b>${esc(r.pl.n)}${r === lead ? ` <em>✓ líder</em>` : ""}</b><small>${x[3] === "o" ? "Más" : "Menos"} de ${r1(x[2])} · IA ${Math.round(x[4] * 100)}%${hit ? ` · <i class="ok">✓ cumplió</i>` : miss ? ` · <i class="ko">✕ no cumplió</i>` : ""}</small></div><span class="${r === lead ? "lead" : ""}">${x[6]}<small>${({ PTS: "pts", REB: "reb", AST: "ast", FG3M: "triples", PR: "p+r", PRA: "p+r+a" })[k]}</small></span></div>`; }).join("") : `<p class="note">Sin props de ${esc(lbl.toLowerCase())} de este equipo.</p>`}</div>
    <small class="cuhelp l">Verde = el que de verdad fue líder de su equipo. El % y la línea son la prop que dio la app antes del partido.</small>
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
    const half = a && a.half ? halfCardHTML({ g: { id: st.pGid, home: h.home, away: h.away, done: true }, P: { home: h.home, away: h.away, poss: 98 }, QP: { T: shownPred(h).ph + shownPred(h).pa, M: shownPred(h).ph - shownPred(h).pa }, QM: null, GL: a.lines || h.lines, H: H2, A: A2, hf: a.half, K0: a.k, past: true }) : "";
    // Resumen de aciertos: cada fila cambia la sección que se ve abajo
    const cs = histChecks(h) || [], iaOk = cs.filter((c) => c.ok).length;
    const cuH = a ? pastCuotasHTML(h, a) : "";
    const sc = (html) => { const m = /class="hsum[^"]*"><b>(\d+)\/(\d+)<\/b>/.exec(html || ""); return m ? [+m[1], +m[2]] : null; };
    const pl = pastLeaders(st.pGid), plG = pl.filter((x) => x[7] === 0 || x[7] === 1);
    const secs = [["ia", "Análisis IA", cs.length ? [iaOk, cs.length] : null], ["cu", "Cuotas", sc(cuH)], ["mt", "Medio tiempo", sc(half)], ["li", "Líderes (props)", plG.length ? [plG.filter((x) => x[7] === 1).length, plG.length] : null]];
    const ps = secs.find((x) => x[0] === st.pSec) ? st.pSec : "ia";
    const s3 = secs.slice(0, 3), totOk = s3.reduce((t, x) => t + (x[2] ? x[2][0] : 0), 0), totN = s3.reduce((t, x) => t + (x[2] ? x[2][1] : 0), 0);
    const homeWon = h.res.hs > h.res.as;
    const secHTML = ps === "ia" ? `<div class="pia">${finalCardHTML(h)}</div>` : ps === "cu" ? (cuH || `<section class="card"><h2>Cuotas</h2><p class="note">De este partido no quedaron guardadas las líneas.</p></section>`)
      : ps === "mt" ? (half || `<section class="card"><h2>Medio tiempo</h2><p class="note">No hubo análisis del medio tiempo en este partido.</p></section>`) : pastLeadersHTML(st.pGid, h);
    box.innerHTML = `<button class="pback" id="pBack">‹ Volver a ${esc(fmtDay(h.date))}</button>
      <section class="card pfin">
        <div class="pfinh"><span>TERMINÓ</span><span>${new Date(h.utc).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" })}</span></div>
        <div class="herosc"><div>${photoTeam(h.away)}<small>${esc(A2)}</small></div><b><span class="${homeWon ? "lost" : ""}">${h.res.as}</span><i>–</i><span class="${homeWon ? "" : "lost"}">${h.res.hs}</span></b><div>${photoTeam(h.home)}<small>${esc(H2)}</small></div></div>
        <div class="pmenu"><div class="pmenuh"><span>Aciertos del partido</span><b>${totOk} de ${totN}</b></div>
          ${secs.map(([k2, l, v]) => `<button data-psec="${k2}" aria-pressed="${k2 === ps}"><span>${l}</span><b class="${v ? (v[0] / v[1] >= 0.5 ? "ok" : "ko") : ""}">${v ? `${v[0]} de ${v[1]}` : "—"}</b><i>${k2 === ps ? "●" : "›"}</i></button>`).join("")}
        </div>
      </section>
      ${secHTML}
      ${arc === undefined ? `<p class="note">Cargando el análisis guardado…</p>` : !a ? `<p class="note">De este día solo quedó guardado el resultado del pronóstico. Las cuotas y el medio tiempo se guardan desde el 21 de diciembre.</p>` : ""}`;
    box.querySelectorAll("[data-psec]").forEach((b) => b.addEventListener("click", () => { st.pSec = b.dataset.psec; keepScroll(renderPast); }));
    box.querySelectorAll("[data-plt]").forEach((b) => b.addEventListener("click", () => { st.plT = b.dataset.plt; keepScroll(renderPast); }));
    const plSel = $("#plK"); if (plSel) plSel.addEventListener("change", () => { st.plK = plSel.value; keepScroll(renderPast); });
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
    const N = st.aiN || 10;
    // Números del núcleo (core.js: los mismos que guarda GitHub); aquí solo se ponen los textos
    const B = C.gameBlend(P, g, N, GL);
    const ea = B.a, eh = B.h, sdM = B.sdM, sdT = B.sdT, mixed = B.mixed, sA = B.sA, sH = B.sH, CC = B.CC;
    const bookN = String((GL && GL.book) || "DraftKings").replace(/^Draft Kings$/i, "DraftKings");
    const rows = B.rows.map((r) => {
      if (r.key === "season") return { ...r, k: "Ataque y defensa", s: "toda la temporada, con lesiones y localía" };
      if (r.key === "lastN") return { ...r, k: `Últimos ${N} partidos`, s: `${esc(A)} anota ${r1(r.fA[0])} y recibe ${r1(r.fA[1])} · ${esc(H)} anota ${r1(r.fH[0])} y recibe ${r1(r.fH[1])}` };
      if (r.key === "others") return { ...r, k: "Contra los demás", s: `últimos ${N} de cada uno, sin contar sus duelos` };
      if (r.key === "h2h") return r.h2.length ? { ...r, k: `H2H esta temporada (${r.h2.length})`, s: r.h2.map((x) => `${esc(H)} ${x[3]}–${x[4]}`).join(" · ") } : { ...r, k: "H2H esta temporada", s: "todavía no se han enfrentado" };
      return { ...r, k: r.kalshi ? `Mercado: ${esc(bookN)} + Kalshi` : `Líneas de ${esc(String(GL.book || "la casa").replace(/^Draft Kings$/i, "DraftKings"))}`, s: GL ? `total ${r1(+GL.total)} · hándicap ${esc(+GL.spreadHome <= 0 ? P.home : P.away)} −${r1(Math.abs(+GL.spreadHome))} · sin el margen de la casa${CC.kalshi ? ` · Kalshi espera total ${CC.kalshi.T != null ? r1(CC.kalshi.T) : "—"} y diferencia ${CC.kalshi.M != null ? r1(CC.kalshi.M) : "—"}` : ""}` : "Kalshi" };
    });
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
  // ---------- Predicción por cuartos (núcleo: core.js) ----------
  const TG = D.tg || {};
  const QP = { T: W.T, M: W.M, casino: !!W.mixed };   // mismo centro que el resto del análisis
  const QQ = C.quarters(P, g, QP);
  const { QM, KQ, kqT, kqM, QT, qLeague, qShare } = QQ;
  const { qA, qH, dA, dH } = QQ.nw;   // fórmula nueva por cuartos (la de antes queda en QQ.qA/QQ.qH para comparar)
  const qFavHome = QP.M > 0;
  const favT = qFavHome ? P.home : P.away, favPct = Math.round(Phi(Math.abs(QP.M) / P.sdM) * 100);
  const half = (x) => Math.round(x - 0.5) + 0.5;
  const qLines = QM ? [0, 1, 2, 3].map((i) => {
    const t = kqT ? KQ.q[i].t : QT[i], m = Math.round((kqM ? KQ.q[i].m : QP.M * QM.mar[i]) * 2) / 2;
    return { t: half(t), m, h: m === 0 ? "Parejo" : `${qFavHome ? P.home : P.away} −${r1(Math.abs(m))}` };
  }) : null;
  const ins = (arr, x) => [arr[0], arr[1], x, arr[2], arr[3]];
  // Cada cuarto se pinta con el color del equipo que lo gana; Final con el color del ganador
  const qRow = (t, q, oq) => { const won = (a, b) => a > b;
    return `<div class="qr q5 qc qn"><b>${esc(t)}</b>${ins(q.map((v, i) => `<span${won(v, oq[i]) ? ` class="w"` : ""}>${v}</span>`), `<span class="mt${won(q[0] + q[1], oq[0] + oq[1]) ? " w" : ""}">${q[0] + q[1]}</span>`).join("")}<em${won(sum(q), sum(oq)) ? ` class="w"` : ""}>${sum(q)}</em></div>`; };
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
    // los dos lados en cada lectura: [hora, línea del lado IA, cuota del lado IA, cuota del contrario]
    const two = (fa, fb, fl, nowA, nowB, nowL) => {
      const rs = HL.filter((r) => fa(r) != null && fb(r) != null).map((r) => [Date.parse(r[0]), fl ? fl(r) : null, +fa(r), +fb(r)]);
      const last = rs[rs.length - 1];
      if (nowA != null && nowB != null && (!last || last[2] !== +nowA || last[3] !== +nowB || last[1] !== nowL)) rs.push([Date.parse(D.liveUpdated || D.updated) || Date.now(), nowL, +nowA, +nowB]);
      return rs;
    };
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
        pickS: `${ov ? "Más" : "Menos"} de ${r1(T0)}`, oppS: `${ov ? "Menos" : "Más"} de ${r1(T0)}`, mk: "t", ovr: ov,
        tw: two((r) => r[oi], (r) => r[ov ? 3 : 2], (r) => +r[1], ov ? GL.over : GL.under, ov ? GL.under : GL.over, T0),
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
        pickS: `${esc(teamName(homeSide ? P.home : P.away))} ${ln > 0 ? "+" : ln < 0 ? "−" : ""}${r1(Math.abs(ln))}`, oppS: `${esc(teamName(homeSide ? P.away : P.home))} ${-ln > 0 ? "+" : -ln < 0 ? "−" : ""}${r1(Math.abs(ln))}`,
        oppTeam: homeSide ? P.away : P.home, mk: "s",
        tw: two((r) => r[sOdd], (r) => r[homeSide ? 6 : 5], (r) => sgn * Number(r[4]), homeSide ? GL.spreadHomeOdds : GL.spreadAwayOdds, homeSide ? GL.spreadAwayOdds : GL.spreadHomeOdds, ln),
        chk: (T, M) => (M === -S ? "push" : (M > -S) === homeSide ? "ok" : "ko"),
        k: `Hándicap · ${esc(homeSide ? P.home : P.away)} ${ln > 0 ? "+" : ln < 0 ? "−" : ""}${r1(Math.abs(ln))}${OPEN && OPEN.spreadHome != null ? mv(homeSide ? OPEN.spreadHome : -OPEN.spreadHome, ln, true) : ""}`,
        v: ln < 0 ? `${esc(team)} gana por más de ${r1(Math.abs(ln))}` : ln > 0 ? `${esc(team)} gana o pierde por menos de ${r1(Math.abs(ln))}` : `${esc(team)} gana`,
        p: homeSide ? pc : 1 - pc, st: homeSide ? ps : 1 - ps, cs: pf != null ? (homeSide ? pf : 1 - pf) : null,
        kz: (() => { const k = KS2 ? KS2.pHomeBy(-S) : null; return k == null ? null : homeSide ? k : 1 - k; })(), o: homeSide ? GL.spreadHomeOdds : GL.spreadAwayOdds });
    }
    if (GL.mlHome || GL.mlAway) {
      const pf = fair(+GL.mlHome, +GL.mlAway), ps = Phi(sM / P.sdM);
      out.push({ kind: "Ganador", pick: esc(W.favHome ? H : A), team: W.favHome ? P.home : P.away, lser: [], oser: ser(W.favHome ? 7 : 8, null, W.favHome ? +GL.mlHome : +GL.mlAway, Number),
        pickS: esc(teamName(W.favHome ? P.home : P.away)), oppS: esc(teamName(W.favHome ? P.away : P.home)), oppTeam: W.favHome ? P.away : P.home, mk: "m",
        tw: two((r) => r[W.favHome ? 7 : 8], (r) => r[W.favHome ? 8 : 7], null, W.favHome ? GL.mlHome : GL.mlAway, W.favHome ? GL.mlAway : GL.mlHome, null),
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
    let made = null, liveV = null;
    // En vivo: lo que lleva (box score de ESPN que ya se descarga para el partido)
    if (!gDone && lb && g.utc && Date.parse(g.utc) <= Date.now()) { const ps = lb.ps && lb.ps[pl.id]; if (ps) liveV = val(ps, SK); }
    if (gDone) {
      const ps = lb && lb.ps && lb.ps[pl.id];
      if (ps && ps[3] > 0) made = val(ps, SK);
      else { const day = ymdET(g.utc), opp = pl.t === g.home ? g.away : g.home; const gg = pl.g.find((y) => y[1] === opp && ymdNear(y[0], day)); if (gg) made = gg[3] > 0 ? val(gg, SK) : null; }
    }
    // El mismo cálculo que la tarjeta de Props: lado, % y "esperamos" salen de model() (mezcla con DraftKings)
    const oppT = pl.t === P.home ? P.away : P.home, mm = model(pl, SK, oppT, pl.t === P.home, line);
    const ov = mm.pOver >= 0.5, pSide = ov ? mm.pOver : 1 - mm.pOver;
    const sideOdds = bk && bk.main ? (ov ? bk.main[1] : bk.main[2]) : null;
    return { pl, team: x.c.team, pts: mm.proj, pr: x.pr, prG: x.prG, line, gDone, made, liveV, real: !!(bk && bk.main), odds: sideOdds, ov, pSide,
      hits: [5, 10, 15, 20].map((k) => { const gs = pl.g.slice(-k); const h = gs.filter((g) => (ov ? val(g, SK) > line : val(g, SK) < line)).length; return { k, h, n: gs.length, c: gs.length && h / gs.length >= 0.7 ? "hi" : gs.length && h / gs.length >= 0.5 ? "md" : "lo" }; }) };
  });

  // ---------- Análisis al medio tiempo ----------
  const halfHTML = () => halfCardHTML({ g, P, QP, QM, GL, H, A, hf: g && D.half && D.half[g.id], K0: g && D.kalshi && D.kalshi[g.id] });
  box.innerHTML = `
  ${hNow ? finalCardHTML(hNow) : ""}
  <section class="card hero">
    <div class="heroh"><span>Predicción IA · antes del partido</span><em>IA</em></div>
    <div class="herosc"><div>${photoTeam(P.away)}<small>${esc(A)}</small></div><b>${sum(qA)}<i>–</i>${sum(qH)}</b><div>${photoTeam(P.home)}<small>${esc(H)}</small></div></div>
    <div class="herot"><div><small>Gana</small><b>${esc(favT)} ${favPct}%</b></div><div><small>Total</small><b>${r1(W.T)}</b></div><div><small>Margen</small><b>${esc(favT)} +${r1(Math.abs(W.M))}</b></div></div>
  </section>
  <section class="card qcard">
    <div class="ch"><div><h2>Predicción por cuartos</h2><small>${esc(when)}</small></div><span class="iatag">IA</span></div>
    <div class="qt">
      <div class="qr q5 qh"><b></b><span>Q1</span><span>Q2</span><span class="mt">MT</span><span>Q3</span><span>Q4</span><em>Final</em></div>
      ${qRow(P.away, qA, qH)}${qRow(P.home, qH, qA)}
      ${[0, 1, 2, 3].some((i) => qA[i] === qH[i]) ? `<div class="qr q5 qedge"><b></b>${ins([0, 1, 2, 3].map((i) => { if (qA[i] !== qH[i]) return "<span></span>"; const d = dH[i] - dA[i]; return Math.abs(d) < 0.05 ? `<span class="pj">parejo</span>` : `<span>${esc(d > 0 ? P.home : P.away)} +${Math.abs(d).toFixed(1)}</span>`; }), "<span></span>").join("")}<em></em></div>` : ""}
      <small class="qnote">Verde = quién gana cada cuarto · cada cuarto ±5 pts</small>
    </div>
    <div class="wbox2">
      <div><small>Gana al descanso (MT)</small><p><b>${photoTeam(htFavHome ? P.home : P.away)}${esc(teamName(htFavHome ? P.home : P.away))}</b><em>${htP}%</em></p><span class="fbar"><i style="width:${htP}%"></i></span><small>Esperado ${qA[0] + qA[1]}–${qH[0] + qH[1]} · empate ${Math.max(1, Math.round(htTie * 100))}%</small></div>
    </div>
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

  ${cuotas.length ? (() => {
    // Cuotas · nuevo diseño: DraftKings | Kalshi, dos lados por mercado, al tocar un lado se abre su movimiento
    const KS4 = g ? kalshiOf(g.id, P.home, P.away) : null;
    const hasK = !!(KS4 && (KS4.tot.length || KS4.mar.length || KS4.pHome != null));
    const bk = st.cuBook === "k" && hasK ? "k" : "dk";
    const RSc = g && D.hist && D.hist[g.id] && D.hist[g.id].res;
    const done = RSc && RSc.hs != null;
    const BL = "#2563EB", RD = "#DC2626";
    const p100 = (x) => (x == null ? "—" : Math.round(x * 100) + "%");
    const cuNm = (t) => { const n = teamName(t); return n.length > 9 ? t : n; };   // nombres largos (Timberwolves) con siglas para que quepan junto al %
    const sideBtn = (id, lbl, team, pIA, sub, isIA0, open, res) => { const isIA = isIA0 && pIA != null && Math.round(pIA * 100) > 50;   // 50-50: ninguno en verde
      return `<button class="cside${isIA ? " ia" : ""}${open ? " open" : ""}${res ? " r-" + res : ""}" ${id ? `data-cuo="${id}" aria-expanded="${open}"` : "disabled"}>
        <span class="csl"><b>${team ? photoTeam(team) : ""}${lbl}</b><em>${pIA == null ? "—" : Math.round(pIA * 100) + "%"}</em></span>
        <small>${sub}${id ? (open ? " ▴" : " ▾") : ""}</small></button>`; };
    const mvTag = (a, b, f, kind) => {
      if (a == null || b == null || Math.abs(a - b) < 0.005) return `<span class="cmv flat">= sin cambio</span>`;
      const up = b > a; return `<span class="cmv ${(kind ? !up : up) ? "up" : "dn"}">${kind || ""}${up ? "▲" : "▼"} ${kind ? `${fmtDec(a)} → ${fmtDec(b)}` : `${r1(Math.abs(b - a))} desde ${f(a)}`}</span>`;
    };
    // Gráfica de las dos cuotas (DraftKings) para el lado que se abrió
    const chart = (c, sideB) => {
      const tw = c.tw || [];
      if (tw.length < 2) return `<div class="cumv"><small>Todavía no hay lecturas suficientes para la gráfica.</small></div>`;
      const Wd = 330, Hd = 128, l0 = 30, r0 = 8, t0 = 14, b0 = 20, yb = Hd - b0;
      const ta = tw[0][0], tb = tw[tw.length - 1][0] || ta + 1;
      const X = (t) => l0 + ((t - ta) / Math.max(1, tb - ta)) * (Wd - l0 - r0);
      // Colores fijos: en el total Más = azul y Menos = rojo (como en Odds); en lo demás, lado IA = azul
      const cA = c.mk === "t" ? (c.ovr ? BL : RD) : BL, cB = c.mk === "t" ? (c.ovr ? RD : BL) : RD;
      const KC = sideB ? 3 : 2, COL = sideB ? cB : cA;   // una sola línea: la del lado que se tocó
      const vs = tw.map((r) => r[KC]), lo = Math.min(...vs) - 0.01, hi = Math.max(...vs) + 0.01;
      const Y = (v) => t0 + ((hi - v) / (hi - lo)) * (yb - t0);
      const path = (k) => tw.map((r, i) => (i ? ` H${X(r[0]).toFixed(1)} V${Y(r[k]).toFixed(1)}` : `M${X(r[0]).toFixed(1)},${Y(r[k]).toFixed(1)}`)).join("");
      const grid = [lo + 0.01, (lo + hi) / 2, hi - 0.01].map((v) => `<line x1="${l0}" x2="${Wd - r0}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="cug"/><text x="${l0 - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" class="cut">${v.toFixed(2)}</text>`).join("");
      const ticks = tw.map((r) => `<line x1="${X(r[0]).toFixed(1)}" x2="${X(r[0]).toFixed(1)}" y1="${yb}" y2="${yb + 5}" class="otick"/>`).join("");
      const lf = c.lfmt || ((x) => x);
      let lastLx = -99;
      const marks = tw.map((r, i) => { if (!(i && r[1] != null && tw[i - 1][1] != null && r[1] !== tw[i - 1][1])) return "";
        const x = X(r[0]), lab = x - lastLx >= 24 ? (lastLx = x, `<text x="${x.toFixed(1)}" y="${t0 - 6}" text-anchor="${x > Wd - r0 - 14 ? "end" : x < l0 + 14 ? "start" : "middle"}" class="culmt">${esc(String(lf(r[1])))}</text>`) : "";
        return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${t0 - 4}" y2="${yb}" class="culm"/>${lab}`; }).join("");
      const tmf = (t) => new Date(t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
      const end = (k, col) => `<circle cx="${X(tw[tw.length - 1][0]).toFixed(1)}" cy="${Y(tw[tw.length - 1][k]).toFixed(1)}" r="3.6" fill="${col}"/>`;
      const f0 = tw[0], f1 = tw[tw.length - 1], dA = f1[2] - f0[2], dB = f1[3] - f0[3];
      const nA = `<b style="color:${cA}">${c.pickS || c.pick}</b>`, nB = `<b style="color:${cB}">${c.oppS || ""}</b>`;
      let note;
      if (f0[1] != null && f1[1] != null && f0[1] !== f1[1]) {
        const toA = c.mk === "t" ? (f1[1] > f0[1]) === c.ovr : f1[1] < f0[1];
        note = `La línea se movió de <b>${esc(String(lf(f0[1])))}</b> a <b>${esc(String(lf(f1[1])))}</b>: entra dinero a ${toA ? nA : nB}.`;
      } else if (dA < -0.005 && dB > 0.005) note = `La cuota de ${nA} bajó y la de ${nB} subió: entra dinero a ${nA}.`;
      else if (dA > 0.005 && dB < -0.005) note = `La cuota de ${nA} subió y la de ${nB} bajó: entra dinero a ${nB}.`;
      else note = "Sin movimiento claro desde que abrió.";
      return `<div class="cumv"><div class="cumh"><small>Movimiento de la cuota</small><span><i style="background:${COL}"></i>${sideB ? c.oppS || "" : c.pickS || c.pick} · ${fmtDec(tw[0][KC])} → <b style="color:${COL}">${fmtDec(tw[tw.length - 1][KC])}</b></span></div>
        <svg class="cu2c" viewBox="0 0 ${Wd} ${Hd}" aria-hidden="true">${grid}<line x1="${l0}" x2="${l0}" y1="${t0 - 4}" y2="${yb}" class="oax"/><line x1="${l0}" x2="${Wd - r0}" y1="${yb}" y2="${yb}" class="oax"/>${ticks}${marks}<path d="${path(KC)}" fill="none" stroke="${COL}" stroke-width="2"/>${end(KC, COL)}<text x="${l0}" y="${Hd - 2}" class="cut">${tmf(ta)}</text><text x="${Wd - r0}" y="${Hd - 2}" text-anchor="end" class="cut">${tmf(tb)}</text></svg>
        <div class="cuchips"><span>Stats <b>${p100(c.stS)}</b></span><span>DK <b>${p100(c.csS)}</b></span><span class="kz">Kalshi <b>${p100(c.kzS)}</b></span></div>
        <div class="cu2n">${note}${marks ? ` <span class="cu2y">Amarillo = cambió la línea.</span>` : ""}</div></div>`;
    };
    let body = "", sumTxt = "";
    if (bk === "dk") {
      const rs = done ? cuotas.map((c) => c.chk && c.chk(RSc.hs + RSc.as, RSc.hs - RSc.as)).filter((r) => r && r !== "push") : [];
      const ok = rs.filter((r) => r === "ok").length;
      if (rs.length) sumTxt = `<div class="hsum ${ok / rs.length >= 0.5 ? "ok" : "ko"}"><b>${ok}/${rs.length}</b><span>La Predicción IA <b>acertó ${ok} de ${rs.length}</b> con las líneas de ${esc(bookName)}. Final: ${esc(P.away)} ${RSc.as} – ${RSc.hs} ${esc(P.home)}</span></div>`;
      body = cuotas.map((c) => {
        const rr = done && c.chk ? c.chk(RSc.hs + RSc.as, RSc.hs - RSc.as) : null;
        const edge = c.cs != null ? c.p - c.cs : 0, val = edge >= 0.03;
        const tw = c.tw || [], last = tw[tw.length - 1], first = tw[0];
        const oA = last ? last[2] : c.o, oB = last ? last[3] : null;
        const key = `${g ? g.id : ""}:${c.mk}`;
        const openA = st.cuOpen === key + ":a", openB = st.cuOpen === key + ":b";
        const ls = c.lser || [];
        let title, tag;
        if (c.mk === "t") { title = `Total ${r1(ls.length ? ls[ls.length - 1] : 0)}`; tag = mvTag(ls[0], ls[ls.length - 1], (x) => r1(x)); }
        else if (c.mk === "s") { title = `Hándicap ${esc(c.team)} ${(c.lfmt || ((x) => x))(ls[ls.length - 1])}`; tag = mvTag(ls[0], ls[ls.length - 1], c.lfmt); }
        else { title = "Ganador"; tag = first && last ? mvTag(first[2], last[2], null, `${esc(c.team)} `) : ""; }
        const resA = rr && rr !== "push" ? (rr === "ok" ? "ok" : "ko") : null, resB = resA ? (resA === "ok" ? "ko" : "ok") : null;
        const lv = ls.length ? ls[ls.length - 1] : null, lf2 = c.lfmt || ((x) => x);
        const sA = c.mk === "t" ? (c.ovr ? "Más" : "Menos") : c.mk === "s" ? `${esc(c.team)} ${lf2(lv)}` : esc(cuNm(c.team));
        const sB = c.mk === "t" ? (c.ovr ? "Menos" : "Más") : c.mk === "s" ? `${esc(c.oppTeam)} ${lf2(-lv)}` : esc(cuNm(c.oppTeam));
        const tA = null, tB = null;
        const cc = { ...c, stS: c.st, csS: c.cs, kzS: c.kz };
        const ccB = { ...c, stS: c.st == null ? null : 1 - c.st, csS: c.cs == null ? null : 1 - c.cs, kzS: c.kz == null ? null : 1 - c.kz };
        const par = Math.round(c.p * 100) === 50;
        return `<div class="cmk${val ? " val" : ""}">
          <div class="cmkh"><b>${title}</b>${par ? `<span class="cmv flat">Parejo</span>` : ""}${tag}</div>
          ${val ? `<div class="cval"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg><b>Con valor</b><span>${esc(c.pickS || c.pick)} paga de más · +${Math.round(edge * 100)} pts sobre ${esc(bookName)}</span></div>` : ""}
          <div class="csides">${(() => { const xa = sideBtn(key + ":a", sA, tA, c.p, `cuota ${oA ? fmtDec(+oA) : "—"}`, true, openA, resA), xb = sideBtn(key + ":b", sB, tB, 1 - c.p, `cuota ${oB ? fmtDec(+oB) : "—"}`, false, openB, resB); return c.mk === "t" && !c.ovr ? xb + xa : xa + xb; })()}</div>
          ${openA ? chart(cc, false) : openB ? chart(ccB, true) : ""}
        </div>`;
      }).join("");
    } else {
      // Kalshi: sus propias líneas (la más pareja), cuánto se movieron desde que abrió y el % de la Predicción IA
      const near = (pts) => (pts.length ? pts.reduce((b, x) => (Math.abs(x[1] - 0.5) < Math.abs(b[1] - 0.5) ? x : b)) : null);
      const OK = (D.kalshiOpen || {})[g.id] || {};
      const mk = [];
      const nt = near(KS4.tot);
      if (nt) {
        const t = nt[0], po = 1 - Phi((t - W.T) / W.sdT), ov = po >= 0.5;
        mk.push(`<div class="cmk"><div class="cmkh"><b>Total ${r1(t)}</b>${Math.round(po * 100) === 50 ? `<span class="cmv flat">Parejo</span>` : ""}${mvTag(OK.t, t, (x) => r1(x))}</div>
          <div class="csides">${sideBtn(null, "Más", null, po, `Kalshi ${Math.round(nt[1] * 100)}%`, ov, false, done ? (RSc.hs + RSc.as > t ? "ok" : "ko") : null)}${sideBtn(null, "Menos", null, 1 - po, `Kalshi ${100 - Math.round(nt[1] * 100)}%`, !ov, false, done ? (RSc.hs + RSc.as < t ? "ok" : "ko") : null)}</div></div>`);
      }
      const nm = near(KS4.mar);
      if (nm) {
        const m = nm[0], hf = m >= 0, ft = hf ? P.home : P.away, dt = hf ? P.away : P.home, Lm = Math.abs(m);
        const pHc = 1 - Phi((m - W.M) / W.sdM), pf = hf ? pHc : 1 - pHc, kf = hf ? nm[1] : 1 - nm[1];
        const om = OK.m != null ? Math.abs(OK.m) : null;
        const Mr = done ? RSc.hs - RSc.as : null, fwin = done ? (hf ? Mr > m : -Mr > -m) : null;
        mk.push(`<div class="cmk"><div class="cmkh"><b>Hándicap ${pf >= 0.5 ? `${esc(ft)} −${r1(Lm)}` : `${esc(dt)} +${r1(Lm)}`}</b>${mvTag(om, Lm, (x) => (pf >= 0.5 ? "−" : "+") + r1(x))}</div>
          <div class="csides">${(() => { const xa = sideBtn(null, `${esc(ft)} −${r1(Lm)}`, null, pf, `Kalshi ${Math.round(kf * 100)}%`, pf >= 0.5, false, done ? (fwin ? "ok" : "ko") : null), xb = sideBtn(null, `${esc(dt)} +${r1(Lm)}`, null, 1 - pf, `Kalshi ${100 - Math.round(kf * 100)}%`, pf < 0.5, false, done ? (fwin ? "ko" : "ok") : null); return pf >= 0.5 ? xa + xb : xb + xa; })()}</div></div>`);
      }
      if (KS4.pHome != null) {
        const ph = W.pHome, hw = done ? RSc.hs > RSc.as : null;
        mk.push(`<div class="cmk"><div class="cmkh"><b>Ganador</b></div>
          <div class="csides">${sideBtn(null, esc(cuNm(P.home)), null, ph, `Kalshi ${Math.round(KS4.pHome * 100)}%`, ph >= 0.5, false, done ? (hw ? "ok" : "ko") : null)}${sideBtn(null, esc(cuNm(P.away)), null, 1 - ph, `Kalshi ${100 - Math.round(KS4.pHome * 100)}%`, ph < 0.5, false, done ? (hw ? "ko" : "ok") : null)}</div></div>`);
      }
      body = mk.join("") || `<div class="note">Kalshi todavía no tiene líneas de este partido.</div>`;
    }
    return `<section class="card ccard3">
    <div class="ch"><h2>Cuotas</h2><small>${esc(new Date(D.liveUpdated || D.updated).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }))}</small></div>
    ${hasK ? `<div class="bktog" role="group" aria-label="Casa"><button data-cubk="dk" aria-pressed="${bk === "dk"}">${esc(bookName)}</button><button data-cubk="k" class="k" aria-pressed="${bk === "k"}">Kalshi</button></div>` : `<div class="bkone">${esc(bookName)}</div>`}
    <small class="cuhelp">% Predicción IA${bk === "dk" ? " · toca un lado para ver su movimiento" : ""}</small>
    ${bk === "dk" ? sumTxt : ""}
    ${body}
    <small class="cuhelp l">Verde = el lado de la IA.${bk === "k" ? " La gráfica de movimiento es de DraftKings." : ""}</small>
    ${info(`<p><b>%</b> = Predicción IA: 85% mercado (DraftKings sin su margen y Kalshi a partes iguales) + 15% estadísticas.</p><p>Al tocar un lado se abre su movimiento: la línea y las dos cuotas desde que abrió (se congela al empezar), y lo que marca cada fuente: <b>Stats</b>, <b>DK</b> y <b>Kalshi</b>.</p><p><b>Con valor</b> sale cuando nuestra predicción supera a la de DraftKings por 3 puntos o más: el casino paga de más.</p>`, "¿Qué significa cada número?")}
  </section>`; })() : ""}

  <details class="card dd" open>
    <summary><div><h2>Líderes</h2><small>Top 4 por equipo${scorers.some((x) => x.liveV != null) ? ` · <span class="lvtag">● En vivo</span>` : scorers.some((x) => x.gDone) ? " · Final" : ""}</small></div><i aria-hidden="true">▾</i></summary>
    <label class="lsel"><span class="sr">Estadística</span><select id="scK">${[["pts", "Puntos"], ["reb", "Rebotes"], ["ast", "Asistencias"]].map(([k, l]) => `<option value="${k}"${k === scK ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    <div class="lteams" role="group" aria-label="Equipo">${[P.away, P.home].map((t) => `<button data-sct="${t}" aria-pressed="${t === scT}">${photoTeam(t)}${esc(teamName(t))}</button>`).join("")}</div>
    <div class="lhead"><span>Jugador · su prop (igual que en Props)</span><span>% de ser el líder</span></div>
    <div class="lrows">${scorers.map((x, i) => { const pc = Math.round(x.pr * 100), cl = x.pr >= 0.4 ? "hi" : x.pr >= 0.15 ? "md" : "lo";
      const POSN = { G: "Base", F: "Alero", C: "Pívot" };
      return `<button class="lrow${i === 0 ? " top" : ""}" data-goto="${x.pl.id}" data-st="${SK.k}">
      <span class="lrk">${i + 1}</span><span class="lpw">${photo(x.pl.id, x.pl.n, "pa")}${x.liveV != null ? `<span class="lbd live" title="Lleva en vivo"><i></i>${x.liveV}</span>` : x.gDone && x.made != null ? (() => { const hit = x.ov ? x.made > x.line : x.made < x.line; return `<span class="lbd ${hit ? "ok" : "no"}">${hit ? "✓" : "✕"} ${x.made}</span>`; })() : ""}</span>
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
  box.querySelectorAll("[data-cubk]").forEach((b) => b.addEventListener("click", () => { st.cuBook = b.dataset.cubk; keepScroll(renderGame); }));
  box.querySelectorAll("[data-cuo]").forEach((b) => b.addEventListener("click", () => { st.cuOpen = st.cuOpen === b.dataset.cuo ? null : b.dataset.cuo; keepScroll(renderGame); }));
  const scSel = $("#scK");
  if (scSel) scSel.addEventListener("change", () => { st.scK = scSel.value; keepScroll(renderGame); });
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
// Pronóstico que vio el usuario. Desde el 22 dic GitHub guarda exactamente ese (lleva versión "v").
// Los guardados antes eran solo estadísticas: se rearma la Predicción IA con las líneas guardadas (85% mercado).
function shownPred(h) {
  const p = h.pred || {};
  if (p.v) return p;
  const L = h.lines || {};
  if (L.total == null || L.spreadHome == null) return p;
  const sm = p.ph - p.pa, sT = p.ph + p.pa;
  const M = W_CASINO * -L.spreadHome + (1 - W_CASINO) * sm, T = W_CASINO * +L.total + (1 - W_CASINO) * sT;
  const sdM = p.sdM * 0.9, sdT = p.sdT * 0.9;
  return { ...p, ph: (T + M) / 2, pa: (T - M) / 2, sdM, sdT, pHome: Phi(M / sdM) };
}
function histChecks(h) {
  let p = shownPred(h); const r = h.res, L = h.lines || {};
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
  if (p.q2) p = { ...p, q: p.q2 };   // desde el 22 dic se muestra la fórmula nueva por cuartos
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
      <div class="ft ${homeWon ? "lost" : ""}">${photoTeam(h.away)}<b>${esc(teamName(h.away))}</b><span>${h.res.as}</span><small>esperado ${Math.round(shownPred(h).pa)}</small></div>
      <div class="fdash">–</div>
      <div class="ft ${homeWon ? "" : "lost"}">${photoTeam(h.home)}<b>${esc(teamName(h.home))}</b><span>${h.res.hs}</span><small>esperado ${Math.round(shownPred(h).ph)}</small></div>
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
      const dm = -h.lines.spreadHome, dt = +h.lines.total, sp = shownPred(h);
      const im = sp.ph - sp.pa, it = sp.ph + sp.pa;           // la Predicción IA que se mostró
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
const tcol = (t) => TCOL[t] || "#8A93A0";
const photoTeam = (abbr) => `<span class="tlogo"><img src="https://a.espncdn.com/i/teamlogos/nba/500/${LOGO[abbr] || String(abbr).toLowerCase()}.png" alt="" loading="lazy" onerror="this.remove()">${esc(abbr)}</span>`;
