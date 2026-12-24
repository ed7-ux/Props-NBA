/* Props NBA — núcleo de cálculo (un solo lugar para los modelos).
 * Lo usan la app (navegador) y GitHub (Node: scripts/core_run.js) para que los cálculos sean idénticos.
 * Aquí no hay nada de pantalla: solo números.
 */
(function (root) {
  "use strict";
  const MODEL_VERSION = "2026.12.22";   // súbelo cuando cambie una fórmula (se guarda con cada pronóstico)

  const STATS = [
    { k: "PTS", label: "Puntos", unit: "puntos", idx: [0] },
    { k: "REB", label: "Rebotes", unit: "rebotes", idx: [1] },
    { k: "AST", label: "Asistencias", unit: "asistencias", idx: [2] },
    { k: "FG3M", label: "Triples", unit: "triples", idx: [3] },
    { k: "PR", label: "Pts + Reb", unit: "pts+reb", idx: [0, 1] },
    { k: "PRA", label: "Pts + Reb + Ast", unit: "pts+reb+ast", idx: [0, 1, 2] },
    { k: "SB", label: "Robos + Tapones", unit: "robos+tapones", idx: [4, 5] },
  ];
  const MIN_LINE = { PTS: 9.5, REB: 3.5, AST: 2.5, FG3M: 1.5, PR: 14.5, PRA: 17.5 };

  // get = { D: () => datos, byTeam: () => Map equipo -> jugadores, injOf: (pid) => lesión o null }
  function create(get) {
    let D = null, byTeam = new Map(), injOf = () => null;
    const sync = () => { D = get.D(); byTeam = get.byTeam(); injOf = get.injOf; };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const avg = (a) => (a.length ? sum(a) / a.length : 0);
    const val = (g, sd) => sd.idx.reduce((t, i) => t + (g[4 + i] || 0), 0);

    function erf(x) { // Abramowitz-Stegun
      const s = Math.sign(x); x = Math.abs(x);
      const t = 1 / (1 + 0.3275911 * x);
      const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
      return s * y;
    }
    const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
    function perMin(games, sd) {
      const m = sum(games.map((g) => g[3]));
      return m > 0 ? sum(games.map((g) => val(g, sd))) / m : 0;
    }
    function injInfo(i) {
      const s = (i.s || "").toLowerCase();
      if (i.susp) return { txt: "Suspendido", lvl: "out" };
      if (s === "out") return { txt: "Fuera", lvl: "out" };
      if (s.includes("doubt")) return { txt: "Poco probable", lvl: "out" };
      if (s.includes("question") || s.includes("day")) return { txt: "Duda", lvl: "dtd" };
      if (s.includes("probable")) return { txt: "Probable", lvl: "ok" };
      return { txt: i.s || "Reporte", lvl: "dtd" };
    }
    // Calibración medida con ~65,000 líneas de esta temporada (probabilidad que daba el modelo -> % real de acierto).
    // Un punto menos que lo medido, para ser conservadores.
    const CAL = [[0.5, 0.5], [0.6, 0.59], [0.66, 0.665], [0.71, 0.725], [0.76, 0.79], [0.81, 0.855], [0.86, 0.91], [0.89, 0.94], [0.915, 0.965], [0.93, 0.975], [0.97, 0.98]];
    function cal(p) {
      for (let i = 1; i < CAL.length; i++) {
        const [x0, y0] = CAL[i - 1], [x1, y1] = CAL[i];
        if (p <= x1) return y0 + (y1 - y0) * (p - x0) / (x1 - x0);
      }
      return CAL[CAL.length - 1][1];
    }
    const calSym = (p) => (p >= 0.5 ? cal(p) : 1 - cal(1 - p));

    // ---------- Modelo de proyección ----------
    const PROP_W_MKT = 0.65;   // peso de DraftKings (sin margen) en la probabilidad de una prop
    const PROP_NOMKT = 0.6;    // sin cuota del casino, la probabilidad de las estadísticas se acerca al 50 % (era demasiado segura)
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
      // Mitad curva normal y mitad "cuántas veces la pasó" (probado con 18,510 props: acierta más que 75/25)
      const pStat = calSym(clamp(0.5 + 0.88 * (0.5 * pN + 0.5 * pE - 0.5), 0.03, 0.97));

      // Mezcla con DraftKings: su línea principal (las dos cuotas, sin margen) da el promedio que espera la casa.
      // Probado con 748 props con línea real: solo estadísticas decía 64 % y acertaba 55 %; con 65 % casino queda calibrado.
      let pOver = 0.5 + PROP_NOMKT * (pStat - 0.5), pMkt = null, projMkt = null;
      const bk = D.odds && D.odds[String(p.id)] && D.odds[String(p.id)][sd.k];
      if (bk && bk.main && bk.main[1] > 1 && bk.main[2] > 1) {
        const fo = (1 / bk.main[1]) / (1 / bk.main[1] + 1 / bk.main[2]);
        projMkt = bk.main[0] + sdv * invPhi(fo);
        pMkt = clamp(1 - Phi((line - projMkt) / sdv), 0.02, 0.98);
        pOver = PROP_W_MKT * pMkt + (1 - PROP_W_MKT) * pStat;
      }
      const projFinal = projMkt != null ? PROP_W_MKT * projMkt + (1 - PROP_W_MKT) * proj : proj;

      return { G, proj: projFinal, projStat: proj, projMkt, base, expMin, rawDef, fDef, fHA, fH2H, dDef, dHA, dH2H, pOver, pStat, pMkt, h2h, all, sdv, nGames: G.length };
    }
    function teamDates(team, n = 10) {
      const ds = new Set();
      (byTeam.get(team) || []).forEach((p) => p.g.forEach((g) => ds.add(g[0])));
      return [...ds].sort((x, y) => x - y).slice(-n);
    }
    // Valor por partido (pts + 0.5 reb + 0.8 ast + robos + tapones) de los habituales que faltan, últimos 15 partidos del equipo.
    // Probado con 1,357 partidos: baja el error de la diferencia de 11.38 a 11.13 pts.
    const pValue = (g) => g[4] + 0.5 * g[5] + 0.8 * g[6] + (g[8] || 0) + (g[9] || 0);
    function missing(team) {
      const dates = new Set(teamDates(team, 15));
      const n = Math.max(1, dates.size);
      const out = [];
      let pts = 0, val = 0;
      (byTeam.get(team) || []).forEach((p) => {
        const i = injOf(p.id);
        if (!i) return;
        const lvl = injInfo(i).lvl;
        if (lvl === "ok") return;
        const rec = p.g.filter((g) => dates.has(g[0]));
        const mins = sum(rec.map((g) => g[3])) / n;
        if (mins < 12) return;                                  // casi no jugaba: ya está descontado
        const ppg = sum(rec.map((g) => g[4])) / n, vpg = sum(rec.map(pValue)) / n;
        const w = lvl === "out" ? 1 : 0.5;                      // "duda": mitad de probabilidad de faltar
        pts += ppg * w; val += vpg * w;
        out.push({ p, ppg, lvl, txt: injInfo(i).txt });
      });
      return { pts, val, list: out.sort((x, y) => y.ppg - x.ppg) };
    }

    function gamePredict(home, away) {
      const G = D.gm;
      if (!G || !G.teams[home] || !G.teams[away]) return null;
      const th = G.teams[home], ta = G.teams[away];
      const poss = G.Lp + th.p + ta.p;
      let ph = (G.L + th.o + ta.d + G.h) * poss / 100;
      let pa = (G.L + ta.o + th.d - G.h) * poss / 100;
      { const mid = (ph + pa) / 2, half = ((ph - pa) / 2) * (G.mScale || 1); ph = mid + half; pa = mid - half; }   // la diferencia se quedaba corta
      const base = { ph, pa };
      const mh = missing(home), ma = missing(away);
      // Cansancio: jugó ayer (back-to-back)
      const gm0 = (D.today || []).find((x) => x.home === home && x.away === away);
      const gday = ymdET(gm0 && gm0.utc ? gm0.utc : new Date().toISOString());
      const prevDay = (() => { const d = new Date(Date.UTC(gday / 1e4 | 0, (gday / 100 | 0) % 100 - 1, gday % 100) - 864e5); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); })();
      const b2b = (t) => ((D.tg || {})[t] || []).some((r) => r[0] === prevDay);
      const b2bH = b2b(home), b2bA = b2b(away);
      const rest = (G.b2b || 0) * ((b2bA ? 1 : 0) - (b2bH ? 1 : 0));
      const swing = G.kMiss * (ma.val - mh.val) + rest;        // positivo ayuda al local
      ph += swing / 2 + G.biasT / 2;
      pa -= swing / 2 - G.biasT / 2;
      const sdM = G.sdM, sdT = G.sdT;
      const sigma = Math.sqrt((sdM * sdM + sdT * sdT) / 4);   // error de cada equipo
      const rho = (sdT * sdT - sdM * sdM) / (sdT * sdT + sdM * sdM);
      return { home, away, poss, ph, pa, base, mh, ma, swing, b2bH, b2bA, rest, sdM, sdT, sigma, rho,
        pHome: Phi((ph - pa) / sdM), total: ph + pa, margin: ph - pa,
        parts: {
          pace: poss - G.Lp,
          offH: (th.o + ta.d) * poss / 100, offA: (ta.o + th.d) * poss / 100,
          hca: G.h * poss / 100 * 2,
        } };
    }

    const invPhi = (p) => { p = clamp(p, 0.02, 0.98); const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924], b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857], c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878], d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
      if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
      if (p > 0.97575) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
      const q = p - 0.5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); };
    const fair = (x, y) => (x > 1 && y > 1 ? (1 / x) / (1 / x + 1 / y) : null);
    // ---------- Kalshi (mercado de predicción): escaleras de probabilidad ----------
    const interp = (pts, x) => {            // pts: [[x, p]] ordenados por x; p baja al subir x
      if (!pts || pts.length < 2 || x < pts[0][0] || x > pts[pts.length - 1][0]) return null;
      for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, pa] = pts[i - 1], [b, pb] = pts[i]; return pa + (pb - pa) * ((x - a) / (b - a || 1)); }
      return null;
    };
    const median = (pts) => {               // x donde p cruza 0.5
      if (!pts || pts.length < 2) return null;
      for (let i = 1; i < pts.length; i++) { const [a, pa] = pts[i - 1], [b, pb] = pts[i]; if ((pa - 0.5) * (pb - 0.5) <= 0 && pa !== pb) return a + (b - a) * ((pa - 0.5) / (pa - pb)); }
      return null;
    };
    // P(local gana por más de s) con las dos escaleras (local gana por +x, visitante gana por +x)
    const kMarginPts = (lad, home, away) => (lad || []).map(([t, x, p]) => (t === home ? [x, p] : t === away ? [-x, 1 - p] : null)).filter(Boolean).sort((a, b) => a[0] - b[0]);
    function kalshiOf(gid, home, away) {
      const K = D.kalshi && D.kalshi[gid];
      if (!K) return null;
      const tot = (K.total || []).slice().sort((a, b) => a[0] - b[0]);
      const mar = kMarginPts(K.spread, home, away);
      const w = K.win || {}, ph = w[home], pa = w[away];
      const pHome = ph != null && pa != null && ph + pa > 0 ? ph / (ph + pa) : null;
      const q = [1, 2, 3, 4].map((i) => ({ t: median((K["q" + i + "t"] || []).slice().sort((a, b) => a[0] - b[0])), m: median(kMarginPts(K["q" + i + "s"], home, away)) }));
      return { tot, mar, pHome, T: median(tot), M: median(mar), q, props: K.props || {},
        pOverAt: (x) => interp(tot, x), pHomeBy: (x) => interp(mar, x) };
    }

    // Centro del casino (total y diferencia local−visitante) usando las cuotas de los dos lados, sin el margen
    function casinoCenter(L, sdM, sdT, KS) {
      const dk = casinoCenterDK(L, sdM, sdT);
      if (!KS) return dk;
      let TK = KS.T, MK = KS.M;
      if (MK == null && KS.pHome != null) MK = sdM * invPhi(KS.pHome);
      if (TK == null && MK == null) return dk;
      const mix = (a, b) => (a != null && b != null ? (a + b) / 2 : a != null ? a : b);   // DraftKings + Kalshi a partes iguales
      return { Tc: mix(dk && dk.Tc, TK), Mc: mix(dk && dk.Mc, MK), dk, kalshi: { T: TK, M: MK } };
    }
    function casinoCenterDK(L, sdM, sdT) {
      if (!L) return null;
      let Tc = null, Mc = null;
      if (L.total != null) { const p = fair(+L.over, +L.under); Tc = +L.total + (p != null ? sdT * invPhi(p) : 0); }
      const ms = [];
      if (L.spreadHome != null) { const p = fair(+L.spreadHomeOdds, +L.spreadAwayOdds); ms.push([-L.spreadHome + (p != null ? sdM * invPhi(p) : 0), 0.7]); }
      { const p = fair(+L.mlHome, +L.mlAway); if (p != null) ms.push([sdM * invPhi(p), 0.3]); }
      if (ms.length) Mc = ms.reduce((t, [v, w]) => t + v * w, 0) / ms.reduce((t, [, w]) => t + w, 0);
      return Tc != null || Mc != null ? { Tc, Mc } : null;
    }
    const W_CASINO = 0.85;   // peso del mercado (sin margen) frente a nuestras estadísticas: con líneas reales, más peso a las estadísticas empeoraba
    const pRange = (mu, sd, a, b) => Phi((b - mu) / sd) - Phi((a - mu) / sd);
    const ymdET = (iso) => { const t = new Date(new Date(iso).getTime() - 5 * 36e5); return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(); };

    // ---------- Predicción IA del partido: estadísticas (temporada, últimos N, contra los demás, H2H) + mercado ----------
    function gameBlend(P, g, N, GL) {
      const TG = D.tg || {};
      const games = (t) => (TG[t] || []);
      const avg2 = (xs) => (xs.length ? [avg(xs.map((x) => x[3])), avg(xs.map((x) => x[4]))] : null);
      const HCA = 1.4;
      const comb = (fa, fh) => (fa && fh ? { a: (fa[0] + fh[1]) / 2 - HCA, h: (fh[0] + fa[1]) / 2 + HCA } : null);
      const lastA = games(P.away).slice(-N), lastH = games(P.home).slice(-N);
      const othA = games(P.away).filter((x) => x[1] !== P.home).slice(-N), othH = games(P.home).filter((x) => x[1] !== P.away).slice(-N);
      const h2 = games(P.home).filter((x) => x[1] === P.away);
      const rows = [];
      rows.push({ key: "season", a: P.pa, h: P.ph, w: 0.45 });
      const fA = avg2(lastA), fH = avg2(lastH), f = comb(fA, fH);
      if (f) rows.push({ key: "lastN", a: f.a, h: f.h, w: 0.3, fA, fH });
      const o = comb(avg2(othA), avg2(othH));
      if (o) rows.push({ key: "others", a: o.a, h: o.h, w: 0.1 });
      if (h2.length) { const hv = avg2(h2); rows.push({ key: "h2h", a: hv[1], h: hv[0], w: Math.min(0.2, 0.08 * h2.length), h2 }); }
      else rows.push({ key: "h2h", a: null, h: null, w: 0, h2 });
      const ws = rows.reduce((t, r) => t + r.w, 0);
      let ea = rows.reduce((t, r) => t + (r.w ? r.a * r.w : 0), 0) / ws, eh = rows.reduce((t, r) => t + (r.w ? r.h * r.w : 0), 0) / ws;
      let sdM = P.sdM, sdT = P.sdT, mixed = false;
      const sA = ea, sH = eh;                                   // solo estadísticas
      const KS = g ? kalshiOf(g.id, P.home, P.away) : null;
      const CC = casinoCenter(GL, P.sdM, P.sdT, KS);
      if (CC && CC.Tc != null && CC.Mc != null) {
        const ca = (CC.Tc - CC.Mc) / 2, ch = (CC.Tc + CC.Mc) / 2;
        rows.push({ key: "market", a: ca, h: ch, w: null, kalshi: !!CC.kalshi });
        ea = (1 - W_CASINO) * ea + W_CASINO * ca; eh = (1 - W_CASINO) * eh + W_CASINO * ch; sdM *= 0.9; sdT *= 0.9; mixed = true;
      }
      rows.forEach((r) => { r.pct = r.w == null ? Math.round(W_CASINO * 100) : Math.round(r.w / ws * (mixed ? (1 - W_CASINO) * 100 : 100)); });
      const M = eh - ea, T = eh + ea;
      return { N, rows, ws, a: ea, h: eh, sA, sH, CC, KS, sdM, sdT, mixed, M, T };
    }

    // ---------- Predicción por cuartos (mismo centro que la Predicción IA) ----------
    function quarters(P, g, QP) {
      const TG = D.tg || {};
      const qLeague = (() => {
        const t = [0, 0, 0, 0];
        Object.values(TG).forEach((rows) => rows.forEach((r) => { if (Array.isArray(r[6])) r[6].forEach((v, i) => { t[i] += v; }); }));
        const sm = sum(t);
        return sm ? t.map((v) => v / sm) : [0.25, 0.25, 0.25, 0.25];
      })();
      const qShare = (team) => {
        const rows = (TG[team] || []).filter((r) => Array.isArray(r[6])).slice(-20);
        const t = [0, 0, 0, 0];
        rows.forEach((r) => r[6].forEach((v, i) => { t[i] += v; }));
        const sm = sum(t), w = rows.length / (rows.length + 8);
        return (D.qm ? D.qm.tot : qLeague).map((l, i) => (sm ? w * (t[i] / sm) + (1 - w) * l : l));
      };
      const QM = D.qm;
      const KQ = g ? kalshiOf(g.id, P.home, P.away) : null;
      const kqT = KQ && KQ.q.every((x) => x.t != null), kqM = KQ && KQ.q.every((x) => x.m != null);
      const QT = (() => {
        if (kqT) { const v = KQ.q.map((x) => x.t), k = QP.T / sum(v); return v.map((x) => x * k); }   // totales por cuarto de Kalshi
        const tot = QM ? QM.tot : qLeague, sa = qShare(P.away), sh = qShare(P.home);
        const v = [0, 1, 2, 3].map((i) => QP.T * tot[i] * (1 + 0.5 * ((sa[i] + sh[i]) / 2 / tot[i] - 1)));
        const k = QP.T / (sum(v) || 1);
        return v.map((x) => x * k);
      })();
      // ---------- Fórmula nueva (B-híbrida, 22 dic): ataque y defensa de cada equipo por cuarto ----------
      // Ataque = % de sus puntos en cada cuarto; defensa = % de los puntos que le anotan en cada cuarto
      // (últimos 20, acercados a la liga con n/(n+40)). Se cruzan, se escalan a los puntos de cada equipo
      // y el margen es 25% el reparto de la liga + 75% el de los perfiles. T y M no cambian.
      // Probada en 357 partidos (elegida con noviembre, probada en diciembre).
      const nw = (() => {
        const L = QM ? QM.tot : qLeague;
        const LM = kqM ? (() => { const v = KQ.q.map((x) => x.m), t = sum(v); return Math.abs(t) > 0.3 ? v.map((x) => x / t) : (QM ? QM.mar : [0.25, 0.25, 0.25, 0.25]); })() : QM ? QM.mar : [0.25, 0.25, 0.25, 0.25];
        const oppQ = (team, r) => { const o = (TG[r[1]] || []).find((x) => x[0] === r[0] && x[1] === team); return o && Array.isArray(o[6]) ? o[6] : null; };
        const shr = (rows, get) => {
          const t = [0, 0, 0, 0]; let k = 0;
          rows.forEach((r) => { const q = get(r); if (q) { q.forEach((v, i) => { t[i] += v; }); k++; } });
          const sm = sum(t), w = k / (k + 40);
          return L.map((l, i) => (sm ? w * (t[i] / sm) + (1 - w) * l : l));
        };
        const prof = (team) => { const rows = (TG[team] || []).filter((r) => Array.isArray(r[6])).slice(-20); return { a: shr(rows, (r) => r[6]), d: shr(rows, (r) => oppQ(team, r)) }; };
        const pH = prof(P.home), pA = prof(P.away);
        const H = (QP.T + QP.M) / 2, A = (QP.T - QP.M) / 2;
        const hv = [0, 1, 2, 3].map((i) => pH.a[i] * pA.d[i] / L[i]), av = [0, 1, 2, 3].map((i) => pA.a[i] * pH.d[i] / L[i]);
        const hb = hv.map((x) => H * x / sum(hv)), ab = av.map((x) => A * x / sum(av));
        const Tq = kqT ? QT : hb.map((x, i) => x + ab[i]);
        const Mq = [0, 1, 2, 3].map((i) => 0.25 * QP.M * LM[i] + 0.75 * (hb[i] - ab[i]));
        const dH = Tq.map((t, i) => (t + Mq[i]) / 2), dA = Tq.map((t, i) => (t - Mq[i]) / 2);
        // Final de cada equipo: redondeo normal; si empata, el punto va al favorito sin alejarse del total
        let fH = Math.round(H), fA = Math.round(A);
        if (fH === fA) { if (QP.M >= 0) { if (Math.abs(fH + 1 + fA - QP.T) <= Math.abs(fH + fA - 1 - QP.T)) fH++; else fA--; } else { if (Math.abs(fA + 1 + fH - QP.T) <= Math.abs(fH + fA - 1 - QP.T)) fA++; else fH--; } }
        // Cuartos: suman exacto su final; el punto que falta va al cuarto más cercano a subir,
        // sin borrar ni voltear al ganador de un cuarto cuando la ventaja es de 0.5 o más
        const qH = dH.map(Math.floor), qA = dA.map(Math.floor);
        const bad = (h2, a2) => [0, 1, 2, 3].reduce((t, i) => { const d = dH[i] - dA[i], r = h2[i] - a2[i]; return t + (Math.abs(d) >= 0.5 && (r === 0 || (r > 0) !== (d > 0)) ? 1 : 0); }, 0);
        const fill = (mine, dec, other, fin, isH) => {
          for (let n = fin - sum(mine); n > 0; n--) {
            let best = null;
            for (let i = 0; i < 4; i++) {
              const m2 = mine.slice(); m2[i]++;
              const sc = (dec[i] - mine[i]) - (isH ? bad(m2, other) : bad(other, m2));
              if (!best || sc > best[0]) best = [sc, i];
            }
            mine[best[1]]++;
          }
          for (let n = sum(mine) - fin; n > 0; n--) { let i = 0; for (let j = 1; j < 4; j++) if (mine[j] - dec[j] > mine[i] - dec[i]) i = j; mine[i]--; }
        };
        fill(qH, dH, qA, fH, true); fill(qA, dA, qH, fA, false);
        return { qA, qH, dA, dH };
      })();
      const qSplit = (sign) => {
        const mar = kqM ? (() => { const v = KQ.q.map((x) => x.m), t = sum(v); return Math.abs(t) > 0.3 ? v.map((x) => x / t) : (QM ? QM.mar : [0.25, 0.25, 0.25, 0.25]); })() : QM ? QM.mar : [0.25, 0.25, 0.25, 0.25];
        const q = QT.map((t, i) => Math.round((t + sign * QP.M * mar[i]) / 2));
        q[3] += Math.round((QP.T + sign * QP.M) / 2) - sum(q);
        return q;
      };
      return { QM, KQ, kqT, kqM, QT, qLeague, qShare, qA: qSplit(-1), qH: qSplit(1), nw };
    }

    // ---------- Lectura del movimiento de una línea [[t, línea, cuotaMás, cuotaMenos], ...] ----------
    // Medido el 21 dic: lo que más acierta es hacia dónde se movió la LÍNEA (1 pt o más: 67%);
    // la cuota sola casi no dice nada, y cuando contradice a la línea, la línea manda.
    function oddsRead(seq) {
      const a = seq[0], b = seq[seq.length - 1], dL = b[1] - a[1];
      let oddsSide = null;
      if (a[2] != null && a[3] != null && b[2] != null && b[3] != null && (Math.abs(b[2] - a[2]) >= 0.03 || Math.abs(b[3] - a[3]) >= 0.03)) {
        if (b[3] < a[3] && b[2] >= a[2]) oddsSide = "u"; else if (b[2] < a[2] && b[3] >= a[3]) oddsSide = "o";
      }
      const lineSide = dL > 0 ? "o" : dL < 0 ? "u" : null;
      const side = lineSide || oddsSide;
      const force = !side ? "none" : lineSide && Math.abs(dL) >= 1 ? "strong" : lineSide ? "mid" : "weak";
      return { side, force, lineSide, oddsSide, dL };
    }

    // ---------- Cuotas con valor (Props IA y lo que guarda GitHub para Rendimiento) ----------
    const daysBetween = (a, b) => (Date.UTC(+String(b).slice(0, 4), +String(b).slice(4, 6) - 1, +String(b).slice(6, 8)) - Date.UTC(+String(a).slice(0, 4), +String(a).slice(4, 6) - 1, +String(a).slice(6, 8))) / 864e5;
    const lastDate = (p) => (p.g.length ? p.g[p.g.length - 1][0] : 0);
    const inactive = (p) => daysBetween(lastDate(p), D.latest) > 10;
    const isOut = (p) => { const i = injOf(p.id); return !!i && injInfo(i).lvl === "out"; };
    function starterOf(p) {
      const gm = (D.today || []).find((x) => x.home === p.t || x.away === p.t), s = gm && D.starters && D.starters[gm.id];
      if (!s || !s[p.t]) return null;
      return s[p.t].includes(p.id) ? "yes" : "no";
    }
    function teamPlayers(team) {
      const mins = (p) => avg(p.g.slice(-10).map((g) => g[3]));
      return (byTeam.get(team) || []).slice().sort((a, b) => ((inactive(a) || isOut(a)) - (inactive(b) || isOut(b))) || (mins(b) - mins(a)));
    }
    const bookOf = (pid, k) => (D.odds && D.odds[String(pid)] && D.odds[String(pid)][k]) || null;
    // Rangos de cuota: "alta" = 1.71 o más (la de siempre), "baja" = 1.50 a 1.70
    const ODD_CUT = 1.705;
    const inRange = (odd, rango) => (rango === "baja" ? odd >= 1.5 && odd < ODD_CUT : odd >= ODD_CUT);
    // games: partidos; types: ["PTS","REB","AST"]; skip: ids de jugadores a saltar; rango: "alta" (defecto) o "baja"
    function valueCandidates(games, types, skip, rango) {
      const out = [];
      games.forEach((gm) => {
        [[gm.home, gm.away, true], [gm.away, gm.home, false]].forEach(([team, opp, home]) => {
          teamPlayers(team).forEach((p) => {
            if ((skip && skip.has(p.id)) || inactive(p) || isOut(p) || starterOf(p) === "no") return;
            if (avg(p.g.slice(-10).map((x) => x[3])) < 24) return;              // solo jugadores con minutos fijos
            types.forEach((k) => {
              const sd = STATS.find((s) => s.k === k), b = bookOf(p.id, k);
              if (!sd || !b || !b.main) return;
              const [line, o, u] = b.main;
              if (!o || !u || o < 1.3 || u < 1.3) return;
              if (MIN_LINE[k] && line < MIN_LINE[k]) return;                          // nada de líneas mínimas tipo "1.5 asistencias"
              const m = model(p, sd, opp, home, line), po = m.pOver;
              const fo = (1 / o) / (1 / o + 1 / u);
              [["over", po, fo, o], ["under", 1 - po, 1 - fo, u]].forEach(([side, pr, fair, odd]) => {
                const edge = pr - fair, ev = pr * odd - 1;
                // pr ya mezcla 65 % casino: +3 puntos aquí = las estadísticas se separan ~9 puntos del casino
                if (!inRange(odd, rango) || pr < 0.5 || edge < 0.03 || ev < 0.02) return;   // mismo filtro de valor en los dos rangos
                out.push({ p, sd, gm, opp, home, line, side, pr, fair, odd, edge, ev, proj: m.proj, m });
              });
            });
          });
        });
      });
      // La más probable primero; las de diferencia sospechosa (posible noticia) al final; una por jugador
      out.sort((x, y) => (x.edge >= 0.08) - (y.edge >= 0.08) || y.pr - x.pr);
      const seen = new Set();
      return out.filter((x) => (seen.has(x.p.id) ? false : seen.add(x.p.id)));
    }

    const api = { model, valueCandidates, starterOf, teamPlayers, teamDates, pValue, missing, gamePredict, kalshiOf, casinoCenter, casinoCenterDK, gameBlend, quarters, oddsRead, perMin };
    const out = { MODEL_VERSION, STATS, MIN_LINE, W_CASINO, PROP_W_MKT, PROP_NOMKT, CAL, clamp, sum, avg, val, erf, Phi, invPhi, fair, interp, median, kMarginPts, pRange, cal, calSym, injInfo, ymdET };
    Object.keys(api).forEach((k) => { out[k] = (...a) => { sync(); return api[k](...a); }; });
    return out;
  }

  // ---------- Datos: lo mismo que hace la app al abrir (nba.json + titulares.json) ----------
  function mergeLive(D, LV) {
    if (LV.injuries && LV.injUpdated && (!D.injUpdated || LV.injUpdated > D.injUpdated)) {
      D.injuries = LV.injuries; D.injUpdated = LV.injUpdated;
      D.injById = new Map(D.injuries.filter((i) => i.id).map((i) => [i.id, i]));
    }
    (D.today || []).forEach((g) => { if (LV.lines && LV.lines[g.id]) g.lines = LV.lines[g.id]; });
    D.starters = LV.starters || D.starters || {};
    if (LV.odds && D.odds) Object.keys(LV.odds).forEach((k) => { if (!D.odds[k]) D.odds[k] = LV.odds[k]; });   // líneas de partidos ya empezados
    if (LV.odds && LV.oddsUpdated && (!D.oddsUpdated || LV.oddsUpdated > D.oddsUpdated)) {
      D.odds = Object.assign({}, D.odds || {}, LV.odds);
      D.oddsUpdated = LV.oddsUpdated;
      D.oddsChanged = LV.oddsChanged || LV.oddsUpdated;
      if (LV.oddsBook) D.oddsBook = LV.oddsBook;
    }
    D.liveUpdated = LV.updated;
    if (LV.linesOpen) D.linesOpen = LV.linesOpen;
    if (LV.kalshi) { D.kalshi = LV.kalshi; D.kalshiUpdated = LV.kalshiUpdated; }
    if (LV.kalshiOpen) D.kalshiOpen = LV.kalshiOpen;
    if (LV.kalshiLive) { D.kalshiLive = LV.kalshiLive; D.kalshiLiveUpdated = LV.kalshiLiveUpdated; }   // props en vivo de Kalshi
  }
  function prepare(D) {
    D.starters = D.starters || {};
    D.injuries = D.injuries || [];
    D.injById = new Map(D.injuries.filter((i) => i.id).map((i) => [i.id, i]));
    D.latest = Math.max(0, ...D.players.map((p) => (p.g.length ? p.g[p.g.length - 1][0] : 0)));
    const byId = new Map(), byTeam = new Map();
    D.players.forEach((p) => { byId.set(p.id, p); if (!byTeam.has(p.t)) byTeam.set(p.t, []); byTeam.get(p.t).push(p); });
    return { byId, byTeam };
  }

  root.PNCore = { create, mergeLive, prepare, MODEL_VERSION, STATS, MIN_LINE };
  if (typeof module !== "undefined" && module.exports) module.exports = root.PNCore;
})(typeof window !== "undefined" ? window : globalThis);
