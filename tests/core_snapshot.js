// Calcula con core.js un resumen de TODO lo que la app muestra (con datos congelados) y lo compara con lo esperado.
// Uso: node tests/core_snapshot.js            -> compara con tests/expected.json
//      node tests/core_snapshot.js --guardar  -> guarda lo actual como esperado (solo si el cambio es a propósito)
"use strict";
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const PNCore = require(path.join(__dirname, "..", "core.js"));
const rd = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "fixtures", f))).toString("utf8"));
const D = rd("nba.json.gz"), LV = rd("titulares.json.gz");
D.hist = {};
PNCore.mergeLive(D, LV);
const { byTeam } = PNCore.prepare(D);
D.today = (D.today || []).filter((g) => D.teams[g.home] && D.teams[g.away]);
const C = PNCore.create({ D: () => D, byTeam: () => byTeam, injOf: (pid) => (D.injById && D.injById.get(pid)) || null });
const r = (x) => (x == null || !isFinite(x) ? x : Math.round(x * 1e6) / 1e6);
const out = { version: PNCore.MODEL_VERSION, games: {}, props: {}, value: {}, odds: [] };
D.today.forEach((g) => {
  const P = C.gamePredict(g.home, g.away);
  const o = {};
  [5, 10, 15, 20].forEach((N) => {
    const B = C.gameBlend(P, g, N, g.lines), Q = C.quarters(P, g, { T: B.T, M: B.M });
    o["N" + N] = { a: r(B.a), h: r(B.h), sdM: r(B.sdM), sdT: r(B.sdT), q: [Q.qA, Q.qH], q2: [Q.nw.qA, Q.nw.qH] };
  });
  o.stats = { ph: r(P.ph), pa: r(P.pa), pHome: r(P.pHome) };
  out.games[g.id] = o;
  out.value[g.id] = C.valueCandidates([g], ["PTS", "REB", "AST"], null).map((x) => [x.p.id, x.sd.k, x.side, x.line, r(x.pr)]);
  out.value[g.id + "|baja"] = C.valueCandidates([g], ["PTS", "REB", "AST"], null, "baja").map((x) => [x.p.id, x.sd.k, x.side, x.line, r(x.pr)]);
  // props: los 8 con más minutos de cada equipo, todos los tipos, línea DraftKings o la redondeada
  [[g.home, g.away, true], [g.away, g.home, false]].forEach(([t, opp, home]) => {
    C.teamPlayers(t).slice(0, 8).forEach((p) => {
      PNCore.STATS.filter((s) => s.k !== "SB").forEach((sd) => {
        const bk = D.odds && D.odds[String(p.id)] && D.odds[String(p.id)][sd.k];
        const line = bk && bk.main ? bk.main[0] : 10.5;
        const m = C.model(p, sd, opp, home, line);
        out.props[`${p.id}|${sd.k}|${line}`] = [r(m.proj), r(m.pOver), r(m.pStat)];
      });
    });
  });
});
const seqs = [[["t", 20.5, 1.9, 1.9], ["t", 21.5, 1.85, 1.95]], [["t", 20.5, 1.9, 1.9], ["t", 20.5, 1.8, 2.0]], [["t", 20.5, 1.9, 1.9], ["t", 19.5, 1.8, 2.0]]];
out.odds = seqs.map((s) => C.oddsRead(s));
const exp = path.join(__dirname, "expected.json");
if (process.argv.includes("--guardar")) { fs.writeFileSync(exp, JSON.stringify(out)); console.log("guardado:", Object.keys(out.props).length, "props,", Object.keys(out.games).length, "partidos"); process.exit(0); }
const want = JSON.parse(fs.readFileSync(exp, "utf8"));
const diffs = [];
const walk = (a, b, k) => {
  if (typeof a === "object" && a && typeof b === "object" && b) { new Set([...Object.keys(a), ...Object.keys(b)]).forEach((x) => walk(a[x], b[x], k + "." + x)); }
  else if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`${k}: esperado ${JSON.stringify(b)} · ahora ${JSON.stringify(a)}`);
};
walk(out, want, "");
if (diffs.length) { console.error(`✕ ${diffs.length} cálculos cambiaron:\n` + diffs.slice(0, 30).join("\n")); process.exit(1); }
console.log(`✓ núcleo igual: ${Object.keys(out.props).length} props, ${Object.keys(out.games).length} partidos, cuotas con valor y lectura de odds`);
