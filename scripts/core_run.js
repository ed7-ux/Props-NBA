// Ejecuta el núcleo de la app (core.js) en GitHub con Node, para guardar EXACTAMENTE lo que la app muestra.
// Uso: node scripts/core_run.js <predict|value> <nba.json> <live.json> [id del partido] [ahora ISO]
"use strict";
const fs = require("fs");
const path = require("path");
const PNCore = require(path.join(__dirname, "..", "core.js"));

const [cmd, nbaPath, livePath, gidArg, nowArg] = process.argv.slice(2);
const D = JSON.parse(fs.readFileSync(nbaPath, "utf8"));
let LV = {};
try { LV = JSON.parse(fs.readFileSync(livePath, "utf8")); } catch (e) { /* sin titulares todavía */ }
D.hist = {};
PNCore.mergeLive(D, LV);
const { byTeam } = PNCore.prepare(D);
D.today = (D.today || []).filter((g) => D.teams[g.home] && D.teams[g.away]);
const C = PNCore.create({ D: () => D, byTeam: () => byTeam, injOf: (pid) => (D.injById && D.injById.get(pid)) || null });
const now = nowArg ? Date.parse(nowArg) : Date.now();
const r = (x, n = 2) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);

function predict(g) {
  const P = C.gamePredict(g.home, g.away);
  if (!P) return null;
  const B = C.gameBlend(P, g, 10, g.lines);            // mismo "Últimos 10" que ve la app por defecto
  const Q = C.quarters(P, g, { T: B.T, M: B.M, casino: !!B.mixed });
  const inj = (m) => m.list.map((x) => ({ id: x.p.id, n: x.p.n, lvl: x.lvl, v: r(x.ppg, 1) }));
  return {
    ph: r(B.h), pa: r(B.a), pHome: r(C.Phi(B.M / B.sdM), 4), sdM: r(B.sdM), sdT: r(B.sdT),
    q: [Q.qA, Q.qH],                                     // [visitante, local]: fórmula de antes (se sigue midiendo)
    q2: [Q.nw.qA, Q.nw.qH],                              // fórmula nueva por cuartos (la que se ve en la app desde el 22 dic)
    stats: { ph: r(P.ph), pa: r(P.pa), pHome: r(P.pHome, 4), sdM: r(P.sdM), sdT: r(P.sdT) },
    mkt: B.CC ? { T: r(B.CC.Tc), M: r(B.CC.Mc), kalshi: !!B.CC.kalshi } : null,
    ctx: { injHome: inj(P.mh), injAway: inj(P.ma), b2bHome: P.b2bH, b2bAway: P.b2bA },
    v: PNCore.MODEL_VERSION,
  };
}

// Props de un partido: el lado que marca la pestaña Props con la línea principal de DraftKings
function props(g) {
  const rows = [];
  [[g.home, g.away, true], [g.away, g.home, false]].forEach(([t, opp, home]) => C.teamPlayers(t).forEach((p) => {
    PNCore.STATS.filter((s) => s.k !== "SB").forEach((sd) => {
      const b = D.odds && D.odds[String(p.id)] && D.odds[String(p.id)][sd.k];
      if (!b || !b.main || b.main[0] == null) return;
      const [line, oO, oU] = b.main, m = C.model(p, sd, opp, home, line);
      if (!m || m.pOver == null || !isFinite(m.pOver)) return;
      const ov = m.pOver >= 0.5;
      rows.push({ pid: p.id, k: sd.k, line, side: ov ? "o" : "u", p: r(ov ? m.pOver : 1 - m.pOver, 3), odds: (ov ? oO : oU) || null });
    });
  }));
  return rows;
}

let out = {};
if (cmd === "props") {
  const g = D.today.find((x) => x.id === gidArg);
  out = g ? props(g) : [];
} else if (cmd === "predict") {
  D.today.forEach((g) => { if (g.id && g.utc && Date.parse(g.utc) > now) { const p = predict(g); if (p) out[g.id] = p; } });
} else if (cmd === "value") {
  const g = D.today.find((x) => x.id === gidArg);
  const pick = (rg) => (x) => Object.assign({
    pid: x.p.id, n: x.p.n, t: x.p.t, opp: x.opp, k: x.sd.k, line: x.line, side: x.side === "over" ? "o" : "u",
    odds: r(x.odd, 3), p: r(x.pr, 3), edge: r(x.edge, 3), mv: PNCore.MODEL_VERSION,
  }, rg ? { rg } : {});
  out = g ? C.valueCandidates([g], ["PTS", "REB", "AST"], null).map(pick(null))
    .concat(C.valueCandidates([g], ["PTS", "REB", "AST"], null, "baja").map(pick("baja"))) : [];
} else {
  console.error("comando desconocido: " + cmd);
  process.exit(2);
}
process.stdout.write(JSON.stringify(out));
