// Cuartos (fórmula nueva) con core.js para un escenario dado: node tests/cuartos_js.js escenario.json
"use strict";
const fs = require("fs"), path = require("path");
const PNCore = require(path.join(__dirname, "..", "core.js"));
const S = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const D = { tg: S.tg, qm: S.qm, kalshi: {}, players: [], teams: {}, today: [] };
const C = PNCore.create({ D: () => D, byTeam: () => new Map(), injOf: () => null });
const Q = C.quarters({ home: S.home, away: S.away }, null, { T: S.T, M: S.M });
process.stdout.write(JSON.stringify([Q.nw.qA, Q.nw.qH]));
