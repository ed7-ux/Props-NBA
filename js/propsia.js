/* Props NBA · Pestaña Props IA: generador, boletos (Mis boletos), cuotas con valor. */
"use strict";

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
const loadB = () => { try { const b = JSON.parse(localStorage.getItem(BKEY) || "[]"); return Array.isArray(b) ? b.filter((t) => t && Array.isArray(t.legs) && t.legs.length) : []; } catch (e) { return []; } };
const saveB = (list) => { try { localStorage.setItem(BKEY, JSON.stringify(list.slice(0, 400))); return true; } catch (e) { return false; } };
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
    c.textAlign = "left"; c.fillStyle = "#E8EDF5"; c.font = F(700, 17, "d"); c.fillText("Pick&Roll", 60, 37);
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
      try { await navigator.share({ files: [file], title: "Mi boleto · Pick&Roll" }); } catch (e) { /* cancelado */ }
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
  // Los mismos candidatos que guarda GitHub para Rendimiento (core.js); aquí solo se agregan los "por qué"
  return C.valueCandidates(games, st.ia.types, usedElsewhere(), st.ia.vOdd || "alta").map((x) => {
    const { p, m, side, opp } = x, why = [];
    if (m.fDef > 1.04 && side === "over") why.push(`${teamName(opp)} permite ${Math.round((m.fDef - 1) * 100)} % más`);
    if (m.fDef < 0.96 && side === "under") why.push(`${teamName(opp)} permite ${Math.round((1 - m.fDef) * 100)} % menos`);
    if (starterOf(p) === "yes") why.push("titular confirmado");
    const mins = avg(p.g.slice(-10).map((g) => g[3]));
    if (m.expMin > mins + 2 && side === "over") why.push(`más minutos esperados (${Math.round(m.expMin)})`);
    return { ...x, why };
  });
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
// Selector de rango de cuota (Cuotas con valor)
const VODDS = [["baja", "1.50 – 1.70", "más seguras"], ["alta", "1.71 o más", "más pago"]];
const vOddTxt = () => (st.ia.vOdd === "baja" ? "de <b>1.50 a 1.70</b>" : "de <b>1.71 o más</b>");
const vOddSeg = () => `<div class="sub">Cuota</div><div class="seg wide vodds" role="group" aria-label="Rango de cuota">${VODDS.map(([k, l, s]) => `<button data-vo="${k}" aria-pressed="${(st.ia.vOdd || "alta") === k}">${l}<small>${s}</small></button>`).join("")}</div>`;
function valueHTML() {
  if (!st.ia.vGo) {
    return `<section class="card vcard" id="iaValCard">
    <div class="tview man"><span>🔍 Cuotas con valor</span><span class="tvb"><button class="linkbtn" id="valBack">← Volver</button></span></div>
    <div class="sub">Partidos</div>
    ${gamePicker("v")}
    ${vOddSeg()}
    <button class="iabtn val" id="valGo">🔍 Buscar</button>
    <p class="iaintro">Elige un partido o todos y presiona <b>Buscar</b>. Te muestra la selección <b>más probable</b> donde el casino paga más de lo que debería, con cuotas ${vOddTxt()}.</p>
  </section>`;
  }
  const all = valueList();
  const idx = all.length ? (st.ia.vIdx || 0) % all.length : 0;
  const xs = all.length ? [all[idx]] : [];
  const body = xs.length ? xs.map((x) => { const i = idx; return `<div class="vrow">
      <div class="vtop">${photo(x.p.id, x.p.n, "ph")}<div class="vname"><b>${esc(x.p.n)}</b><small>${esc(x.p.t)} ${x.home ? "vs" : "@"} ${esc(x.opp)} · ${new Date(x.gm.utc).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</small></div><span class="vodd">${fmtDec(x.odd)}<small>${st.ia.vOdd === "baja" ? "1.50–1.70" : "1.71+"}</small></span></div>
      <div class="vbet">${x.side === "over" ? "Más" : "Menos"} de ${r1(x.line)} ${esc(x.sd.unit)} <span>· esperamos ${r1(x.proj)}</span></div>
      <div class="vcmp"><span>Estadísticas</span><div><i class="cs" style="width:${Math.round(x.pr * 100)}%"></i></div><b>${Math.round(x.pr * 100)}%</b>
        <span>Según el momio</span><div><i class="bk" style="width:${Math.round(x.fair * 100)}%"></i></div><b>${Math.round(x.fair * 100)}%</b></div>
      <div class="vedge">Ventaja de <b>+${Math.round(x.edge * 100)} puntos</b> · ganancia esperada <b style="white-space:nowrap">+${Math.round(x.ev * 100)} %</b></div>
      <div class="vhits"><small>Veces que ${x.side === "over" ? "pasó" : "quedó debajo de"} la línea de ${r1(x.line)}:</small><div class="hits">${[5, 10, 15, 20].map((k) => { const gs = x.p.g.slice(-k); const h = gs.filter((g) => (x.side === "over" ? val(g, x.sd) > x.line : val(g, x.sd) < x.line)).length; const avgK = avg(gs.map((g) => val(g, x.sd))); return `<span class="${gs.length && h / gs.length >= 0.7 ? "hi" : gs.length && h / gs.length >= 0.5 ? "md" : "lo"}"><small>Últ. ${k}</small><b>${h}/${gs.length}</b><small>prom. ${r1(avgK)}</small></span>`; }).join("")}</div></div>
      ${x.why.length ? `<div class="vwhy">${x.why.map((w) => `<i>${esc(w)}</i>`).join("")}</div>` : ""}
      ${x.edge >= 0.08 ? `<div class="alert dtd"><b>⚠️ Diferencia muy grande.</b> Cuando el casino se aleja tanto de las estadísticas, muchas veces sabe algo que la app todavía no tiene (minutos limitados, lesión, descanso). Revisa las noticias del jugador antes de apostar.</div>` : ""}
      <button class="tx vadd" data-vadd="${i}">＋ Agregar a Mi Props IA</button>
    </div>`; }).join("") : `<p class="iaintro">Ahora mismo no encontré cuotas con valor claro ${st.ia.vOdd === "baja" ? "de 1.50 a 1.70 " : ""}en ${st.ia.vGames ? "este partido" : "los partidos de hoy"} con los tipos de apuesta que elegiste. ${st.ia.vOdd === "baja" ? "En este rango es más difícil: el margen de la casa pesa más, así que solo sale cuando la ventaja es clara. Prueba con 1.71 o más o vuelve más tarde." : "Prueba con más tipos de apuesta o vuelve más tarde: las líneas se mueven, sobre todo cuando salen lesiones."}</p>`;
  st.ia.vals = all;
  return `<section class="card vcard" id="iaValCard">
    <div class="tview man"><span>🔍 Cuotas con valor</span><span class="tvb"><button class="linkbtn" id="valBack">← Volver</button></span></div>
    <div class="sub">Partidos</div>
    ${gamePicker("v")}
    ${vOddSeg()}
    ${all.length > 1 ? `<button class="iabtn alt" id="valNext">🔍 Buscar otra (${idx + 1} de ${all.length})</button>` : all.length === 1 ? `<button class="iabtn alt" disabled>Es la única opción (1 de 1)</button>` : `<button class="iabtn val" id="valGo">🔍 Buscar de nuevo</button>`}
    <p class="iaintro">La selección <b>más probable</b> donde, según las estadísticas, <b>el casino paga más de lo que debería</b>: la probabilidad de las estadísticas es claramente mayor que la que marca el momio de ${esc(String(D.oddsBook || "la casa").replace(/^Draft Kings$/i, "DraftKings"))}. Solo cuotas ${vOddTxt()}.</p>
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
    ticket = (D.today || []).every((g) => started(g)) ? `<div class="card" id="iaEmpty">Ya empezaron todos los partidos de hoy. Props IA arma boletos solo con partidos que no han comenzado.</div>` : `<div class="card" id="iaEmpty">No encontré selecciones suficientes para ese momio con los partidos elegidos. ${st.ia.legs >= 4 ? `Con <b>${st.ia.legs} selecciones</b> cada una debe pagar poco (≈${fmtDec(Math.pow(st.ia.target, 1 / st.ia.legs))}) y se usan máximo 3 por partido, así que hacen falta al menos ${Math.ceil(st.ia.legs / 3)} partidos sin empezar. ` : ""}Prueba con más partidos, otro momio, menos selecciones o más tipos de apuesta.</div>`;
  }

  // Monto por pick (se guarda en este teléfono)
  const stakeGet = () => { try { const v = +localStorage.getItem("propsnba_stake"); return v > 0 ? v : 100; } catch (e) { return 100; } };
  const money = (v) => "$" + Math.round(v).toLocaleString("es-MX");
  // Rendimiento de las cuotas con valor (guardadas por GitHub al empezar cada partido)
  const perf = (() => {
    const all = Object.values((D.valor && D.valor.games) || {}).sort((a, b) => Date.parse(a.utc) - Date.parse(b.utc));
    const cut = st.ia.vRange === "all" ? 0 : Date.now() - 7 * 864e5;
    const xsAll = all.filter((g) => Date.parse(g.utc) >= cut).flatMap((g) => (g.picks || []).map((p) => ({ ...p, utc: g.utc, home: g.home, away: g.away })))
      .filter((p) => p.r === "win" || p.r === "loss");
    // Rango de cuota: las guardadas sin "rg" son las de 1.71 o más (como siempre)
    const rgOf = (p) => (p.rg === "baja" ? "baja" : "alta"), vo = st.ia.vOddR || "all";
    const xs = vo === "all" ? xsAll : xsAll.filter((p) => rgOf(p) === vo);
    const stat = (ys) => { const n2 = ys.length, w2 = ys.filter((p) => p.r === "win").length; return { n: n2, w: w2, pct: n2 ? Math.round(w2 / n2 * 100) : null, u: ys.reduce((t, p) => t + (p.r === "win" ? p.odds - 1 : -1), 0) }; };
    const cmpCard = (k, l) => { const s = stat(xsAll.filter((p) => rgOf(p) === k)); return `<button class="vcr${vo === k ? " on" : ""}" data-vo2="${k}"><small>${l}</small><b>${s.n ? s.pct + "%" : "—"}</b><span>${s.n ? `${s.w}/${s.n} · <em class="${s.u >= 0 ? "up" : "dn"}">${s.u >= 0 ? "+" : "−"}${Math.abs(s.u).toFixed(1)} u</em>` : "sin datos aún"}</span></button>`; };
    const head = `<div class="vph"><b>Cuotas con valor</b><div class="vpr">${[["7", "7 días"], ["all", "Todo"]].map(([k, l]) => `<button data-vr="${k}" aria-pressed="${(st.ia.vRange || "7") === k}">${l}</button>`).join("")}</div></div>
      <div class="seg wide vodds2" role="group" aria-label="Rango de cuota">${[["all", "Todas"], ["baja", "1.50–1.70"], ["alta", "1.71+"]].map(([k, l]) => `<button data-vo2="${k}" aria-pressed="${vo === k}">${l}</button>`).join("")}</div>`;
    const cmp = `<div class="vcrt"><small>COMPARAR RANGOS</small><div class="vcrs">${cmpCard("baja", "1.50 – 1.70")}${cmpCard("alta", "1.71 o más")}</div></div>`;
    if (!xs.length) return `<div class="vperf">${head}<p class="vpe">${vo === "baja" ? "Las de 1.50 a 1.70 se empezaron a guardar hoy. " : ""}Se guardan solas al empezar cada partido y se califican al terminar. Aquí verás qué tan acertadas fueron en cuanto termine el primer partido medido.</p>${xsAll.length ? cmp : ""}</div>`;
    const n = xs.length, w = xs.filter((p) => p.r === "win").length, pct = Math.round(w / n * 100);
    const units = xs.reduce((t, p) => t + (p.r === "win" ? p.odds - 1 : -1), 0);
    const avgO = xs.reduce((t, p) => t + p.odds, 0) / n, need = Math.round(100 / avgO);
    let c = 0; const cum = [0].concat(xs.map((p) => (c += p.r === "win" ? p.odds - 1 : -1)));
    const lo = Math.min(...cum), hi = Math.max(...cum), Wd = 300, Hd = 64, y = (v) => 6 + ((hi - v) / (hi - lo || 1)) * (Hd - 12);
    const pts = cum.map((v, i) => `${((i * Wd) / Math.max(1, cum.length - 1)).toFixed(1)},${y(v).toFixed(1)}`);
    const R = 30, C = 2 * Math.PI * R, col = pct >= need ? "#16A34A" : "#DC2626";
    const K = { PTS: "pts", REB: "reb", AST: "ast", FG3M: "triples", PR: "pts+reb", PRA: "pts+reb+ast" };
    const shortN = (n2) => { const ww = n2.split(" "); return ww.length > 1 ? ww.slice(1).join(" ") : n2; };
    const list = xs.slice().reverse().slice(0, st.ia.vAll ? 100 : 3);
    const d0 = new Date(xs[0].utc).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    return `<div class="vperf">${head}
      <div class="vpm"><svg width="76" height="76" viewBox="0 0 76 76" aria-label="${pct}% acertadas"><circle cx="38" cy="38" r="${R}" fill="none" stroke="#E9ECF0" stroke-width="7"/><circle cx="38" cy="38" r="${R}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/><text x="38" y="44" text-anchor="middle" class="vpt">${pct}%</text></svg>
        <div class="vps"><div><span>Acertadas</span><b>${w} de ${n}</b></div><div><span>Ganancia</span><b class="${units >= 0 ? "up" : "dn"}">${units >= 0 ? "+" : "−"}${Math.abs(units).toFixed(1)} u</b></div><div><span>Cuota media</span><b>${avgO.toFixed(2)} <small>necesita ${need}%</small></b></div></div></div>
      ${cmp}
      <div class="vstk" data-n="${n}" data-u="${units.toFixed(4)}">
        <label><span>Apuesta por pick</span><i>$<input id="vStake" inputmode="decimal" aria-label="Apuesta por pick" value="${esc(String(stakeGet()))}"></i></label>
        <div class="vstk2"><div><small>Apostado</small><b id="vStkIn">${money(stakeGet() * n)}</b></div><div class="${units >= 0 ? "up" : "dn"}" id="vStkBox"><small>Resultado</small><b id="vStkOut">${(units >= 0 ? "+" : "−") + money(Math.abs(units * stakeGet()))}</b></div></div>
      </div>
      ${n > 1 ? `<svg viewBox="0 0 ${Wd} ${Hd}" class="vpc" preserveAspectRatio="none"><defs><linearGradient id="vpg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".25"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
        <line x1="0" y1="${y(0).toFixed(1)}" x2="${Wd}" y2="${y(0).toFixed(1)}" stroke="#C9CED6" stroke-dasharray="3 3"/><path d="M${pts.join(" L")} L${Wd},${Hd} L0,${Hd} Z" fill="url(#vpg)"/><path d="M${pts.join(" L")}" fill="none" stroke="${col}" stroke-width="2"/></svg>
      <div class="vpx"><span>${esc(d0)}</span><span>Ganancia acumulada</span><span>hoy</span></div>` : ""}
      <div class="vpl"><small>ÚLTIMAS</small>${list.map((p) => `<div class="vpi">${photo(p.pid, p.n, "pa")}<div><b>${esc(shortN(p.n))} · ${p.side === "u" ? "Menos" : "Más"} de ${r1(p.line)} ${K[p.k] || ""}</b><small>${esc(p.away)} @ ${esc(p.home)} · ${fmtDec(p.odds)}</small></div><span class="${p.r === "win" ? "ok" : "no"}">${p.r === "win" ? "✓" : "✕"} ${p.v != null ? r1(p.v) : ""}</span></div>`).join("")}
        ${n > 3 ? `<button class="vpall" id="vpAll">${st.ia.vAll ? "Ver menos" : `Ver las ${n} ›`}</button>` : ""}</div>
    </div>`;
  })();

  const iaSeg = `<div class="bktog iaseg" role="tablist" aria-label="Sección">${[["gen", "Props IA"], ["perf", "Rendimiento"]].map(([k, l]) => `<button role="tab" data-iaseg="${k}" aria-pressed="${(st.ia.sec || "gen") === k}">${l}</button>`).join("")}</div>`;
  if (st.ia.sec === "perf") {
    box.innerHTML = `<section class="card">${iaSeg}${perf}
      ${info("Al empezar cada partido se guardan todas sus cuotas con valor (Puntos, Rebotes y Asistencias, con la línea y la cuota finales de DraftKings) y al terminar se marcan solas. Se miden por separado las de cuota 1.50 a 1.70 y las de 1.71 o más. Ganancia = si se apostara 1 unidad a cada una. Cuota media: el % que hace falta acertar para no perder.", "¿Cómo se cuenta?")}</section>`;
    box.querySelectorAll("[data-iaseg]").forEach((b) => b.addEventListener("click", () => { st.ia.sec = b.dataset.iaseg; keepScroll(renderIA); }));
    box.querySelectorAll("[data-vr]").forEach((b) => b.addEventListener("click", () => { st.ia.vRange = b.dataset.vr; keepScroll(renderIA); }));
    box.querySelectorAll("[data-vo2]").forEach((b) => b.addEventListener("click", () => { st.ia.vOddR = st.ia.vOddR === b.dataset.vo2 && b.classList.contains("vcr") ? "all" : b.dataset.vo2; st.ia.vAll = false; keepScroll(renderIA); }));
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
    <label class="ddsel lgsel"><span class="sr">Selecciones</span><select id="iaLegs">${Array.from({ length: 16 }, (_, n) => `<option value="${n}"${n === (st.ia.legs || 0) ? " selected" : ""}>${n ? `${n} ${n === 1 ? "selección" : "selecciones"}` : "Auto (2 a 6, la más segura)"}</option>`).join("")}</select></label>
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
  const lgs = $("#iaLegs"); if (lgs) lgs.addEventListener("change", () => { st.ia.legs = +lgs.value; st.ia.seed = 0; st.ia.made = false; re(); });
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
  box.querySelectorAll("[data-vo]").forEach((b) => b.addEventListener("click", () => {
    st.ia.vOdd = b.dataset.vo; st.ia.vIdx = 0; const y = window.scrollY; re(); window.scrollTo(0, y);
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
    const nid = Date.now().toString(36);
    if (old) { old.total = c.total; old.legs = c.legs; }
    else list.unshift({ id: nid, saved: new Date().toISOString(), total: c.total, legs: c.legs });
    if (!saveB(list)) { alert("No se pudo guardar en este navegador."); return; }
    if (!old) {
      // Generar y Armar: al guardar se vacía lo que estabas armando y se muestra el boleto ya guardado
      st.ia.manual = false; st.ia.mlegs = []; st.ia.sugSeen = {}; st.ia.swapOpen = null; st.ia.made = false; st.ia.excl = [];
      st.ia.view = nid; st.ia.lines = {}; st.ia.odds = {}; st.ia.swap = {}; st.ia.total = ""; st.ia.savedSig = "open";
      re();
      const tk = box.querySelector(".ticket"); if (tk) tk.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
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
