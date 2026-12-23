/* Props NBA · Pestaña Props: aciertos de la app (data/aciertos.json, lo guarda y califica GitHub). */
"use strict";

// Filas: [pid, k, línea, "o"/"u", prob, cuota, hizo, r]  r: 1 acertó · 0 falló · -1 no jugó
// day: AAAAMMDD de un día (fecha de los partidos, hora del Este) o null para todo
function acRows(day) {
  const games = Object.values((D.aciertos && D.aciertos.games) || {}).filter((g) => g.done && (!day || +g.date === day));
  return games.sort((a, b) => Date.parse(b.utc) - Date.parse(a.utc))
    .flatMap((g) => g.p.filter((r) => r[7] === 0 || r[7] === 1).map((r) => ({ pid: r[0], k: r[1], line: r[2], side: r[3], p: r[4], odds: r[5], v: r[6], ok: r[7] === 1, g })));
}
// días con props calificadas (más reciente primero)
const acDays = () => [...new Set(Object.values((D.aciertos && D.aciertos.games) || {}).filter((g) => g.done).map((g) => +g.date))].sort((a, b) => b - a);
const acFmt = (k, wd = "short") => { const d = new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100); return d.toLocaleDateString("es-MX", { weekday: wd, day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " "); };
const acPct = (xs) => (xs.length ? Math.round(xs.filter((x) => x.ok).length / xs.length * 100) : null);
// % total para el botón junto al buscador (todo lo guardado)
const acBtnTxt = () => { const p = acPct(acRows(null)); return p == null ? "—" : p + "%"; };

function aciertosHTML() {
  const mode = st.acMode || "hoy", today = ymdET(slateDate().toISOString()), days = acDays();
  // Hoy: si los partidos de hoy aún no terminan, se muestra el último día con resultados
  const day = mode === "hoy" ? (days.includes(today) ? today : days[0] || today) : mode === "cal" ? (st.acDay || days[0] || today) : null;
  let xs = acRows(day);
  const todayTxt = acFmt(today);
  const head = `<div><b class="acti">Aciertos de la app</b><small class="acsub">Todas las props con línea de DraftKings</small></div>
    <div class="bmode acmode" role="group" aria-label="Qué días ver">${[["hoy", `Hoy · ${esc(todayTxt)}`], ["cal", "📅 Calendario"], ["all", "Todo"]].map(([k, l]) => `<button data-acm="${k}" aria-pressed="${mode === k}">${l}</button>`).join("")}</div>`;
  let cal = "";
  if (mode === "cal") {
    const ym = st.acCalM || Math.floor(day / 100), y = Math.floor(ym / 100), mo = ym % 100;
    const first = new Date(y, mo - 1, 1), nd = new Date(y, mo, 0).getDate(), lead = (first.getDay() + 6) % 7;
    let mName = first.toLocaleDateString("es-MX", { month: "long", year: "numeric" }).replace(" de ", " ");
    mName = mName.charAt(0).toUpperCase() + mName.slice(1);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push("<span></span>");
    for (let d = 1; d <= nd; d++) {
      const k = ym * 100 + d, p = days.includes(k) ? acPct(acRows(k)) : null;
      const cls = [k === day ? "on" : "", k === today ? "today" : "", k > today ? "fut" : ""].join(" ");
      cells.push(p != null ? `<button class="${cls}" data-acd="${k}" aria-pressed="${k === day}" aria-label="${acFmt(k, "long")}: ${p}% acertadas">${d}<em class="${p >= 55 ? "hi" : p >= 50 ? "md" : "lo"}">${p}%</em></button>` : `<span class="${cls}">${d}</span>`);
    }
    cal = `<div class="cal accal"><div class="calh"><button id="acPrev" aria-label="Mes anterior">‹</button><b>${esc(mName)}</b><button id="acNext" aria-label="Mes siguiente">›</button></div>
      <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div>
      <p class="acnote">Cada día con partidos muestra su %. Toca uno para ver sus aciertos.</p></div>`;
  }
  if (!xs.length) {
    return `<section class="card acard">${head}${cal}<p class="vpe">${days.length ? "Ese día no tiene props calificadas." : "Se empezaron a contar el 22 de diciembre. Al empezar cada partido se guarda el lado que marca la app en cada prop (Puntos, Rebotes, Asistencias, Triples, P+R y P+R+A) y al terminar se califica sola. Aquí verás el resultado en cuanto termine el primer partido medido."}</p></section>`;
  }
  const n = xs.length, w = xs.filter((x) => x.ok).length, pc = Math.round(w / n * 100);
  const col = (p) => (p == null ? "" : p >= 55 ? "hi" : p >= 50 ? "md" : "lo");
  const TYP = [["PTS", "Puntos"], ["REB", "Rebotes"], ["AST", "Asist."], ["FG3M", "Triples"], ["PR", "P+R"], ["PRA", "P+R+A"]];
  const types = TYP.map(([k, l]) => { const ys = xs.filter((x) => x.k === k), p = acPct(ys); return `<div class="acchip ${col(p)}"><small>${l}</small><b>${p == null ? "—" : p + "%"}</b><span>${ys.length} props</span></div>`; }).join("");
  const BK = [["50–55%", 0, 0.55], ["55–60%", 0.55, 0.6], ["60%+", 0.6, 2]];
  const bars = BK.map(([l, a, b]) => { const ys = xs.filter((x) => x.p >= a && x.p < b), p = acPct(ys); return `<div class="acbar ${col(p)}"><span>${l}</span><i><em style="width:${p || 0}%"></em></i><b>${p == null ? "—" : p + "%"}</b><small>${ys.length}</small></div>`; }).join("");
  const side = (s, l) => { const ys = xs.filter((x) => x.side === s), p = acPct(ys); return `<div><span>${l}</span><b>${p == null ? "—" : p + "%"} <small>· ${ys.length}</small></b></div>`; };
  const nm = (pid) => (byId.get(pid) || {}).n || "Jugador";
  const kl = { PTS: "pts", REB: "reb", AST: "ast", FG3M: "triples", PR: "pts+reb", PRA: "pts+reb+ast" };
  // Últimas: del partido más reciente hacia atrás, una por jugador (la de mayor %)
  const seen = new Set(), lastRows = [];
  xs.slice().sort((a, b) => (Date.parse(b.g.utc) - Date.parse(a.g.utc)) || (b.p - a.p)).forEach((x) => { if (lastRows.length < 8 && !seen.has(x.pid)) { seen.add(x.pid); lastRows.push(x); } });
  const last = lastRows.map((x) => `<div class="aclast">${photo(x.pid, nm(x.pid), "ph")}<div><b>${esc(nm(x.pid))}</b><small>${x.side === "o" ? "Más" : "Menos"} de ${r1(x.line)} ${kl[x.k]} · ${Math.round(x.p * 100)}%</small></div><span class="${x.ok ? "ok" : "no"}">${x.ok ? "✓" : "✕"} ${x.v}</span></div>`).join("");
  return `<section class="card acard">${head}${cal}
    <div class="vpm">${(() => { const R = 31, C = 2 * Math.PI * R, c = pc >= 55 ? "#16A34A" : pc >= 50 ? "#D97706" : "#DC2626"; return `<svg width="76" height="76" viewBox="0 0 76 76" aria-label="${pc}% acertadas"><circle cx="38" cy="38" r="${R}" fill="none" stroke="#E9ECF0" stroke-width="7"/><circle cx="38" cy="38" r="${R}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * pc / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/><text x="38" y="44" text-anchor="middle" class="vpt">${pc}%</text></svg>`; })()}
      <div class="vps"><div><span>Acertadas</span><b>${w} de ${n}</b></div><div><span>Día</span><b>${day ? esc(acFmt(day)) + (mode === "hoy" && day !== today ? " (último)" : "") : "todos"}</b></div><div><span>Partidos</span><b>${new Set(xs.map((x) => x.g.utc + x.g.home)).size}</b></div></div></div>
    ${mode === "all" ? `<small class="acttl">POR DÍA</small><div class="acdays">${days.map((k) => { const ys = acRows(k), p = acPct(ys); return `<button data-acgo="${k}" class="acday ${p >= 55 ? "hi" : p >= 50 ? "md" : "lo"}"><span><b>${esc(acFmt(k))}</b><small>${ys.filter((x) => x.ok).length} de ${ys.length} props</small></span><i><em style="width:${p}%"></em></i><b>${p}%</b></button>`; }).join("")}</div>` : ""}
    <small class="acttl">POR TIPO</small><div class="acchips">${types}</div>
    <small class="acttl">SEGÚN NUESTRO %</small><div class="acbars">${bars}</div>
    <p class="acnote">Si el modelo funciona, cuando dice más % debe acertar más.</p>
    <div class="acside">${side("o", "Más")}${side("u", "Menos")}</div>
    <small class="acttl">ÚLTIMAS</small><div>${last}</div>
    <p class="acnote">Sin el margen de la casa, DraftKings acierta ~50%.</p>
    ${info("Al empezar cada partido se guarda, para cada jugador con línea de DraftKings, el lado que marca la app en la pestaña Props (Más o Menos) y su %. Al terminar se compara con lo que hizo. Si no jugó, no cuenta. Las líneas estimadas (sin DraftKings) no cuentan.", "¿Cómo se cuenta?")}
  </section>`;
}
function renderAciertos() {
  const box = $("#acView"); if (!box) return;
  box.innerHTML = `<button class="acback" id="acBack">← Volver a Props</button>${aciertosHTML()}`;
  $("#acBack").addEventListener("click", () => { st.acOpen = false; renderAll(); window.scrollTo(0, 0); });
  const re2 = () => keepScroll(renderAciertos);
  box.querySelectorAll("[data-acm]").forEach((b) => b.addEventListener("click", () => { st.acMode = b.dataset.acm; re2(); }));
  box.querySelectorAll("[data-acd]").forEach((b) => b.addEventListener("click", () => { st.acDay = +b.dataset.acd; re2(); }));
  box.querySelectorAll("[data-acgo]").forEach((b) => b.addEventListener("click", () => { st.acMode = "cal"; st.acDay = +b.dataset.acgo; st.acCalM = null; renderAciertos(); window.scrollTo(0, 0); }));
  const cm = (dlt) => { const cur = st.acCalM || Math.floor((st.acDay || acDays()[0] || ymdET(new Date().toISOString())) / 100); let y = Math.floor(cur / 100), m = cur % 100 + dlt; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } st.acCalM = y * 100 + m; re2(); };
  const p1 = $("#acPrev"); if (p1) p1.addEventListener("click", () => cm(-1));
  const n1 = $("#acNext"); if (n1) n1.addEventListener("click", () => cm(1));
}
