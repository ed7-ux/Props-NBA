/* Props NBA · Pestaña Odds: movimiento de líneas y su calendario. */
"use strict";

// ---------- Odds: movimiento de líneas de los principales anotadores ----------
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
    const col = tr === "up" ? "#16A34A" : tr === "down" ? "#DC2626" : "#8A93A0";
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
        // Una sola línea a la vez: Más (azul) o Menos (roja)
        const sd = (st.oSd && st.oSd[r.pl.id]) || "o", isO = sd === "o";
        const tog = `<div class="bktog osd" role="group" aria-label="Lado"><button data-osd="${r.pl.id}:o" aria-pressed="${isO}">Más</button><button data-osd="${r.pl.id}:u" aria-pressed="${!isO}" class="un">Menos</button></div>`;
        const Wc = 320, Hc = 120, L0 = 34, R0 = 6, T0 = 8, B0 = 18;
        const SEL = isO ? PO : PU;
        const all2 = SEL.length ? SEL : PO.concat(PU), ts = all2.map((p) => p[0]), vs = all2.map((p) => p[1]);
        const t0 = Math.min(...ts), t1 = Math.max(...ts);
        const lo2 = Math.min(...vs) - 0.02, hi2 = Math.max(...vs) + 0.02;
        const X = (t) => L0 + ((t - t0) / (t1 - t0 || 1)) * (Wc - L0 - R0), Y = (v) => T0 + ((hi2 - v) / (hi2 - lo2)) * (Hc - T0 - B0);
        const path = (P3) => "M" + P3.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(" L");
        const area = (P3) => `${path(P3)} L${X(P3[P3.length - 1][0]).toFixed(1)},${Hc - B0} L${X(P3[0][0]).toFixed(1)},${Hc - B0} Z`;
        const grid = [0, 1, 2, 3].map((k) => { const v = lo2 + 0.02 + ((hi2 - lo2 - 0.04) * k) / 3; return `<line x1="${L0}" x2="${Wc - R0}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#E3E6EB" stroke-dasharray="4 4"/><text x="${L0 - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${v.toFixed(2)}</text>`; }).join("");
        const hrs = [t0, (t0 + t1) / 2, t1].map((t, k) => `<text x="${X(t).toFixed(1)}" y="${Hc - 4}" text-anchor="${k === 0 ? "start" : k === 2 ? "end" : "middle"}">${esc(tm(new Date(t).toISOString()))}</text>`).join("");
        const gid2 = `og${r.pl.id}`;
        const one = (P3, c, gname) => (P3.length < 2 ? "" : `<path d="${area(P3)}" fill="url(#${gname})"/>`);
        const ln = (P3, c) => (P3.length < 2 ? "" : `<path d="${path(P3)}" fill="none" stroke="${c}" stroke-width="2"/>`);
        // Ejes y una marca abajo por cada lectura; punto solo en el último dato
        const yb = Hc - B0;
        const axes = `<line x1="${L0}" x2="${L0}" y1="${T0}" y2="${yb}" class="oax"/><line x1="${L0}" x2="${Wc - R0}" y1="${yb}" y2="${yb}" class="oax"/>` +
          [...new Set(r.seq.map((x) => Date.parse(x[0])))].map((t) => `<line x1="${X(t).toFixed(1)}" x2="${X(t).toFixed(1)}" y1="${yb}" y2="${yb + 5}" class="otick"/>`).join("");
        const end = (P3, c) => (P3.length ? `<circle cx="${X(P3[P3.length - 1][0]).toFixed(1)}" cy="${Y(P3[P3.length - 1][1]).toFixed(1)}" r="3.6" fill="${c}"/>` : "");
        return `${tog}<svg viewBox="0 0 ${Wc} ${Hc}" class="osvg2" role="img" aria-label="Cuota de ${isO ? "Más" : "Menos"} de ${esc(r.pl.n)} durante el día"><defs><linearGradient id="${gid2}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2563EB" stop-opacity=".28"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></linearGradient><linearGradient id="${gid2}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#DC2626" stop-opacity=".22"/><stop offset="1" stop-color="#DC2626" stop-opacity="0"/></linearGradient></defs>${grid}${isO ? one(PO, "#2563EB", gid2 + "b") : one(PU, "#DC2626", gid2 + "r")}${axes}${isO ? ln(PO, "#2563EB") + end(PO, "#2563EB") : ln(PU, "#DC2626") + end(PU, "#DC2626")}${hrs}</svg><div class="oreads"><i></i>${r.seq.length} ${r.seq.length === 1 ? "lectura" : "lecturas"} · última ${esc(tm(r.last[0]))}<span>cada marca = 1 lectura</span></div>`;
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
  box.querySelectorAll("[data-osd]").forEach((b) => b.addEventListener("click", () => { const [id, sd] = b.dataset.osd.split(":"); st.oSd = st.oSd || {}; st.oSd[id] = sd; keepScroll(() => renderOdds(pc)); }));
  if (pc) {
    box.insertAdjacentHTML("afterbegin", `<button class="pback" id="oBack">‹ Volver a ${esc(pc.dayTxt)}</button>`);
    $("#oBack").addEventListener("click", () => { st.oGid = null; renderOddsPast(); window.scrollTo({ top: 0 }); });
  }
}
