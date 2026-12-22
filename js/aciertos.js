/* Props NBA · Pestaña Props: aciertos de la app (data/aciertos.json, lo guarda y califica GitHub). */
"use strict";

// Filas: [pid, k, línea, "o"/"u", prob, cuota, hizo, r]  r: 1 acertó · 0 falló · -1 no jugó
function acRows(range) {
  const games = Object.values((D.aciertos && D.aciertos.games) || {}).filter((g) => g.done);
  const cut = range === "all" ? 0 : Date.now() - 7 * 864e5;
  return games.filter((g) => Date.parse(g.utc) >= cut).sort((a, b) => Date.parse(b.utc) - Date.parse(a.utc))
    .flatMap((g) => g.p.filter((r) => r[7] === 0 || r[7] === 1).map((r) => ({ pid: r[0], k: r[1], line: r[2], side: r[3], p: r[4], odds: r[5], v: r[6], ok: r[7] === 1, g })));
}
const acPct = (xs) => (xs.length ? Math.round(xs.filter((x) => x.ok).length / xs.length * 100) : null);
// % total para el botón junto al buscador (todo lo guardado)
const acBtnTxt = () => { const p = acPct(acRows("all")); return p == null ? "—" : p + "%"; };

function aciertosHTML() {
  const range = st.acRange || "7";
  let xs = acRows(range);
  const head = `<div class="vph"><div><b>Aciertos de la app</b><small class="acsub">Todas las props con línea de DraftKings</small></div><div class="vpr">${[["7", "7 días"], ["all", "Todo"]].map(([k, l]) => `<button data-acr="${k}" aria-pressed="${range === k}">${l}</button>`).join("")}</div></div>`;
  if (!xs.length) {
    return `<section class="card acard">${head}<p class="vpe">Se empezaron a contar el 22 de diciembre. Al empezar cada partido se guarda el lado que marca la app en cada prop (Puntos, Rebotes, Asistencias, Triples, P+R y P+R+A) y al terminar se califica sola. Aquí verás el resultado en cuanto termine el primer partido medido.</p></section>`;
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
  return `<section class="card acard">${head}
    <div class="vpm">${(() => { const R = 31, C = 2 * Math.PI * R, c = pc >= 55 ? "#4ADE80" : pc >= 50 ? "#FBBF24" : "#FF6B81"; return `<svg width="76" height="76" viewBox="0 0 76 76" aria-label="${pc}% acertadas"><circle cx="38" cy="38" r="${R}" fill="none" stroke="#222C3B" stroke-width="7"/><circle cx="38" cy="38" r="${R}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * pc / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/><text x="38" y="44" text-anchor="middle" class="vpt">${pc}%</text></svg>`; })()}
      <div class="vps"><div><span>Acertadas</span><b>${w} de ${n}</b></div><div><span>Línea de</span><b>DraftKings</b></div><div><span>Sin margen, la casa</span><b>~50%</b></div></div></div>
    <small class="acttl">POR TIPO</small><div class="acchips">${types}</div>
    <small class="acttl">SEGÚN NUESTRO %</small><div class="acbars">${bars}</div>
    <p class="acnote">Si el modelo funciona, cuando dice más % debe acertar más.</p>
    <div class="acside">${side("o", "Más")}${side("u", "Menos")}</div>
    <small class="acttl">ÚLTIMAS</small><div>${last}</div>
    ${info("Al empezar cada partido se guarda, para cada jugador con línea de DraftKings, el lado que marca la app en la pestaña Props (Más o Menos) y su %. Al terminar se compara con lo que hizo. Si no jugó, no cuenta. Las líneas estimadas (sin DraftKings) no cuentan.", "¿Cómo se cuenta?")}
  </section>`;
}
function renderAciertos() {
  const box = $("#acView"); if (!box) return;
  box.innerHTML = `<button class="acback" id="acBack">← Volver a Props</button>${aciertosHTML()}`;
  $("#acBack").addEventListener("click", () => { st.acOpen = false; renderAll(); window.scrollTo(0, 0); });
  box.querySelectorAll("[data-acr]").forEach((b) => b.addEventListener("click", () => { st.acRange = b.dataset.acr; keepScroll(renderAciertos); }));
}
