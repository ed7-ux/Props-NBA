/* Pick&Roll · Sección NFL (independiente de la NBA).
 * Lee data/nfl.json (scripts/nfl/update_nfl.py) y, durante los partidos, el marcador de ESPN.
 * Pestañas: En vivo | Análisis IA (Partido · Props · Props IA, antes del partido) | Odds.
 */
"use strict";
(function () {
  const LG_KEY = "pr_lg", TK_KEY = "pr_nfl_tk";
  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
  const SH = [0.19, 0.31, 0.20, 0.30];            // reparto normal de puntos por cuarto en la NFL
  const $ = (s, el = document) => el.querySelector(s);
  const e = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "");
  const pc = (p) => Math.round(p * 100);
  const erf = (x) => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
  const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
  const poisOver = (lam, x) => { if (lam <= 0) return 0; const k = Math.floor(x); let c = 0, t = Math.exp(-lam); for (let i = 0; i <= k; i++) { c += t; t *= lam / (i + 1); } return Math.max(0, 1 - c); };

  const NBA_LOGO = '<svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" rx="12" fill="#0E1116"/><circle cx="20" cy="20" r="11" fill="none" stroke="#FF6A1A" stroke-width="2.4"/><path d="M9 20h22M20 9v22M12.5 12.5c4 4 4 11 0 15M27.5 12.5c-4 4-4 11 0 15" fill="none" stroke="#FF6A1A" stroke-width="1.8"/></svg>';
  const NFL_LOGO = '<svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" rx="12" fill="#0E1116"/><g transform="rotate(-35 20 20)"><ellipse cx="20" cy="20" rx="12" ry="8" fill="#8B4513"/><path d="M15 20h10M17 18v4M20 18v4M23 18v4" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/></g></svg>';

  let D = null, loading = null;
  const st = { oSide: null, topT: null, tab: "ia", gid: null, sec: "partido", injT: null, luT: null, luG: "of", pT: null, more: false, q: "", qres: null, pid: null, stat: null, n: 5, line: null, nLegs: 2, seed: 0, legsOpen: false, odds: {}, oKind: "total", lT: null };
  const live = { sb: {}, box: {}, sumT: 0, sbT: 0 };

  // ---------------------------------------------------------------- liga
  const getLg = () => { try { return localStorage.getItem(LG_KEY) || "nba"; } catch (x) { return "nba"; } };
  function setLg(lg) {
    try { localStorage.setItem(LG_KEY, lg); } catch (x) { /* sin almacenamiento */ }
    const nfl = lg === "nfl";
    document.querySelectorAll("#lgSw [data-lg]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lg === lg)));
    ["srcs", "searchBox", "view", "footNba", "tkBtn", "updated"].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = nfl; });
    $("#nflView").hidden = !nfl; $("#updatedNfl").hidden = !nfl; if ($("#tkBtnNfl")) $("#tkBtnNfl").hidden = !nfl;
    $("#logoBox").innerHTML = nfl ? NFL_LOGO : NBA_LOGO;
    document.title = nfl ? "Pick&Roll · NFL" : "Pick&Roll · NBA y NFL";
    if (nfl) start();
  }

  // ---------------------------------------------------------------- datos
  async function load() {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch("data/nfl.json?h=" + Math.floor(Date.now() / 120000) + (i ? "&r=" + i : ""), { cache: "no-store" });
        if (r.ok) { D = await r.json(); break; }
      } catch (x) { await new Promise((ok) => setTimeout(ok, 800 * (i + 1))); }
    }
    if (!D && window.caches) { try { const c = await caches.match("data/nfl.json"); if (c) D = await c.json(); } catch (x) { /* sin copia */ } }
    if (!D) return false;
    D.byId = new Map((D.players || []).map((p) => [String(p.id), p]));
    D.inj = (D.inj || []).filter((i) => !/^active$/i.test(i.s || ""));
    D.injById = new Map(D.inj.filter((i) => i.id).map((i) => [String(i.id), i]));
    D.games = (D.games || []).sort((a, b) => Date.parse(a.utc) - Date.parse(b.utc));
    return true;
  }
  // Datos al momento desde la VPS (si no responde, sigue todo con GitHub)
  const VPS = "https://api.cubehero.us/nfl_vivo.json";
  let vivoT = 0;
  async function loadVivo() {
    if (!D) return false;
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(VPS + "?_=" + Date.now(), { cache: "no-store", signal: ctl.signal }); clearTimeout(tm);
      if (!r.ok) return false;
      const V = await r.json(); if (!V || !V.games) return false;
      vivoT = Date.now();
      for (const g of D.games) {
        const v = V.games[g.id]; if (!v) continue;
        if (v.lines && v.state === "pre") g.lines = v.lines;
        if (v.kalshi && v.state === "pre") g.kalshi = v.kalshi;
        if (v.kalshiLive) g.kalshiLive = v.kalshiLive;
        if (v.state && v.state !== "pre") { for (const k of ["state", "done", "sh", "sa", "period", "clock", "tname", "detail", "poss", "possText", "dd", "red", "last", "homeId", "awayId", "lq"]) if (v[k] != null) g[k] = v[k]; g.vT = Date.parse(v.sbT || V.updated) || Date.now(); }
        // DraftKings en vivo: solo si de verdad cambió respecto a la línea de cierre
        const LL = v.linesLive, LC = g.lines || {};
        g.dkLive = LL && (LL.total !== LC.total || LL.spreadHome !== LC.spreadHome || LL.mlHome !== LC.mlHome) ? LL : null;
      }
      const T = (x) => Date.parse(x) || 0;
      if (V.inj && T(V.injUpdated) > T(D.updated)) { D.inj = V.inj.filter((i) => !/^active$/i.test(i.s || "")); D.injById = new Map(D.inj.filter((i) => i.id).map((i) => [String(i.id), i])); D.injUpdated = V.injUpdated; }
      if (V.props && T(V.propsUpdated) > T(D.updated)) D.props = Object.assign(D.props || {}, V.props);
      if (V.hist) {
        D.hist = D.hist || {};
        for (const [k, rows] of Object.entries(V.hist)) {
          const base = D.hist[k] || []; const seen = new Set(base.map((r) => r[0]));
          const add = rows.filter((r) => r[0] !== "open" && !seen.has(r[0]));
          if (add.length) D.hist[k] = base.concat(add).sort((a, b) => (a[0] === "open" ? -1 : b[0] === "open" ? 1 : T(a[0]) - T(b[0])));
        }
      }
      if (T(V.kalshiUpdated) > T(D.kalshiUpdated)) D.kalshiUpdated = V.kalshiUpdated;
      if (V.half) D.half = Object.assign(D.half || {}, V.half);
      D.vivoUpdated = V.updated;
      return true;
    } catch (x) { return false; }
  }
  async function start() {
    if (D) { render(); return; }
    if (loading) return loading;
    $("#nflView").innerHTML = '<div class="loading">Cargando NFL…</div>';
    loading = (async () => {
      const ok = await load();
      if (!ok) { $("#nflView").innerHTML = '<div class="err"><b>Todavía no hay datos de la NFL.</b><br>Se generan solos en unos minutos; vuelve a intentar.<br><button class="addbtn" id="nfRetry" style="margin-top:12px">Reintentar</button></div>'; $("#nfRetry").onclick = () => { loading = null; start(); }; return; }
      await loadVivo();
      const g = D.games.find((x) => x.state === "in") || D.games.find((x) => x.state === "pre") || D.games[0];
      st.gid = g && g.id;
      if (D.games.some((x) => x.state === "in")) st.tab = "live";
      render();
      tick();
      setInterval(tick, 20000);
      // Al volver a la app (pantalla apagada, otra app): actualiza YA, sin esperar los 20 s, y reintenta pronto si la red aún no despierta
      const wake = () => { if (document.visibilityState !== "visible" || getLg() !== "nfl") return; vivoT = 0; live.sbT = 0; live.sumT = 0; tick(); setTimeout(() => { if (Date.now() - vivoT > 15000) { vivoT = 0; tick(); } }, 4000); };
      document.addEventListener("visibilitychange", wake); window.addEventListener("pageshow", wake); window.addEventListener("online", wake);
      setInterval(async () => { if (getLg() === "nfl" && !typing()) { const y = window.scrollY; await load(); await loadVivo(); render(); window.scrollTo(0, y); } }, 5 * 60000);
    })();
    return loading;
  }
  const typing = () => document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  const game = () => (D.games || []).find((g) => g.id === st.gid) || D.games[0];
  const tShort = (a) => (D.teams[a] && D.teams[a].short) || a;
  const crest = (a, cls = "") => `<img class="nf-crest ${cls}" src="https://a.espncdn.com/i/teamlogos/nfl/500/${String(a).toLowerCase()}.png" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
  const lastName = (n) => { const w = String(n).split(" "); let x = w.pop(); if (/^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(x) && w.length) x = w.pop(); return x; };
  const ini = (n) => String(n).split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const photo = (p, cls = "") => `<span class="nf-ph ${cls}" aria-hidden="true">${e(ini(p.n))}${p.espn !== false ? `<img src="https://a.espncdn.com/i/headshots/nfl/players/full/${p.id}.png" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;
  const when = (utc) => { const d = new Date(utc); return isNaN(d) ? "" : d.toLocaleString("es-MX", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(".", ""); };
  const lvState = (g) => sbOf(g).state;
  // Estado en vivo: ESPN directo y, si aún no llega, lo último de la VPS/GitHub (nunca "undefined")
  // Si ESPN directo se atora y la VPS tiene algo más nuevo, manda la VPS (marcador, cuarto y reloj)
  // Avance del partido (para quedarse con la fuente que va más adelante: ESPN directo o VPS)
  const prog = (x) => x.state === "post" ? 1e6 : x.state === "in" ? (x.period || 1) * 1000 + ((x.period > 4 ? 10 : 15) - clkMin(x.clock, x.period || 1)) * 10 : 0;
  const sbOf = (g) => { const L = live.sb[g.id];
    const V = { state: g.state, done: g.done, sh: g.sh || 0, sa: g.sa || 0, period: g.period || 0, clock: g.clock || "", tname: g.tname || "", detail: g.detail || "",
      poss: g.poss || null, possText: g.possText || "", dd: g.dd || "", red: !!g.red, last: g.last || "", homeId: g.homeId || (L || {}).homeId, awayId: g.awayId || (L || {}).awayId, lq: g.lq || (L || {}).lq, t: g.vT || 0 };
    const useV = !L || (g.vT && g.state && (prog(V) > prog(L) || (prog(V) === prog(L) && (V.sh + V.sa) > (L.sh + L.sa)) || (Date.now() - (L.t || 0) > 60000 && g.vT > (L.t || 0))));
    let s = useV ? Object.assign({}, L || {}, V) : L;
    return s.state === "in" && !s.period ? Object.assign({}, s, { period: 1, clock: s.clock && s.clock !== "0:00" ? s.clock : "15:00" }) : s; };

  // ---------------------------------------------------------------- en vivo (ESPN directo)
  async function tick() {
    if (getLg() !== "nfl" || !D) return;
    const soonV = D.games.some((g) => lvState(g) === "in" || (lvState(g) === "pre" && Date.parse(g.utc) - Date.now() < 150 * 6e4));
    if (Date.now() - vivoT > (D.games.some((g) => lvState(g) === "in") ? 18000 : soonV ? 30000 : 240000)) { if (await loadVivo() && !typing() && st.tab !== "live") { const y = window.scrollY; render(); window.scrollTo(0, y); } }
    const near = D.games.some((g) => { const t = Date.parse(g.utc); return lvState(g) === "in" || (t && Date.now() > t - 15 * 6e4 && Date.now() < t + 5 * 36e5 && lvState(g) !== "post"); });
    if (!near && Date.now() - live.sbT < 10 * 6e4) return;
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(`${ESPN}/scoreboard?week=${D.week}&seasontype=2&_=${Date.now()}`, { cache: "no-store", signal: ctl.signal }); clearTimeout(tm);
      const j = await r.json(); live.sbT = Date.now();
      for (const ev of j.events || []) {
        const c = (ev.competitions || [])[0] || {}; const ty = ((c.status || ev.status || {}).type) || {};
        const side = {}; (c.competitors || []).forEach((x) => { side[x.homeAway] = x; });
        const sit = c.situation || {};
        live.sb[ev.id] = { t: Date.now(), state: ty.state, done: !!ty.completed, detail: ty.shortDetail, tname: ty.name || "", period: (c.status || {}).period || 0, clock: (c.status || {}).displayClock || "",
          sh: +((side.home || {}).score || 0), sa: +((side.away || {}).score || 0), poss: sit.possession, possText: sit.possessionText || "", dd: sit.downDistanceText || sit.shortDownDistanceText || "",
          red: !!sit.isRedZone, last: (sit.lastPlay || {}).text || "", homeId: ((side.home || {}).team || {}).id, awayId: ((side.away || {}).team || {}).id,
          lq: { h: ((side.home || {}).linescores || []).map((q) => +q.value || 0), a: ((side.away || {}).linescores || []).map((q) => +q.value || 0) } };
      }
      if (!st.manual) { const lv = D.games.find((x) => lvState(x) === "in"); if (lv && lvState(game()) !== "in") st.gid = lv.id; }
      const g = game();
      if (g && (lvState(g) === "in" || (lvState(g) === "post" && !live.box[g.id])) && Date.now() - live.sumT > 25000) { live.sumT = Date.now(); await fetchBox(g.id); }
    } catch (x) { /* ESPN no respondió: se usa lo de la VPS y se reintenta en 20 s */ }
    if (!typing() && (st.tab === "live" || D.games.some((x) => lvState(x) === "in"))) { const y = window.scrollY; render(); window.scrollTo(0, y); }
  }
  // Estadísticas de cada jugador en el partido: {espnId: {PY, PC, PTD, INT, RY, CAR, REC, RECY}}
  async function fetchBox(gid) {
    try {
      const r = await fetch(`${ESPN}/summary?event=${gid}&_=${Date.now()}`, { cache: "no-store" });
      const j = await r.json(); const out = {};
      for (const side of ((j.boxscore || {}).players || [])) {
        for (const cat of side.statistics || []) {
          const L = (cat.labels || []).map((x) => String(x).toUpperCase());
          const at = (k) => L.indexOf(k);
          for (const a of cat.athletes || []) {
            const id = String((a.athlete || {}).id); const s = a.stats || []; const o = out[id] || (out[id] = {});
            const n = (k) => { const i = at(k); return i < 0 ? 0 : parseFloat(String(s[i]).replace(/[^\d.-]/g, "")) || 0; };
            if (cat.name === "passing") { const ca = String(s[at("C/ATT")] || "0/0").split("/"); o.PC = +ca[0] || 0; o.ATT = +ca[1] || 0; o.PY = n("YDS"); o.PTD = n("TD"); o.INT = n("INT"); }
            if (cat.name === "rushing") { o.CAR = n("CAR"); o.RY = n("YDS"); }
            if (cat.name === "receiving") { o.REC = n("REC"); o.RECY = n("YDS"); o.TGT = n("TGTS"); }
          }
        }
      }
      live.box[gid] = out;
    } catch (x) { /* sigue */ }
  }

  // ---------------------------------------------------------------- análisis del partido
  function gameView(g) {
    const m = g.model, L = g.lines || {};
    if (!m) return null;
    const pH = m.pWinHome, favH = pH >= 0.5;
    const out = { win: { tm: favH ? g.home : g.away, p: favH ? pH : 1 - pH } };
    if (m.pCoverHome != null && m.spreadHome != null) {
      const home = m.pCoverHome >= 0.5;
      out.sp = { tm: home ? g.home : g.away, line: home ? m.spreadHome : -m.spreadHome, p: home ? m.pCoverHome : 1 - m.pCoverHome };
    }
    if (m.pOver != null && m.total != null) { const ov = m.pOver >= 0.5; out.tot = { over: ov, line: m.total, p: ov ? m.pOver : 1 - m.pOver }; }
    // Valor con cuota de 1.7 o más (DraftKings)
    const cand = [];
    const add = (k, tm, txt, p, odds) => { if (odds && odds >= 1.7 && p - 1 / odds >= 0.03 && p - 1 / odds <= 0.15) cand.push({ k, tm, txt, p, odds, ev: p - 1 / odds, book: "DK" }); };
    add("GANADOR", g.home, `${tShort(g.home)} gana`, pH, L.mlHome); add("GANADOR", g.away, `${tShort(g.away)} gana`, 1 - pH, L.mlAway);
    if (m.pCoverHome != null && L.spreadHome != null && L.spreadHome === m.spreadHome) { add("HÁNDICAP", g.home, `${tShort(g.home)} ${sg(L.spreadHome)}`, m.pCoverHome, L.spreadHomeOdds); add("HÁNDICAP", g.away, `${tShort(g.away)} ${sg(-L.spreadHome)}`, 1 - m.pCoverHome, L.spreadAwayOdds); }
    if (m.pOver != null && L.total === m.total) { add("TOTAL", null, `Más de ${r1(L.total)}`, m.pOver, L.over); add("TOTAL", null, `Menos de ${r1(L.total)}`, 1 - m.pOver, L.under); }
    const km = kMain(g); const kv = (o) => { if (o.v != null && o.v < 2000) return; const odds = 1 / o.kp; if (odds >= 1.7 && odds <= 3 && o.p - o.kp >= 0.03 && o.p - o.kp <= 0.12) cand.push({ k: o.k, tm: o.tm, txt: o.txt, p: o.p, odds, ev: o.p - o.kp, book: "Kalshi" }); };
    if (km.winH != null) { kv({ k: "GANADOR", tm: g.home, txt: `${tShort(g.home)} gana`, p: pH, kp: km.winH }); kv({ k: "GANADOR", tm: g.away, txt: `${tShort(g.away)} gana`, p: 1 - pH, kp: 1 - km.winH }); }
    km.spAll.forEach((r) => { const ph = pMargin(m, r.x); kv({ k: "HÁNDICAP", tm: g.home, txt: `${tShort(g.home)} ${sg(-r.x)}`, p: ph, kp: r.p, v: r.v }); kv({ k: "HÁNDICAP", tm: g.away, txt: `${tShort(g.away)} ${sg(r.x)}`, p: 1 - ph, kp: 1 - r.p, v: r.v }); });
    km.totAll.forEach((r) => { const po = pTotal(m, r.L); kv({ k: "TOTAL", tm: null, txt: `Más de ${r1(r.L)}`, p: po, kp: r.p, v: r.v }); kv({ k: "TOTAL", tm: null, txt: `Menos de ${r1(r.L)}`, p: 1 - po, kp: 1 - r.p, v: r.v }); });
    out.val = cand.sort((a, b) => b.ev - a.ev)[0] || null;
    // Calificación al terminar
    const s = live.sb[g.id] || {}; const done = g.done || s.done;
    if (done) {
      const sh = s.done ? s.sh : g.sh, sa = s.done ? s.sa : g.sa, M = sh - sa, T = sh + sa;
      out.final = { sh, sa };
      out.win.res = M === 0 ? "push" : (M > 0) === favH ? "ok" : "ko";
      if (out.sp) { const c = M + m.spreadHome; out.sp.res = c === 0 ? "push" : (c > 0) === (out.sp.tm === g.home) ? "ok" : "ko"; }
      if (out.tot) out.tot.res = T === m.total ? "push" : (T > m.total) === out.tot.over ? "ok" : "ko";
    }
    return out;
  }

  // Kalshi: líneas principales (las más cercanas al 50%) y probabilidad IA para cualquier línea
  const pMargin = (m, x) => Phi((m.margin - x) / 13.5);                 // P(local gana por más de x)
  const pTotal = (m, L) => 1 - Phi((L - m.exp - (m.med || 0)) / 13.3);   // P(total > L)
  function kMain(g, K0) {
    const K = K0 || g.kalshi || {}; const out = {};
    if (K.win && K.win[g.home] != null) out.winH = K.win[g.home];
    const sp = (K.spread || []).filter((r) => r[0] === g.home || r[0] === g.away).map((r) => (r[0] === g.home ? { x: r[1], p: r[2], v: r[3] } : { x: -r[1], p: 1 - r[2], v: r[3] }));
    if (sp.length) out.sp = sp.reduce((a, b) => (Math.abs(b.p - 0.5) < Math.abs(a.p - 0.5) ? b : a));
    out.spAll = sp;
    const tt = (K.total || []).map((r) => ({ L: r[0], p: r[1], v: r[2] }));
    if (tt.length) out.tot = tt.reduce((a, b) => (Math.abs(b.p - 0.5) < Math.abs(a.p - 0.5) ? b : a));
    out.totAll = tt;
    return out;
  }
  const sg = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + r1(Math.abs(v));
  const resChip = (r) => (r ? `<span class="nf-res ${r}">${r === "ok" ? "✓ Acertó" : r === "ko" ? "✕ Falló" : "Empate"}</span>` : "");
  // 50-52%: la IA no tiene favorito. Se muestra "Parejo", sin escoger lado ni calificar
  const even = (p) => pc(p) <= 52;
  const evenIcon = '<span class="nf-crest nf-eq" aria-hidden="true">=</span>';
  const evenLine = (val) => (/gana$/.test(val) ? "" : "línea " + val.replace(/^(Más|Menos) de /, ""));
  const mkRow = (icon, k, val, sub, p, res) => { const ev = even(p);
    const sb = ev ? [evenLine(val), ...String(sub || "").split(" · ").filter((x) => x && !/^(Kalshi|DraftKings|cuota) /.test(x))].filter(Boolean).join(" · ") : sub;
    return `<div class="nf-row${ev ? " ev" : ""}">${ev && icon !== sumIcon ? evenIcon : icon}<div class="grow"><div class="k">${k}</div><div class="v">${ev ? "Parejo" : val}</div>${sb ? `<div class="nfsub">${sb}</div>` : ""}</div>${ev ? "" : res || ""}${pctBox(p)}</div>`; };
  const pctBox = (p) => `<div class="nf-pct${p < 0.55 ? " mid" : ""}"><b>${pc(p)}%</b><i><s style="width:${pc(p)}%"></s></i></div>`;
  const sumIcon = '<span class="nf-crest" style="font-size:13px">Σ</span>';

  // ---------------------------------------------------------------- props de jugador
  const IX = { att: 2, cmp: 3, py: 4, ptd: 5, int: 6, car: 7, ry: 8, rtd: 9, tgt: 10, rec: 11, recy: 12, rectd: 13 };
  const SD = {
    PY: { n: "Yardas pase", s: "yds pase", i: IX.py, use: IX.att, min: 15, d: "n" },
    PC: { n: "Pases compl.", s: "pases compl.", i: IX.cmp, use: IX.att, min: 15, d: "n" },
    PTD: { n: "TD pase", s: "TD pase", i: IX.ptd, use: IX.att, min: 15, d: "p" },
    INT: { n: "Intercep.", s: "intercep.", i: IX.int, use: IX.att, min: 15, d: "p" },
    RY: { n: "Yardas carrera", s: "yds carrera", i: IX.ry, use: IX.car, min: 5, d: "n" },
    CAR: { n: "Acarreos", s: "acarreos", i: IX.car, use: IX.car, min: 5, d: "n" },
    REC: { n: "Recepciones", s: "recepciones", i: IX.rec, use: IX.tgt, min: 2, d: "p" },
    RECY: { n: "Yardas recep.", s: "yds recep.", i: IX.recy, use: IX.tgt, min: 2, d: "n" },
  };
  const STAT_FULL = { PY: "Yardas de pase", PC: "Pases completos", PTD: "TD de pase", INT: "Intercepciones", RY: "Yardas por tierra", CAR: "Acarreos", REC: "Recepciones", RECY: "Yardas recibidas" };
  const POS_STATS = { QB: ["PY", "PC", "PTD", "RY", "INT"], RB: ["RY", "CAR", "REC", "RECY"], WR: ["REC", "RECY"], TE: ["REC", "RECY"] };
  const POS_ES = { QB: "Quarterback", RB: "Corredor", WR: "Receptor", TE: "Ala cerrada" };
  const DPOS_ES = { QB: "Quarterback", RB: "Corredor", FB: "Fullback", WR: "Receptor", TE: "Ala cerrada", LT: "Tackle izquierdo", LG: "Guardia izquierdo", C: "Centro", RG: "Guardia derecho", RT: "Tackle derecho",
    LDE: "Ala defensiva izq.", RDE: "Ala defensiva der.", DE: "Ala defensiva", LDT: "Tackle defensivo izq.", RDT: "Tackle defensivo der.", DT: "Tackle defensivo", NT: "Tackle nariz",
    WLB: "Apoyador débil", MLB: "Apoyador central", SLB: "Apoyador fuerte", LILB: "Apoyador interior izq.", RILB: "Apoyador interior der.", LOLB: "Apoyador exterior izq.", ROLB: "Apoyador exterior der.", OLB: "Apoyador exterior", ILB: "Apoyador interior", LB: "Apoyador",
    LCB: "Esquinero izq.", RCB: "Esquinero der.", CB: "Esquinero", NB: "Esquinero nickel", SS: "Safety fuerte", FS: "Safety libre", S: "Safety", PK: "Pateador", K: "Pateador", P: "Despejador" };
  const DEF_TXT = { PY: "vs pase", PC: "vs pase", PTD: "vs pase", INT: "vs pase", RY: "vs carrera", CAR: "vs carrera", REC: "vs recepción", RECY: "vs recepción" };
  function statVals(p, k) {
    // Todos los partidos que jugó (antes solo los de mucho uso: eso inflaba la proyección 6-14% y empujaba a "Más")
    const d = SD[k]; const useI = k === "RY" && p.pos === "QB" ? IX.att : d.use;
    return p.g.filter((r) => r[useI] >= 1).map((r) => r[d.i]);
  }
  function oppOf(p) { const g = D.games.find((x) => x.home === p.t || x.away === p.t); return g ? (g.home === p.t ? g.away : g.home) : null; }
  // Yardas: curva gamma (sesgada a la derecha, como las yardas reales) en vez de la campana normal
  function gammaQ(a, x) {   // Q(a, x) = 1 - P(a, x), gamma incompleta regularizada
    if (x <= 0) return 1; const gl = lgam(a);
    if (x < a + 1) { let sum = 1 / a, del = sum, ap = a; for (let n = 0; n < 200; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-10) break; } return 1 - sum * Math.exp(-x + a * Math.log(x) - gl); }
    let b = x + 1 - a, c = 1e30, d = 1 / b, hh = d;
    for (let i = 1; i < 200; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30; c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const del = d * c; hh *= del; if (Math.abs(del - 1) < 1e-10) break; }
    return Math.exp(-x + a * Math.log(x) - gl) * hh;
  }
  function lgam(z) { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let x = z, y = z, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let ser = 1.000000000190015; for (const c of g) ser += c / ++y; return -t + Math.log(2.5066282746310005 * ser / x); }
  const gammaOver = (ex, sd, line) => { if (ex <= 0) return 0; const k = (ex / sd) ** 2, th = sd * sd / ex; return gammaQ(k, line / th); };
  function propEval(p, k, line) {
    const v = statVals(p, k); if (v.length < 2) return null;
    const h = v.slice(-12); let ws = 0, s = 0; h.forEach((x, i) => { const w = Math.pow(0.9, h.length - 1 - i); ws += w; s += w * x; });
    const mu = s / ws; const opp = oppOf(p); const df = (opp && D.def[opp] && D.def[opp][k]) || 1;
    const ex = mu * (0.7 + 0.3 * df);
    let pOver;
    if (SD[k].d === "p") pOver = poisOver(ex, line);
    else { const h16 = v.slice(-16), m16 = h16.reduce((a, b) => a + b, 0) / h16.length; const sd = Math.max(Math.sqrt(h16.reduce((a, b) => a + (b - m16) ** 2, 0) / h16.length), 0.35 * ex + 1); pOver = gammaOver(ex, sd, line); }
    // DraftKings pone su línea cerca del 50%: si es su línea, la estadística pesa 55% y el mercado 45%
    const dk = dkLine(p, k); const w = dk != null && Math.abs(dk - line) < 0.01 ? 0.55 : 0.85;
    pOver = 0.5 + (pOver - 0.5) * w; pOver = Math.max(0.05, Math.min(0.95, pOver));
    const hits = (n) => { const x = v.slice(-n); return [x.filter((y) => y > line).length, x.length]; };
    return { pOver, ex, mu, n: v.length, h3: hits(3), h5: hits(5), h8: hits(8), opp, df, rk: opp && D.def[opp] ? D.def[opp][k + "_rk"] : null };
  }
  const dkLine = (p, k) => { const x = (D.props || {})[String(p.id)]; return x && x[k] ? x[k][0] : null; };
  const injOf = (p) => D.injById.get(String(p.id)) || null;
  function injChip(i) {
    if (!i) return "";
    if (i.susp || /susp/i.test(i.s)) return '<span class="nf-chip sus">Suspendido</span>';
    if (/out|reserve/i.test(i.s)) return '<span class="nf-chip out">Fuera</span>';
    return '<span class="nf-chip q">Duda</span>';
  }
  const PART = { knee: "rodilla", ankle: "tobillo", hamstring: "isquiotibial", back: "espalda", foot: "pie", hip: "cadera", calf: "pantorrilla", achilles: "Aquiles", shoulder: "hombro", wrist: "muñeca", groin: "ingle", illness: "enfermedad", concussion: "conmoción", hand: "mano", finger: "dedo", thumb: "pulgar", toe: "dedo del pie", elbow: "codo", quadriceps: "cuádriceps", neck: "cuello", personal: "motivo personal", chest: "pecho", ribs: "costillas", rib: "costilla", pectoral: "pectoral", abdomen: "abdomen", oblique: "oblicuo", head: "cabeza", eye: "ojo", heel: "talón", shin: "espinilla", forearm: "antebrazo", biceps: "bíceps", triceps: "tríceps", leg: "pierna" };
  const partEs = (x) => PART[String(x || "").toLowerCase()] || x || "";
  const ST_ES = (s) => (/reserve/i.test(s) ? "Lista de lesionados" : /out/i.test(s) ? "Fuera" : /doubt/i.test(s) ? "Dudoso" : /question/i.test(s) ? "Duda" : /susp/i.test(s) ? "Suspendido" : s);
  function bestProps(teams, limit) {
    const rows = [];
    for (const p of D.players) {
      if (!teams.includes(p.t)) continue;
      const i = injOf(p); if (i && /out|reserve|susp/i.test(i.s + (i.susp ? " susp" : ""))) continue;
      const pr = (D.props || {})[String(p.id)]; if (!pr) continue;
      let best = null;
      for (const k of Object.keys(pr)) {
        if (!SD[k]) continue; const line = pr[k][0]; const ev = propEval(p, k, line); if (!ev) continue;
        const over = ev.pOver >= 0.5, prob = over ? ev.pOver : 1 - ev.pOver;
        if (!best || prob > best.prob) best = { p, k, line, over, prob, ev };
      }
      if (best) rows.push(best);
    }
    return rows.sort((a, b) => b.prob - a.prob).slice(0, limit);
  }

  // ---------------------------------------------------------------- vistas
  function render() {
    if (!D) return;
    tkCount();
    const el = $("#nflView"); const g = game();
    const nLive = D.games.filter((x) => lvState(x) === "in").length;
    $("#updatedNfl").textContent = `Semana ${D.week} · ${D.games.length} partidos${nLive ? ` · ${nLive} en vivo` : ""}`;
    const nav = `<div class="nf-nav" role="group" aria-label="Secciones NFL">
      <button data-nt="live" aria-pressed="${st.tab === "live"}">${nLive ? '<i class="nf-dot"></i>' : ""}En vivo</button>
      <button data-nt="ia" aria-pressed="${st.tab === "ia"}">Análisis IA</button>
      <button data-nt="odds" aria-pressed="${st.tab === "odds"}">Odds</button></div>`;
    const opts = D.games.map((x) => {
      const s = live.sb[x.id] || {}; const stt = lvState(x);
      const tag = stt === "in" ? `${pause(s) === "Medio tiempo" ? "MEDIO TIEMPO" : "EN VIVO"} ${s.sa ?? x.sa}–${s.sh ?? x.sh}` : stt === "post" ? `Final ${s.done ? s.sa : x.sa}–${s.done ? s.sh : x.sh}` : when(x.utc);
      return `<option value="${x.id}"${x.id === g.id ? " selected" : ""}>${e(tShort(x.away))} @ ${e(tShort(x.home))} · ${e(tag)}</option>`;
    }).join("");
    const gsel = `<label class="sr" for="nfG">Partido</label><div class="nf-gsel"><select id="nfG">${opts}</select></div>`;
    let body = "";
    if (st.tab === "ia") body = st.pid ? playerView() : iaView(g);
    else if (st.tab === "live") body = liveView(g);
    else body = oddsView(g);
    const ago = (t) => (t ? (Date.now() - t) / 60000 : null);
    const dot = (m) => (m == null ? "na" : m > 60 ? "lo" : m > 15 ? "md" : "ok");
    const hm = (t) => (t ? new Date(t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "—");
    const tD = Math.max(Date.parse(D.updated) || 0, Date.parse(D.injUpdated) || 0) || null, tL = live.sbT || null;
    const tDK = Math.max(Date.parse(D.updated) || 0, Date.parse(D.vivoUpdated) || 0) || null;
    const anyLive = D.games.some((x) => lvState(x) === "in");
    const srcs = `<div class="srcs"><div class="srow"><div class="src"><span><i class="${dot(ago(tD))}"></i>Datos ESPN</span><b>${hm(tD)}</b></div><div class="src"><span><i class="${dot(ago(tDK))}"></i>DraftKings</span><b>${hm(tDK)}</b></div><div class="src kz"><span><i class="${dot(ago(Date.parse(D.kalshiUpdated) || null))}"></i>Kalshi</span><b>${hm(Date.parse(D.kalshiUpdated) || null)}</b></div></div>
      <div class="slg"><span><i class="ok"></i>al día</span><span><i class="md"></i>más de 15 min</span><span><i class="lo"></i>más de 1 h</span></div></div>`;
    const upd = D.updated ? new Date(D.updated).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "";
    el.innerHTML = `<div class="nf">${srcs}${nav}${st.pid && st.tab === "ia" ? "" : gsel}${body}
      <p class="nf-note">Datos ESPN y líneas DraftKings · actualizado ${e(upd)}. Son estimaciones, no garantías. Apuesta con responsabilidad.</p></div>`;
    bind(el);
  }

  function iaView(g) {
    const seg = `<div class="nf-seg" role="group" aria-label="Qué ver">${["partido", "props", "pia"].map((k) => `<button data-sec="${k}" aria-pressed="${st.sec === k}">${{ partido: "Partido", props: "Props", pia: "Props IA" }[k]}</button>`).join("")}</div>`;
    const frozen = lvState(g) !== "pre" ? `<div class="nf-frozen">🔒 Análisis de antes del partido: se congeló al iniciar${(g.done || (live.sb[g.id] || {}).done) ? " · ✓ / ✕ ya calificados" : " · se califica al terminar"}.</div>` : `<div class="nf-frozen">🔒 Antes del partido · se congela al iniciar y al final se marca ✓ / ✕</div>`;
    let sec = "";
    if (st.sec === "partido") sec = partidoView(g);
    else if (st.sec === "props") sec = propsView(g);
    else sec = piaView(g);
    return seg + sec + frozen;
  }

  function partidoView(g) {
    const v = gameView(g), m = g.model;
    if (!v) return `<div class="nf-empty">El análisis de este partido aparece cuando DraftKings publica sus líneas.</div>`;
    const t = (a) => D.teams[a] || {};
    const score = v.final ? `<b>${v.final.sa} – ${v.final.sh}</b><span>final · esperábamos ${Math.round(m.pts[1])}–${Math.round(m.pts[0])}</span>` : `<b>${Math.round(m.pts[1])} – ${Math.round(m.pts[0])}</b><span>marcador esperado</span>`;
    const head = `<div class="nf-match"><div class="nf-team">${crest(g.away, "l")}<b>${e(tShort(g.away))}</b><span>${e(t(g.away).rec || "")} · visita</span></div>
      <div class="nf-score">${score}</div><div class="nf-team">${crest(g.home, "l")}<b>${e(tShort(g.home))}</b><span>${e(t(g.home).rec || "")} · local</span></div></div>`;
    const row = (icon, k, val, p, res, sub) => mkRow(icon, k, val, sub, p, resChip(res));
    const L = g.lines || {}, km = kMain(g), hasK = !!(km.winH != null || km.sp || km.tot);
    const book = hasK && st.book === "k" ? "k" : "dk";
    const bookSeg = hasK ? `<div class="nf-seg two" role="group" aria-label="Casa"><button data-book="dk" aria-pressed="${book === "dk"}">DraftKings</button><button data-book="k" aria-pressed="${book === "k"}">Kalshi</button></div>` : "";
    let rows = "";
    if (book === "dk") {
      const imp = (a, b) => (a && b ? (1 / a) / (1 / a + 1 / b) : null);
      const wImp = imp(v.win.tm === g.home ? L.mlHome : L.mlAway, v.win.tm === g.home ? L.mlAway : L.mlHome);
      rows = row(crest(v.win.tm), "Ganador", `${e(tShort(v.win.tm))} gana`, v.win.p, v.win.res, wImp ? `DraftKings ${pc(wImp)}%` : "");
      if (v.sp) rows += row(crest(v.sp.tm), "Hándicap · DraftKings", `${e(tShort(v.sp.tm))} ${sg(v.sp.line)}`, v.sp.p, v.sp.res);
      if (v.tot) rows += row(sumIcon, `Total · esperamos ${Math.round(m.exp)}`, `${v.tot.over ? "Más" : "Menos"} de ${r1(v.tot.line)}`, v.tot.p, v.tot.res);
    } else {
      const fin = v.final; const M = fin ? fin.sh - fin.sa : null, T = fin ? fin.sh + fin.sa : null;
      if (km.winH != null) { const h = m.pWinHome >= 0.5; const kp = h ? km.winH : 1 - km.winH; rows += row(crest(h ? g.home : g.away), "Ganador · Kalshi", `${e(tShort(h ? g.home : g.away))} gana`, h ? m.pWinHome : 1 - m.pWinHome, fin ? (M === 0 ? "push" : (M > 0) === h ? "ok" : "ko") : null, `Kalshi ${pc(kp)}%`); }
      if (km.sp) { const ph = pMargin(m, km.sp.x), h = ph >= 0.5; rows += row(crest(h ? g.home : g.away), "Hándicap · Kalshi", `${e(tShort(h ? g.home : g.away))} ${sg(h ? -km.sp.x : km.sp.x)}`, h ? ph : 1 - ph, fin ? (M === km.sp.x ? "push" : (M > km.sp.x) === h ? "ok" : "ko") : null, `Kalshi ${pc(h ? km.sp.p : 1 - km.sp.p)}%`); }
      if (km.tot) { const po = pTotal(m, km.tot.L), ov = po >= 0.5; rows += row(sumIcon, `Total · Kalshi · esperamos ${Math.round(m.exp)}`, `${ov ? "Más" : "Menos"} de ${r1(km.tot.L)}`, ov ? po : 1 - po, fin ? (T === km.tot.L ? "push" : (T > km.tot.L) === ov ? "ok" : "ko") : null, `Kalshi ${pc(ov ? km.tot.p : 1 - km.tot.p)}%`); }
    }
    const q = qTiles(g, m);
    const val = v.val && !v.final ? `<section class="nf-val">${v.val.tm ? crest(v.val.tm) : sumIcon}<div style="flex-grow:1"><div class="t">★ VALOR · CUOTA 1.7+</div><b class="v">${e(v.val.txt)}</b></div><div class="o"><b>${v.val.odds.toFixed(2)}</b><div>IA ${pc(v.val.p)}% · ${v.val.book} ${pc(1 / v.val.odds)}%</div></div></section>` : "";
    const W = g.weather; const clima = g.indoor ? "Estadio techado" : W ? [W.t != null ? Math.round((W.t - 32) * 5 / 9) + " °C" : "", /[a-z]/i.test(W.txt || "") ? e(climaEs(W.txt)) : ""].filter(Boolean).join(" · ") : "";
    // Lesiones y suspensiones
    const injT = st.injT && [g.home, g.away].includes(st.injT) ? st.injT : g.away;
    const toggle = (key, cur) => `<div class="nf-seg two" role="group">${[g.away, g.home].map((a) => `<button data-${key}="${a}" aria-pressed="${a === cur}">${crest(a, "s")}${e(tShort(a))}</button>`).join("")}</div>`;
    const ORD = { QB: 0, RB: 1, WR: 2, TE: 3 };
    const list = D.inj.filter((i) => i.t === injT).sort((a, b) => (/out|reserve/i.test(b.s) - /out|reserve/i.test(a.s)) || ((ORD[a.pos] ?? 9) - (ORD[b.pos] ?? 9)));
    const shown = st.more === "inj" ? list : list.slice(0, 6);
    const injRows = shown.map((i) => { const p = D.byId.get(String(i.id)); return `<div class="nf-inj">${photo(p || { id: i.id, n: i.n, espn: !!i.id })}<div class="grow"><b>${e(i.n)}</b> <small>${e(i.pos)}${i.part ? " · " + e(partEs(i.part)) : ""} · ${e(ST_ES(i.s))}</small></div>${injChip(i)}</div>`; }).join("") || `<div class="nf-note">Sin lesiones reportadas.</div>`;
    const injMore = list.length > 6 && st.more !== "inj" ? `<button class="nf-more" data-more="inj">Ver las ${list.length} ⌄</button>` : "";
    // Alineación titular probable
    const luT = st.luT && [g.home, g.away].includes(st.luT) ? st.luT : g.away;
    const s = (D.starters || {})[luT] || {};
    const dep = (D.depth || {})[luT];
    let lu;
    if (dep && (dep.of || []).length) {
      const luG = ["of", "df", "st"].includes(st.luG) ? st.luG : "of";
      const OUTR = /out|reserve|suspen|doubtful/i;
      const rowsL = (dep[luG] || []).map(([pos, id, n, bid, bn]) => {
        const iS = D.injById.get(String(id)); let sub = "";
        if (iS && OUTR.test(iS.s) && bid) { sub = ` · entra por ${e(n || "titular")}`; id = bid; n = bn; }
        const p = D.byId.get(String(id)) || { id, n: n || "—", espn: !!id }; const i = D.injById.get(String(id));
        return `<div class="nf-inj">${photo(p)}<div class="grow"><b>${e(n || p.n)}</b><small>${e(DPOS_ES[pos] || pos)}${sub}</small></div>${i ? injChip(i) : '<span class="nf-chip ok">✓</span>'}</div>`;
      }).join("");
      lu = `<div class="nf-seg" role="group" aria-label="Unidad" style="margin-top:8px">${[["of", "Ataque"], ["df", "Defensa"], ["st", "Pateadores"]].map(([k, t]) => `<button data-lug="${k}" aria-pressed="${k === luG}">${t}</button>`).join("")}</div>${rowsL || '<div class="nf-note">Sin datos.</div>'}`;
    } else {
      lu = ["QB", "RB", "WR", "TE"].map((pos) => { const p = D.byId.get(String(s[pos])); return `<div class="nf-inj">${p ? photo(p) : '<span class="nf-ph">—</span>'}<div class="grow"><b>${p ? e(p.n) : "—"}</b><small>${POS_ES[pos]}</small></div>${p ? (injOf(p) ? injChip(injOf(p)) : '<span class="nf-chip ok">✓</span>') : ""}</div>`; }).join("");
    }
    return `<section class="nf-card">${head}${bookSeg}${rows}${q}<div class="nf-note">${e(tShort(g.away))} – ${e(tShort(g.home))}${clima ? " · " + clima : ""}</div></section>
      ${val}
      ${halfCard(g, sbOf(g))}
      ${topHTML(g)}
      <section class="nf-card"><div class="nf-h"><b>Lesiones y suspensiones</b><small>reporte oficial</small></div>${toggle("inj", injT)}<div>${injRows}</div>${injMore}</section>
      <section class="nf-card"><div class="nf-h"><b>Alineación titular</b><small>${(() => { const m = (Date.parse(g.utc) - Date.now()) / 60000; return lvState(g) !== "pre" ? "del partido" : m <= 90 ? "con inactivos oficiales" : "probable · inactivos 90 min antes"; })()}</small></div>${toggle("lu", luT)}<div>${lu}</div></section>`;
  }

  // Los 3 jugadores con más producción esperada de cada equipo (puntos de fantasía aproximados)
  const MAIN = { QB: "PY", RB: "RY", WR: "RECY", TE: "RECY" };
  function topPlayers(team, n = 3) {
    const exp = (p, k) => { const v = statVals(p, k).slice(-8); if (!v.length) return 0; let ws = 0, s = 0; v.forEach((x, i) => { const w = Math.pow(0.8, v.length - 1 - i); ws += w; s += w * x; }); return s / ws; };
    return D.players.filter((p) => p.t === team && MAIN[p.pos]).map((p) => {
      const i = injOf(p); if (i && /out|reserve|susp/i.test(i.s + (i.susp ? " susp" : ""))) return null;
      const sQB = ((D.starters || {})[team] || {}).QB; if (p.pos === "QB" && sQB && String(sQB) !== String(p.id)) return null;   // solo el QB titular
      const last = p.g.length ? p.g[p.g.length - 1][0] : 0; const recent = Math.max(...D.players.filter((q) => q.t === team).map((q) => (q.g.length ? q.g[q.g.length - 1][0] : 0)));
      if (last < recent - 2) return null;                       // sin jugar las últimas semanas
      const fp = exp(p, "PY") * 0.04 + exp(p, "PTD") * 4 + exp(p, "RY") * 0.1 + exp(p, "RECY") * 0.1 + exp(p, "REC") * 0.5;
      return { p, fp };
    }).filter(Boolean).sort((a, b) => b.fp - a.fp).slice(0, n).map(({ p }) => {
      const k = MAIN[p.pos] === "RECY" && dkLine(p, "RECY") == null && dkLine(p, "REC") != null ? "REC" : MAIN[p.pos];
      const dk = dkLine(p, k); const v = statVals(p, k);
      const line = dk != null ? dk : v.length ? Math.floor([...v.slice(-8)].sort((a, b) => a - b)[Math.floor(Math.min(8, v.length) / 2)]) + 0.5 : 0.5;
      const ev = propEval(p, k, line);
      return { p, k, line, dk: dk != null, ev, inj: injOf(p) };
    });
  }
  function topHTML(g) {
    const tT = st.topT && [g.home, g.away].includes(st.topT) ? st.topT : g.away;
    const rows = topPlayers(tT).map((r) => {
      if (!r.ev) return "";
      const over = r.ev.pOver >= 0.5, prob = over ? r.ev.pOver : 1 - r.ev.pOver;
      return `<button class="nf-pr" data-pid="${r.p.id}" data-k="${r.k}">${photo(r.p)}<span class="grow"><b class="n">${e(r.p.n)} <small>${e(r.p.pos)}</small></b><small>Esperamos <b style="color:var(--txt)">${r1(r.ev.ex)}</b> ${e(SD[r.k].s)} · ${over ? "Más" : "Menos"} de ${r1(r.line)}${r.dk ? " DK" : ""} · últ. 5: ${r.ev.h5[0]}/${r.ev.h5[1]}</small></span>${r.inj ? injChip(r.inj) : ""}${pctBox(prob)}</button>`;
    }).join("");
    return `<section class="nf-card"><div class="nf-h"><b>Mejores jugadores probables</b></div>
      <div class="nf-seg two" role="group">${[g.away, g.home].map((a) => `<button data-top="${a}" aria-pressed="${a === tT}">${crest(a, "s")}${e(tShort(a))}</button>`).join("")}</div>${rows || '<div class="nf-note">Sin datos suficientes.</div>'}</section>`;
  }
  const climaEs = (t) => { const m = ({ Rain: "Lluvia", Snow: "Nieve", Sunny: "Soleado", Clear: "Despejado", Cloudy: "Nublado", "Mostly Cloudy": "Mayormente nublado", "Partly Cloudy": "Parcialmente nublado", "Partly Sunny": "Parcialmente soleado", "Mostly Sunny": "Mayormente soleado", Showers: "Chubascos", Windy: "Viento", Fog: "Niebla", Thunderstorms: "Tormentas", "Light Rain": "Llovizna", Flurries: "Nevada ligera" }); const k = Object.keys(m).find((x) => x.toLowerCase() === String(t || "").toLowerCase()); return k ? m[k] : t || ""; };

  function propsView(g) {
    const srch = `<div class="nf-srch"><label><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A93A1" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="nfQ" placeholder="Buscar jugador…" aria-label="Buscar jugador" value="${e(st.q)}"></label><button id="nfQb">Buscar</button></div>`;
    let res = "";
    if (st.qres) {
      res = `<section class="nf-card"><div class="nf-h"><b>Resultados</b><button class="nf-back" id="nfQx">✕</button></div>${st.qres.length ? st.qres.map((p) => `<button class="nf-pr" data-pid="${p.id}">${photo(p)}<span class="grow"><b class="n">${e(p.n)}</b><small>${e(POS_ES[p.pos] || p.pos)} · ${e(tShort(p.t))}</small></span>${crest(p.t, "s")}</button>`).join("") : '<div class="nf-note">No encontré a ese jugador entre los equipos que juegan esta semana.</div>'}</section>`;
    }
    const pT = st.pT && [g.home, g.away].includes(st.pT) ? st.pT : g.away;
    const top = bestProps([pT], st.more === "props" ? 12 : 3);
    const rows = top.map((r) => `<button class="nf-pr" data-pid="${r.p.id}" data-k="${r.k}">${photo(r.p)}<span class="grow"><b class="n">${e(lastName(r.p.n))} · ${r.over ? "Más" : "Menos"} de ${r1(r.line)} ${e(SD[r.k].s)}</b><small>esperamos ${r1(r.ev.ex)} · últ. 5: ${r.ev.h5[0]}/${r.ev.h5[1]}</small></span>${pctBox(r.prob)}</button>`).join("");
    const sel = `<select class="nf-sel" id="nfPT" aria-label="Equipo">${[g.away, g.home].map((a) => `<option value="${a}"${a === pT ? " selected" : ""}>${e(tShort(a))}</option>`).join("")}</select>`;
    const more = !st.more || st.more !== "props" ? `<button class="nf-more" data-more="props">Ver más jugadores ⌄</button>` : "";
    return `${srch}<p class="nf-note" style="text-align:left;margin:-4px 2px 0">Busca a cualquier jugador para ver sus stats, líneas y % · al tocar uno se abre su análisis completo</p>${res}
      <section class="nf-card"><div class="nf-h">${crest(pT, "s")}<b>Mejores · líneas DraftKings</b>${sel}</div>${rows || '<div class="nf-note">DraftKings todavía no publica las props de este partido.</div>'}${rows ? more : ""}</section>`;
  }

  function playerView() {
    const p = D.byId.get(String(st.pid)); if (!p) { st.pid = null; return ""; }
    const ks = (POS_STATS[p.pos] || ["REC", "RECY"]).filter((k) => statVals(p, k).length >= 2 || dkLine(p, k) != null);
    if (!st.stat || !ks.includes(st.stat)) st.stat = ks.find((k) => dkLine(p, k) != null) || ks[0];
    const k = st.stat; const vals = statVals(p, k);
    const avgN = (kk) => { const v = statVals(p, kk).slice(-st.n); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    const dk = dkLine(p, k);
    if (st.line == null) st.line = dk != null ? dk : Math.floor([...vals.slice(-8)].sort((a, b) => a - b)[Math.floor(Math.min(8, vals.length) / 2)] || 0) + 0.5;
    const ev = propEval(p, k, st.line); const i = injOf(p);
    const opp = oppOf(p); const g = D.games.find((x) => x.home === p.t || x.away === p.t);
    const grid = ks.map((kk) => `<button data-stat="${kk}" aria-pressed="${kk === k}"><span>${SD[kk].n}</span><b>${r1(avgN(kk))}</b></button>`).join("");
    const nSel = `<select class="nf-sel" id="nfN" aria-label="Partidos">${[3, 5, 8].map((n) => `<option value="${n}"${n === st.n ? " selected" : ""}>Últimos ${n}</option>`).join("")}</select>`;
    let card = "";
    if (ev) {
      const over = ev.pOver >= 0.5, prob = over ? ev.pOver : 1 - ev.pOver;
      const hc = (h) => (h[1] ? `${h[0]}/${h[1]}` : "—");
      const col = (h) => (h[1] && h[0] / h[1] >= 0.6 ? "var(--good)" : h[1] && h[0] / h[1] <= 0.4 ? "var(--bad)" : "var(--warn)");
      const W = g && g.weather;
      const clima = g ? (g.indoor ? "Techado" : W ? [W.t != null ? Math.round((W.t - 32) * 5 / 9) + " °C" : "", /[a-z]/i.test(W.txt || "") ? climaEs(W.txt) : ""].filter(Boolean).join(" · ") || "—" : "—") : "—";
      card = `<section class="nf-card" style="gap:12px">
        <div style="display:flex;gap:12px;align-items:flex-start"><div style="flex-grow:1"><div class="nf-note" style="text-align:left">${e(p.n)} · ${SD[k].n}</div><div style="font:700 22px var(--display)">${over ? "Más" : "Menos"} de ${r1(st.line)}</div><div class="nf-note" style="text-align:left">Esperamos <b style="color:var(--txt)">${r1(ev.ex)}</b> · cuota aprox. 1.87</div></div>
        <div style="text-align:right"><div style="font:700 40px var(--display);color:${prob >= 0.55 ? "var(--good)" : "var(--warn)"};line-height:1">${pc(prob)}%</div><div class="nf-note">probabilidad</div></div></div>
        <div style="height:8px;border-radius:4px;background:var(--chip);overflow:hidden"><div style="width:${pc(prob)}%;height:8px;background:var(--good2)"></div></div>
        <div class="nf-res3"><div><span>Últ. 3</span><b style="color:${col(ev.h3)}">${hc(ev.h3)}</b></div><div><span>Últ. 5</span><b style="color:${col(ev.h5)}">${hc(ev.h5)}</b></div><div><span>Últ. 8</span><b style="color:${col(ev.h8)}">${hc(ev.h8)}</b></div></div>
        <div class="nf-fac"><span aria-hidden="true">🛡️</span><span class="g">Defensa ${opp ? e(tShort(opp)) : "rival"} ${DEF_TXT[k]}</span><b style="color:${ev.rk ? (ev.rk <= 10 ? "var(--bad)" : ev.rk >= 23 ? "var(--good)" : "var(--warn)") : "var(--muted)"}">${ev.rk ? `#${ev.rk} de 32` : "—"}</b></div>
        <div class="nf-fac"><span aria-hidden="true">🌬️</span><span class="g">Clima</span><b>${e(clima)}</b></div>
        <div class="nf-fac"><span aria-hidden="true">🩹</span><span class="g">Lesión</span><b style="color:${i ? "var(--bad)" : "var(--good)"}">${i ? e(ST_ES(i.s)) + (i.part ? " · " + e(partEs(i.part)) : "") : "Sin reporte"}</b></div>
        <div class="nf-btns"><button id="nfWhy">¿Por qué?</button><button class="dark" id="nfAdd">+ A mi Props IA</button></div>
        <div id="nfWhyT" hidden class="nf-note" style="text-align:left">Promedio de sus últimos 8 partidos (con más peso a los recientes): ${r1(ev.mu)}. Ajuste por la defensa rival (${ev.df >= 1 ? "permite" : "permite menos"} ${Math.round(Math.abs(ev.df - 1) * 100)}% ${ev.df >= 1 ? "más" : ""} que el promedio). Ranking: #1 = la defensa que menos permite.</div>
      </section>`;
    } else card = `<div class="nf-empty">Sin suficientes partidos para calcular este tipo de apuesta.</div>`;
    return `<button class="nf-back" id="nfBack">← Volver</button>
      <section class="nf-card"><div style="display:flex;align-items:center;gap:12px">${photo(p, "l")}<div style="flex-grow:1"><b style="font-size:17px">${e(p.n)}</b><div class="nf-note" style="text-align:left">${e(POS_ES[p.pos] || p.pos)} · ${e(tShort(p.t))}${opp ? ` vs ${e(tShort(opp))}` : ""}</div></div>${crest(p.t)}${i ? injChip(i) : ""}</div></section>
      <section class="nf-card" style="gap:12px"><div class="nf-h"><b>Tipo de apuesta</b>${nSel}</div><div class="nf-statgrid">${grid}</div>
      <div class="nf-line"><button aria-label="Bajar la línea" data-ln="-1">−</button><div><input id="nfLine" inputmode="decimal" value="${r1(st.line)}" aria-label="Línea"><span>${dk != null && Math.abs(dk - st.line) < 0.01 ? "línea DraftKings" : dk != null ? `DraftKings: ${r1(dk)} · tu línea` : "no está en DraftKings · tu línea"}</span></div><button aria-label="Subir la línea" data-ln="1">+</button></div></section>
      ${card}`;
  }

  // ---------------------------------------------------------------- Props IA
  const loadTk = () => { try { return JSON.parse(localStorage.getItem(TK_KEY) || "[]"); } catch (x) { return []; } };
  const saveTk = (a) => { try { localStorage.setItem(TK_KEY, JSON.stringify(a.slice(-60))); } catch (x) { /* lleno */ } };
  function piaLegs(g) {
    const cand = bestProps([g.home, g.away], 12).filter((r) => r.prob >= 0.56);
    if (!cand.length) return [];
    const start = st.seed % Math.max(1, cand.length - st.nLegs + 1);
    const used = new Set(); const legs = [];
    for (const r of cand.slice(start).concat(cand.slice(0, start))) { if (used.has(r.p.id)) continue; used.add(r.p.id); legs.push(r); if (legs.length >= st.nLegs) break; }
    return legs;
  }
  function piaView(g) {
    if (lvState(g) !== "pre") return `<div class="nf-empty">Este partido ya empezó: Props IA solo arma boletos antes del partido.</div>${ticketsView()}`;
    const legs = piaLegs(g);
    if (!legs.length) return `<div class="nf-empty">DraftKings todavía no publica las props de este partido.</div>${ticketsView()}`;
    const odd = (r) => parseFloat(st.odds[r.p.id + r.k]) || 1.87;
    const tot = legs.reduce((a, r) => a * odd(r), 1), prob = legs.reduce((a, r) => a * r.prob, 1);
    const legRows = legs.map((r) => `<div class="nf-leg">${crest(r.p.t, "s")}<div class="grow"><b>${e(r.p.n)} · ${r.over ? "Más" : "Menos"} de ${r1(r.line)} ${e(SD[r.k].s)}</b><small>esperamos ${r1(r.ev.ex)} · ${pc(r.prob)}%</small></div><input aria-label="Cuota de tu casa" inputmode="decimal" data-odd="${r.p.id + r.k}" value="${odd(r).toFixed(2)}"></div>`).join("");
    const nSel = `<select class="nf-sel" id="nfNL" aria-label="Selecciones">${[2, 3, 4].map((n) => `<option value="${n}"${n === st.nLegs ? " selected" : ""}>${n} selecciones</option>`).join("")}</select>`;
    return `<div class="nf-h"><b style="font-size:15px">Parlay IA de este partido</b>${nSel}</div>
      <section class="nf-parlay"><div class="top2"><div style="flex-grow:1"><small>Parlay IA · ${legs.length} selecciones</small><div style="display:flex;gap:4px;margin-top:5px">${legs.map((r) => crest(r.p.t, "s")).join("")}</div></div><div style="text-align:right"><small>cuota · prob.</small><br><b class="nfbig">${tot.toFixed(2)} <span>· ${pc(prob)}%</span></b></div></div>
      ${st.legsOpen ? legRows + '<small>DraftKings no publica el momio de estas props: pon la cuota de tu casa para que el total sea exacto.</small>' : ""}
      <button class="open" id="nfLegs">${st.legsOpen ? "Ocultar selecciones ⌃" : "Ver selecciones ⌄"}</button></section>
      <div class="nf-btns"><button id="nfGen">↻ Generar otro</button><button class="pri" id="nfSave">Guardar boleto</button></div>${ticketsView()}`;
  }
  function legResult(l) {
    const s = live.sb[l.gid] || {}; const g = D.games.find((x) => x.id === l.gid);
    const done = s.done || (g && g.done); const b = live.box[l.gid] && live.box[l.gid][String(l.pid)];
    if (!b) return done ? "?" : null;
    const v = b[l.k] || 0;
    if (l.over && v > l.line) return "ok";
    if (!l.over && v > l.line) return "ko";
    return done ? (l.over ? "ko" : "ok") : null;
  }
  const dayKey = (d) => { const x = new Date(d); return x.getFullYear() * 10000 + (x.getMonth() + 1) * 100 + x.getDate(); };
  const tkDay = (t) => dayKey(t.saved);   // día en que guardaste el boleto
  function tkResult(t) {
    const rs = t.legs.map((l) => { const r = legResult(l); const s = live.sb[l.gid] || {}; return r === "ok" ? "win" : r === "ko" ? "loss" : s.state === "in" ? "live" : "pend"; });
    const s = rs.includes("loss") ? "loss" : rs.every((x) => x === "win") ? "win" : rs.includes("live") ? "live" : "pend";
    return { s, rs };
  }
  function ticketsView() {
    const all = loadTk().map((t, i) => (t.id ? t : Object.assign(t, { id: "t" + t.saved + "_" + i })));
    if (!all.length) return "";
    all.forEach((t) => t.legs.forEach((l) => { const s = live.sb[l.gid] || {}; if ((s.state === "in" || s.done) && !live.box[l.gid] && Date.now() - (live["bx" + l.gid] || 0) > 60000) { live["bx" + l.gid] = Date.now(); fetchBox(l.gid).then(() => { if (!typing()) render(); }); } }));
    const LBL = { win: "Ganado", loss: "Perdido", pend: "Pendiente", live: "En juego" }, LEG = { win: "✓", loss: "✕", pend: "•", live: "▸" };
    const today = dayKey(Date.now()); const mode = st.bMode || "hoy"; const sel = mode === "hoy" ? today : (st.bDay || today);
    const byDay = new Map(); all.forEach((t) => { const k = tkDay(t); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(t); });
    const dayStatus = (k) => { const rs = (byDay.get(k) || []).map((t) => tkResult(t).s); if (!rs.length) return ""; if (rs.some((x) => x === "live" || x === "pend")) return "live"; return rs.some((x) => x === "win") ? "win" : "loss"; };
    const fmtDay = (k) => { const d = new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100); const x = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" }).replace(".", "").replace(",", "").replace(/ de /g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };
    const todayTxt = new Date().toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(",", "").replace(/ de /g, " ");
    let cal = "";
    if (mode === "cal") {
      const ym = st.calM || Math.floor(sel / 100), y = Math.floor(ym / 100), mo = ym % 100;
      const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate(), lead = (first.getDay() + 6) % 7;
      let mName = first.toLocaleDateString("es-MX", { month: "long", year: "numeric" }).replace(" de ", " "); mName = mName.charAt(0).toUpperCase() + mName.slice(1);
      const cells = []; for (let i = 0; i < lead; i++) cells.push("<span></span>");
      for (let d = 1; d <= days; d++) { const k = ym * 100 + d, stt = dayStatus(k); const cls = [k === sel ? "on" : "", k === today ? "today" : "", k > today ? "fut" : ""].join(" "); cells.push(stt ? `<button class="${cls}" data-nbday="${k}" aria-pressed="${k === sel}">${d}<i class="${stt}"></i></button>` : `<span class="${cls}">${d}<i></i></span>`); }
      cal = `<div class="cal"><div class="calh"><button id="nfCalP" aria-label="Mes anterior">‹</button><b>${e(mName)}</b><button id="nfCalN" aria-label="Mes siguiente">›</button></div><div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div><div class="call"><span><i class="win"></i>Ganado</span><span><i class="loss"></i>Perdido</span><span><i class="live"></i>En juego</span></div></div>`;
    }
    const list = (byDay.get(sel) || []).slice().sort((a, b) => b.saved - a.saved).map((t) => ({ t, r: tkResult(t) }));
    const won = list.filter((x) => x.r.s === "win").length, lv = list.filter((x) => x.r.s === "live" || x.r.s === "pend").length;
    return `<section class="card" id="nfBoletos"><h2>Mis boletos NFL</h2>
      <div class="bmode" role="group" aria-label="Ver boletos"><button data-nbm="hoy" aria-pressed="${mode === "hoy"}">Hoy · ${e(todayTxt)}</button><button data-nbm="cal" aria-pressed="${mode === "cal"}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Calendario</button></div>
      ${cal}<div class="bday"><b>${mode === "hoy" ? "Hoy" : e(fmtDay(sel))}</b><span>${list.length ? `${list.length} boleto${list.length === 1 ? "" : "s"} · ${won} ganado${won === 1 ? "" : "s"}${lv ? ` · ${lv} pendiente${lv === 1 ? "" : "s"}` : ""}` : "sin boletos"}</span></div>
      ${list.length ? list.map(({ t, r }) => `<div class="bol ${r.s}"><div class="bt"><span class="bst">${LBL[r.s]}</span><span class="bd">${t.legs.length} selecci${t.legs.length === 1 ? "ón" : "ones"}</span><b>${(+t.odds || 0).toFixed(2)}</b></div>
        <ul>${t.legs.map((l, i) => `<li class="${r.rs[i]}"><i>${LEG[r.rs[i]]}</i><span><b>${e(l.n)}</b> ${l.over ? "más" : "menos"} de ${r1(l.line)} ${e((SD[l.k] || {}).s || l.k)}</span><em>${(() => { const b = live.box[l.gid] && live.box[l.gid][String(l.pid)]; return b && b[l.k] != null ? (r.rs[i] === "live" || r.rs[i] === "pend" ? "lleva " : "hizo ") + r1(b[l.k]) : ""; })()}</em></li>`).join("")}</ul>
        <div class="bact"><button class="bdel" data-ndel="${t.id}">Borrar</button></div></div>`).join("") : `<div class="empty">${mode === "hoy" ? "Todavía no guardas boletos hoy." : "No guardaste boletos ese día."}</div>`}
    </section>`;
  }

  // ---------------------------------------------------------------- En vivo
  // Reloj de ESPN a minutos: "8:42" -> 8.7 · "45.0" o "0:45" (menos de 1 min) -> 0.75 · vacío -> cuarto completo
  function clkMin(c, p) {
    const full = p > 4 ? 10 : 15, t = String(c == null ? "" : c).trim();
    if (!t) return full;
    let v;
    if (t.includes(":")) { const [a, b] = t.split(":"); v = (parseFloat(a) || 0) + (parseFloat(b) || 0) / 60; }
    else v = (parseFloat(t) || 0) / 60;               // solo segundos
    return isFinite(v) ? Math.max(0, Math.min(full, v)) : full;
  }
  const clkTxt = (c) => { const t = String(c == null ? "" : c).trim(); if (!t || t.includes(":")) return t || "0:00"; const sec = Math.round(parseFloat(t) || 0); return `0:${String(sec).padStart(2, "0")}`; };
  // Medio tiempo y fin de cuarto
  function pause(s) {
    const n = String(s.tname || "").toUpperCase(), q = s.period || 0, zero = clkMin(s.clock, q) <= 0;
    if (/HALFTIME/.test(n) || (q === 2 && zero && s.state === "in")) return "Medio tiempo";
    if (/END_PERIOD|END_OF_PERIOD/.test(n) || (zero && s.state === "in" && q !== 4)) return q > 4 ? "Fin del tiempo extra" : `Fin del ${q}º cuarto`;
    return null;
  }
  // Curva real (nflverse 2019-2026, cada medio minuto, con el salto de la ofensiva de 2 minutos): fracción del total esperado que falta y su desviación
  const LIVE_MIN = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 6.0, 8.0, 10.0, 12.0, 14.0, 16.0, 18.0, 20.0, 22.0, 24.0, 26.0, 28.0, 28.5, 29.0, 29.5, 30.0, 30.5, 31.0, 31.5, 32.0, 32.5, 33.0, 33.5, 34.0, 36.0, 38.0, 40.0, 42.0, 44.0, 46.0, 48.0, 50.0, 52.0, 54.0, 56.0, 58.0], LIVE_R = [0.0229, 0.0284, 0.0351, 0.0472, 0.059, 0.0713, 0.083, 0.0933, 0.1298, 0.1632, 0.1954, 0.2282, 0.2604, 0.297, 0.331, 0.3625, 0.394, 0.4263, 0.4584, 0.4835, 0.488, 0.4903, 0.4923, 0.5044, 0.5616, 0.5694, 0.5768, 0.5912, 0.6026, 0.6127, 0.6215, 0.6292, 0.6599, 0.6903, 0.722, 0.7539, 0.7853, 0.82, 0.8519, 0.8815, 0.9117, 0.944, 0.9751, 0.9976], LIVE_SD = [2.88, 3.11, 3.33, 3.75, 4.09, 4.41, 4.67, 4.89, 5.59, 6.06, 6.54, 7.04, 7.47, 7.83, 8.1, 8.42, 8.74, 9.06, 9.33, 9.51, 9.56, 9.58, 9.61, 9.69, 10.13, 10.17, 10.22, 10.3, 10.36, 10.42, 10.48, 10.51, 10.68, 10.91, 11.1, 11.41, 11.69, 11.85, 12.05, 12.25, 12.43, 12.66, 12.83, 12.96];
  const interp = (xs, ys, x) => { if (x <= xs[0]) return ys[0] * x / xs[0]; if (x >= xs[xs.length - 1]) return ys[ys.length - 1]; let i = 1; while (xs[i] < x) i++; const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + t * (ys[i] - ys[i - 1]); };
  const remR = (mins) => mins <= 0 ? 0 : interp(LIVE_MIN, LIVE_R, mins);
  const remSD = (mins) => mins <= 0 ? 0.8 : interp(LIVE_MIN, LIVE_SD, mins);
  // Yardas que le faltan a quien tiene el balón para anotar ("BUF 32", "50"); null si no se sabe
  function toGoalOf(g, s) {
    if (!s.poss) return null; const t = String(s.possText || "").trim(); if (/^50$/.test(t)) return 50;
    const m = t.match(/([A-Z]+)\s+(\d+)/); if (!m) return null; const yl = +m[2];
    return yl === 50 ? 50 : m[1] === (s.poss === s.homeId ? g.home : g.away) ? 100 - yl : yl;
  }
  // ¿Cómo termina esta ofensiva? Touchdown, gol de campo o sin puntos. Regresión logística con ~357,000 jugadas (nflverse 2018-2026):
  // yarda, oportunidad, yardas por avanzar, reloj de la mitad y, al final del partido, el marcador. [constante, un peso por variable]
  const DRV_TD = [0.886, -1.671, -0.029, -0.274, 0.023, -0.494, 1.002, 0.354, 0.441, 1.129, -0.377, -0.789, -2.497, -0.314, -0.341, -0.454, -1.15, -0.832, -0.103, 0.466, -0.099, -1.449, 0.704, -2.537, 3.043, 0.045, -2.666, 0.563, -0.065, 0.115, -2.038, 1.04, 0.312, -2.83, -0.579, -0.313, -2.16, -2.183, 2.046, 1.94, -1.732, 2.203, -0.298];
  const DRV_FG = [0.357, -3.013, -0.468, -0.975, -0.313, -1.335, -0.212, 2.205, -0.013, 0.453, 0.37, -0.323, -3.773, 0.121, -0.124, -0.09, 0.161, -1.038, -0.366, 0.827, 0.845, -2.072, -1.238, -1.662, 7.876, 0.314, -0.867, 6.32, -2.584, 0.575, -12.101, -3.897, -1.06, 4.191, 0.514, 1.117, 0.818, -3.136, -3.547, -0.126, -1.883, -0.529, -1.547];
  function driveFeats(yl, dn, tg0, hs, gs, sd0) {
    const P = (x) => Math.max(0, x), I = (b) => (b ? 1 : 0), tg = Math.min(tg0, 25), h = hs / 60, t = gs / 60, sd = Math.max(-21, Math.min(21, sd0)), lt = Math.log(tg), L = P(6 - t) / 6, x = [yl / 100];
    for (const k of [5, 10, 20, 30, 38, 45, 60, 80]) x.push(P(k - yl) / k);
    for (const q of [2, 3, 4]) x.push(I(dn === q));
    for (const q of [1, 2, 3, 4]) x.push(I(dn === q) * lt);
    for (const q of [3, 4]) for (const k of [5, 20, 38, 60]) x.push(I(dn === q) * P(k - yl) / k);
    x.push(I(yl <= 10 && tg >= yl));
    for (const k of [0.5, 1, 2, 4]) x.push(P(k - h) / k);
    for (const k of [1, 2]) { const z = P(k - h) / k; x.push(z * yl / 100, z * P(38 - yl) / 38, z * I(dn === 4)); }
    x.push(L, L * I(sd > 0), L * I(sd <= -4), L * I(sd < 0 && sd >= -3), L * I(sd <= -4) * P(38 - yl) / 38, L * I(sd <= -4) * I(dn === 4), L * I(sd > 8));
    return x;
  }
  function driveProb(yl, dn, tg, hs, gs, sd) {
    const x = driveFeats(yl, dn, tg, hs, gs, sd), z = (w) => Math.exp(x.reduce((a, v, i) => a + v * w[i + 1], w[0])), a = z(DRV_TD), b = z(DRV_FG);
    return { td: a / (1 + a + b), fg: b / (1 + a + b), no: 1 / (1 + a + b) };
  }
  // Datos de la serie actual desde el texto de ESPN ("3rd & 1 at 50", "1st & Goal at SEA 5"); null en patadas, pausas y tiempo extra
  function driveNow(g, s) {
    const yl = toGoalOf(g, s), m = String(s.dd || "").match(/^(\d)\w\w\s*&\s*(\d+|goal|inches)/i), p = s.period || 1;
    if (yl == null || !m || p > 4 || pause(s) || s.state !== "in") return null;
    const dn = +m[1], tg = /goal/i.test(m[2]) ? yl : /inches/i.test(m[2]) ? 1 : +m[2], q = clkMin(s.clock, p) * 60, home = s.poss === s.homeId, sd = home ? s.sh - s.sa : s.sa - s.sh;
    if (dn < 1 || dn > 4 || !(yl > 0 && yl < 100)) return null;
    return Object.assign({ tm: home ? g.home : g.away, dn, tg, yl, goal: /goal/i.test(m[2]) }, driveProb(yl, dn, Math.max(1, tg), q + (p % 2 ? 900 : 0), q + (4 - p) * 900, sd));
  }
  function driveHTML(g, s) {
    const d = driveNow(g, s);
    if (!d) {   // patada, punto extra o pausa: la tarjeta se queda y avisa (en descanso, fin de cuarto y tiempo extra no aplica)
      if (s.state !== "in" || pause(s) || (s.period || 1) > 4) return "";
      return `<div class="nf-drv"><div class="nf-drvh"><div class="grow"><b>Esperando el siguiente ataque</b><small>Hay patada, punto extra o una pausa. Touchdown y gol de campo vuelven en la próxima jugada.</small></div></div></div>`;
    }
    const td = pc(d.td), fg = pc(d.fg);
    const bar = (n, sub, v, col) => `<div class="nf-drvr"><div><span><b>${n}</b> <small>${sub}</small></span><b class="pp">${v}%</b></div><i><s style="width:${v}%;background:${col}"></s></i></div>`;
    return `<div class="nf-drv"><div class="nf-drvh">${crest(d.tm)}<div class="grow"><b>${e(tShort(d.tm))} tiene el balón</b><small>¿Qué puede anotar en este ataque?</small></div></div>
      ${bar("Touchdown", "6 puntos + extra", td, "#16A34A")}${bar("Gol de campo", "3 puntos", fg, "#F59E0B")}</div>`;
  }
  function liveCalc(g, s) {
    const m = g.model; if (!m) return null;
    const p = s.period || 1;
    const qLeft = clkMin(s.clock, p);
    const ps = pause(s); const rem = p > 4 ? qLeft : (4 - p) * 15 + qLeft; const f = Math.max(0, Math.min(1, rem / 60));
    let ep = 0;
    const toGoal = toGoalOf(g, s);
    if (toGoal != null && !pause(s)) { const e0 = Math.max(-0.5, Math.min(5.5, 6 - 0.065 * toGoal)); ep = s.poss === s.homeId ? e0 : -e0; }
    const M = s.sh - s.sa + m.margin * f + ep * Math.min(1, 0.4 + f);
    const sd = Math.max(13.5 * Math.sqrt(f), 0.8);
    const pH = Phi(M / sd);
    // Total en vivo con la curva real de la NFL (2019-2025): cuánto de lo esperado falta según los minutos que quedan
    const T = p > 4 ? s.sh + s.sa + m.exp * f + Math.abs(ep) * 0.5 : s.sh + s.sa + m.exp * remR(rem) + Math.abs(ep) * 0.3;
    const sdT = p > 4 ? Math.max(13 * Math.sqrt(f), 0.8) : Math.max(remSD(rem) * Math.sqrt(m.exp / 45), 0.8);
    const qi = Math.min(p, 4) - 1; const endQ = (4 - Math.min(p, 4)) * 15;
    const curQ = p <= 4 ? m.exp * (remR(rem) - remR(endQ)) : 0; const nextQ = p < 4 ? m.exp * (remR(endQ) - remR(endQ - 15)) : 0;
    const half = ps === "Medio tiempo";
    return { M, pH, T, sdT, f, curQ, nextQ, p, half, q3: m.exp * SH[2], q4: m.exp * SH[3] };
  }

  // Análisis al medio tiempo (lo hace la VPS en el descanso y se congela al empezar el 3er cuarto)
  function halfCard(g, s) {
    const h = (D.half || {})[g.id]; if (!h) return "";
    const fin = s.state === "post" || s.done; const M = fin ? s.sh - s.sa : null, T = fin ? s.sh + s.sa : null;
    const gr = (ok, push) => (fin ? resChip(push ? "push" : ok ? "ok" : "ko") : "");
    const row = mkRow;
    let rows = "";
    if (h.tot) rows += row(sumIcon, `Total · ${h.tot.src}`, `${h.tot.over ? "Más" : "Menos"} de ${r1(h.tot.L)}`, `Esperamos ${Math.round(h.Tf)} puntos`, h.tot.p, gr(h.tot.over ? T > h.tot.L : T < h.tot.L, T === h.tot.L));
    if (h.sp) { const home = h.sp.tm === g.home; rows += row(crest(h.sp.tm), `Hándicap · ${h.sp.src}`, `${e(tShort(h.sp.tm))} ${sg(h.sp.line)}`, "", h.sp.p, gr(home ? M > h.sp.x : M < h.sp.x, M === h.sp.x)); }
    if (h.win) { const fH = (h.Tf + h.Mf) / 2, fA = (h.Tf - h.Mf) / 2; rows += row(crest(h.win.tm), "Ganador", `${e(tShort(h.win.tm))} gana`, `Final esperado ${Math.round(fA)} – ${Math.round(fH)}`, h.win.p, gr(h.win.tm === g.home ? M > 0 : M < 0, M === 0)); }
    const q = `<div class="nf-qs" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div>3er cuarto<b>${Math.round(h.q3[1])}–${Math.round(h.q3[0])}</b></div><div>4º cuarto<b>${Math.round(h.q4[1])}–${Math.round(h.q4[0])}</b></div></div><div class="nf-note">${e(tShort(g.away))} – ${e(tShort(g.home))} · al descanso iban ${h.as}–${h.hs}</div>`;
    let val = "";
    if (h.val) {
      const v = h.val; const txt = v.k === "TOTAL" ? v.txt : `${tShort(v.tm)} ${sg(v.line)}`;
      const ok = !fin ? null : v.k === "TOTAL" ? (v.over ? T > v.L : T < v.L) : v.tm === g.home ? M > v.x : M < v.x;
      val = `<section class="nf-val">${v.tm ? crest(v.tm) : sumIcon}<div style="flex-grow:1"><div class="t">★ VALOR AL MEDIO TIEMPO · CUOTA 1.7+</div><b class="v">${e(txt)}</b></div><div class="o"><b>${v.odds.toFixed(2)}</b><div>IA ${pc(v.p)}% · ${v.bk === "DraftKings" ? "DK" : "Kalshi"} ${pc(v.kp)}%</div></div>${fin ? resChip(ok ? "ok" : "ko") : ""}</section>`;
    }
    const tag = fin ? "calificado ✓ / ✕" : h.frozen ? "🔒 congelado al iniciar el 3er cuarto" : "se congela al iniciar el 3er cuarto";
    return `<section class="nf-card"><div class="nf-h"><b>Análisis al medio tiempo</b><small>${tag}</small></div>${rows}${q}</section>${val}`;
  }
  // Colores de la barra: si los dos equipos usan tonos oscuros o parecidos, el local usa su color alterno
  function barCols(g) {
    const T = (a) => D.teams[a] || {}; const rgb = (h) => { const m = String(h || "").replace("#", ""); return m.length === 6 ? [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16)) : [128, 128, 128]; };
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    let a = T(g.away).color || "#E31837", h = T(g.home).color || "#FFB612";
    if (lum(rgb(a)) < 40) a = T(g.away).alt || a;
    if (dist(rgb(a), rgb(h)) < 120 || lum(rgb(h)) < 40) h = T(g.home).alt && dist(rgb(a), rgb(T(g.home).alt)) >= 120 ? T(g.home).alt : "#C9CED6";
    return [a, h];
  }
  // Segundos desde el último dato en vivo (ESPN directo o VPS)
  const liveAge = (g) => { const t = Math.max((live.sb[g.id] || {}).t || 0, g.vT || 0); return t ? (Date.now() - t) / 1000 : 1e9; };
  // Cuartos con marcadores reales de la NFL (7–3, 10–7…) y % de ganar cada cuarto; ✓/✕ al terminar
  function qTiles(g, m) {
    if (!m.qs || !m.qw) return `<div class="nf-qs">` + [0, 1, 2, 3].map((i) => `<div>Q${i + 1}<b>${Math.round(m.qa[i])}–${Math.round(m.qh[i])}</b></div>`).join("") + `<div class="nffin">Final<b>${Math.round(m.pts[1])}–${Math.round(m.pts[0])}</b></div>` + "</div>";
    const S = sbOf(g), lq = S.lq || g.lq, fin = S.state === "post", Q4 = [0, 1, 2, 3];
    // Dos pronósticos distintos, cada uno con su calificación: quién gana el cuarto y el marcador más probable
    const real = Q4.map((i) => (lq && lq.h && lq.a && lq.h.length > i && lq.a.length > i && (fin || (S.period || 0) > i + 1) ? [lq.a[i], lq.h[i]] : null));
    const side = (a, h) => (h > a ? "H" : a > h ? "A" : "T"), ab = (k) => (k === "T" ? "Empate" : e(g[k === "H" ? "home" : "away"]));
    const pick = Q4.map((i) => { const [pH, pT, pA] = m.qw[i]; const k = pA >= pH && pA >= pT ? "A" : pH >= pT ? "H" : "T"; return [k, k === "T" ? pT : k === "H" ? pH : pA]; });
    const okW = Q4.map((i) => real[i] && side(...real[i]) === pick[i][0]), okS = Q4.map((i) => real[i] && real[i][0] === m.qs.a[i] && real[i][1] === m.qs.h[i]);
    const n = real.filter(Boolean).length, cnt = (ok) => (n ? `<span class="nf-qn">${ok.filter(Boolean).length} de ${n}</span>` : "");
    const res = (ok, t) => `<i class="${ok ? "ok" : "ko"}">${ok ? "✓" : "✕"} ${t}</i>`;
    const fa = m.qs.a.reduce((x, y) => x + y, 0), fh = m.qs.h.reduce((x, y) => x + y, 0);
    return `<div class="nf-qh"><b>¿Quién gana cada cuarto?</b>${cnt(okW)}</div>
      <div class="nf-qs four">${Q4.map((i) => `<div>Q${i + 1}<b>${pick[i][0] === "T" ? "Emp." : ab(pick[i][0])} ${pc(pick[i][1])}%</b>${real[i] ? res(okW[i], side(...real[i]) === "T" ? "empate" : ab(side(...real[i]))) : ""}</div>`).join("")}</div>
      <div class="nf-qh"><b>Marcador más probable</b>${cnt(okS)}</div>
      <div class="nf-qs">${Q4.map((i) => `<div>Q${i + 1}<b>${m.qs.a[i]}–${m.qs.h[i]}</b>${real[i] ? res(okS[i], `${real[i][0]}–${real[i][1]}`) : ""}</div>`).join("")}<div class="nffin">Final<b>${fa}–${fh}</b>${fin ? `<i>${S.sa}–${S.sh}</i>` : ""}</div></div>`;
  }
  function liveView(g) {
    const s = sbOf(g);
    if (s.state === "pre" || !s.state) {
      const nx = D.games.filter((x) => lvState(x) === "in");
      return `<div class="nf-empty">${nx.length ? `Hay ${nx.length} partido${nx.length > 1 ? "s" : ""} en vivo: elígelo arriba.<br>` : ""}<b>${e(tShort(g.away))} @ ${e(tShort(g.home))}</b> empieza ${e(when(g.utc))}.<br>El análisis en vivo aparece al empezar.</div>`;
    }
    const c = liveCalc(g, s); const fin = s.state === "post";
    const posH = !pause(s) && s.poss && s.poss === s.homeId, posA = !pause(s) && s.poss && s.poss === s.awayId;
    const ps = !fin && pause(s);
    const qTxt = fin ? "Final" : ps || (s.period > 4 ? "Tiempo extra · " + clkTxt(s.clock) : `${s.period}º cuarto · ${clkTxt(s.clock)}`);
    const board = `<section class="nf-live"><div class="nfst">${fin ? "" : ps ? '<em style="background:#D97706">⏸ DESCANSO</em>' : "<em>EN VIVO</em>"}<span>${e(qTxt)}</span><span style="flex-grow:1"></span><span>${fin ? "" : liveAge(g) > 90 ? "⟳ actualizando…" : "act. cada 20 s"}</span></div>
      <div class="nfsc"><div class="nftm">${crest(g.away, "l")}<span>${e(tShort(g.away))}${posA ? " 🏈" : ""}</span></div><div class="nfbig">${s.sa}<span>–</span>${s.sh}</div><div class="nftm">${crest(g.home, "l")}<span>${e(tShort(g.home))}${posH ? " 🏈" : ""}</span></div></div>
      ${!fin && !ps && s.dd ? `<div class="nfdd"><b>${e(s.dd)}</b><span>${e(s.possText)}${s.red ? " · zona roja" : ""}</span></div>` : ""}
      ${c && !fin ? `<div class="nfwp"><div><span>Probabilidad de ganar</span><b>${e(g.away)} ${pc(1 - c.pH)}% · ${e(g.home)} ${pc(c.pH)}%</b></div><i style="background:${barCols(g)[1]}"><s style="width:${pc(1 - c.pH)}%;background:${barCols(g)[0]}"></s></i></div>` : ""}</section>`;
    let ana = "", liveVal = "";
    if (c && !fin) {
      const L = g.lines || {}; const favH = c.pH >= 0.5;
      const row = mkRow;
      const exH = (c.T + c.M) / 2, exA = (c.T - c.M) / 2;
      const KL = g.kalshiLive && Date.now() - Date.parse(g.kalshiLive.t) < 3 * 6e4 ? kMain(g, g.kalshiLive) : null;
      const sdM = Math.max(13.5 * Math.sqrt(c.f), 0.8);
      const kW = KL && KL.winH != null ? ` · Kalshi ${pc(favH ? KL.winH : 1 - KL.winH)}%` : "";
      let rows = row(crest(favH ? g.home : g.away), "Ganador", `${e(tShort(favH ? g.home : g.away))} gana`, `Final esperado ${Math.round(exA)} – ${Math.round(exH)}${kW}`, favH ? c.pH : 1 - c.pH);
      const pOverL = (x) => 1 - Phi((x - c.T) / c.sdT), pHomeBy = (x) => Phi((c.M - x) / sdM);
      const DL = g.dkLive && Date.now() - Date.parse(g.dkLive.t) < 3 * 6e4 ? g.dkLive : null;
      if (DL && DL.spreadHome != null) { const ph = pHomeBy(-DL.spreadHome), hm = ph >= 0.5; rows += row(crest(hm ? g.home : g.away), "Hándicap · DraftKings en vivo", `${e(tShort(hm ? g.home : g.away))} ${sg(hm ? DL.spreadHome : -DL.spreadHome)}`, DL.spreadHomeOdds ? `cuota ${(hm ? DL.spreadHomeOdds : DL.spreadAwayOdds || 0).toFixed(2)}` : "", hm ? ph : 1 - ph); }
      if (DL && DL.total != null) { const po = pOverL(DL.total); rows += row(sumIcon, "Total · DraftKings en vivo", `${po >= 0.5 ? "Más" : "Menos"} de ${r1(DL.total)}`, `Esperamos ${Math.round(c.T)}${DL.over ? ` · cuota ${(po >= 0.5 ? DL.over : DL.under || 0).toFixed(2)}` : ""}`, po >= 0.5 ? po : 1 - po); }
      if (KL && KL.sp) { const ph = pHomeBy(KL.sp.x), hm = ph >= 0.5; rows += row(crest(hm ? g.home : g.away), "Hándicap · Kalshi en vivo", `${e(tShort(hm ? g.home : g.away))} ${sg(hm ? -KL.sp.x : KL.sp.x)}`, `Kalshi ${pc(hm ? KL.sp.p : 1 - KL.sp.p)}%`, hm ? ph : 1 - ph); }
      else if (L.spreadHome != null) { const pc0 = pHomeBy(-L.spreadHome); const hm = pc0 >= 0.5; rows += row(crest(hm ? g.home : g.away), "Hándicap · línea de antes", `${e(tShort(hm ? g.home : g.away))} ${sg(hm ? L.spreadHome : -L.spreadHome)}`, "", hm ? pc0 : 1 - pc0); }
      if (KL && KL.tot) { const po = pOverL(KL.tot.L); rows += row(sumIcon, "Total · Kalshi en vivo", `${po >= 0.5 ? "Más" : "Menos"} de ${r1(KL.tot.L)}`, `Esperamos ${Math.round(c.T)} · Kalshi ${pc(po >= 0.5 ? KL.tot.p : 1 - KL.tot.p)}%`, po >= 0.5 ? po : 1 - po); }
      else if (L.total != null) { const po = pOverL(L.total); rows += row(sumIcon, "Total · línea de antes", `${po >= 0.5 ? "Más" : "Menos"} de ${r1(L.total)}`, `Esperamos ${Math.round(c.T)} puntos`, po >= 0.5 ? po : 1 - po); }
      // ★ Valor en vivo contra Kalshi (cuota 1.7+)
      if (KL || DL) {
        let best = null; const tv = (o) => { if (o.v != null && o.v < 1000) return; const odds = 1 / o.kp; if (odds >= 1.7 && odds <= 3.2 && o.p - o.kp >= 0.04 && o.p - o.kp <= 0.12 && (!best || o.p - o.kp > best.ev)) best = Object.assign(o, { odds, ev: o.p - o.kp }); };
        (KL ? KL.spAll : []).forEach((r) => { const ph = pHomeBy(r.x); tv({ tm: g.home, txt: `${tShort(g.home)} ${sg(-r.x)}`, p: ph, kp: r.p, v: r.v }); tv({ tm: g.away, txt: `${tShort(g.away)} ${sg(r.x)}`, p: 1 - ph, kp: 1 - r.p, v: r.v }); });
        (KL ? KL.totAll : []).forEach((r) => { const po = pOverL(r.L); tv({ tm: null, txt: `Más de ${r1(r.L)}`, p: po, kp: r.p, v: r.v }); tv({ tm: null, txt: `Menos de ${r1(r.L)}`, p: 1 - po, kp: 1 - r.p, v: r.v }); });
        if (DL) {
          if (DL.spreadHome != null) { const ph = pHomeBy(-DL.spreadHome); if (DL.spreadHomeOdds) tv({ tm: g.home, txt: `${tShort(g.home)} ${sg(DL.spreadHome)}`, p: ph, kp: 1 / DL.spreadHomeOdds, bk: "DK" }); if (DL.spreadAwayOdds) tv({ tm: g.away, txt: `${tShort(g.away)} ${sg(-DL.spreadHome)}`, p: 1 - ph, kp: 1 / DL.spreadAwayOdds, bk: "DK" }); }
          if (DL.total != null) { const po = pOverL(DL.total); if (DL.over) tv({ tm: null, txt: `Más de ${r1(DL.total)}`, p: po, kp: 1 / DL.over, bk: "DK" }); if (DL.under) tv({ tm: null, txt: `Menos de ${r1(DL.total)}`, p: 1 - po, kp: 1 / DL.under, bk: "DK" }); }
        }
        if (best) liveVal = `<section class="nf-val">${best.tm ? crest(best.tm) : sumIcon}<div style="flex-grow:1"><div class="t">★ VALOR EN VIVO · CUOTA 1.7+</div><b class="v">${e(best.txt)}</b></div><div class="o"><b>${best.odds.toFixed(2)}</b><div>IA ${pc(best.p)}% · ${best.bk === "DK" ? "DK" : "Kalshi"} ${pc(best.kp)}%</div></div></section>`;
      }
      const qBox = c.half ? `<div class="nf-qs" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div>3er cuarto<b>${r1(c.q3)} pts</b></div><div>4º cuarto<b>${r1(c.q4)} pts</b></div></div>`
        : c.p <= 4 ? `<div class="nf-qs" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div>Resto del ${c.p}º cuarto<b>${r1(c.curQ)} pts</b></div><div>${c.p < 4 ? `${c.p + 1}º cuarto<b>${r1(c.nextQ)} pts</b>` : "Último cuarto<b>—</b>"}</div></div>` : "";
      ana = `<section class="nf-card"><div class="nf-h"><b>Análisis IA en vivo</b><small>se actualiza en cada jugada</small></div>${driveHTML(g, s)}${rows}${qBox}</section>${liveVal}`;
    }
    if (fin) {
      const v = gameView(g);
      ana = v ? `<section class="nf-card"><div class="nf-h"><b>¿Se cumplió el análisis de antes?</b></div>
        ${mkRow(crest(v.win.tm), "Ganador", `${e(tShort(v.win.tm))} gana`, "", v.win.p, resChip(v.win.res))}
        ${v.sp ? mkRow(crest(v.sp.tm), "Hándicap", `${e(tShort(v.sp.tm))} ${sg(v.sp.line)}`, "", v.sp.p, resChip(v.sp.res)) : ""}
        ${v.tot ? mkRow(sumIcon, "Total", `${v.tot.over ? "Más" : "Menos"} de ${r1(v.tot.line)}`, "", v.tot.p, resChip(v.tot.res)) : ""}</section>` : "";
    }
    // Props en vivo: lo que lleva + lo que falta, ajustado por su uso y por cómo va el partido
    const lT = st.lT && [g.home, g.away].includes(st.lT) ? st.lT : g.away;
    const box = live.box[g.id] || {};
    const f = c ? c.f : fin ? 0 : 1, el = 1 - f;
    const PASS = { PY: 1, PC: 1, PTD: 1, INT: 1, REC: 1, RECY: 1 }, RUSH = { RY: 1, CAR: 1 };
    const USE = { PY: "ATT", PC: "ATT", PTD: "ATT", INT: "ATT", RY: "CAR", CAR: "CAR", REC: "TGT", RECY: "TGT" };
    const USE_IX = { ATT: IX.att, CAR: IX.car, TGT: IX.tgt }, USE_ES = { ATT: "pases", CAR: "acarreos", TGT: "veces buscado" };
    function liveProp(p, k, line) {
      const ev = propEval(p, k, line); if (!ev) return null;
      const b = box[String(p.id)] || {}; const cur = b[k] || 0;
      const d = p.t === g.home ? s.sh - s.sa : s.sa - s.sh;             // ventaja de su equipo
      const cd = Math.max(-14, Math.min(14, d));
      const gs = PASS[k] && !(k === "RY") ? 1 - cd * 0.012 : RUSH[k] ? 1 + cd * 0.012 : 1;   // perdiendo pasa más, ganando corre más
      const rateObs = el > 0.2 ? cur / el : null;                        // ritmo de este partido (por partido completo)
      const wObs = Math.min(0.45, 0.5 * el);                           // el ritmo del partido pesa más conforme avanza
      const perGame = rateObs != null ? (1 - wObs) * ev.ex + wObs * rateObs : ev.ex;
      const rem = Math.max(0, perGame * f * gs);
      const exp = cur + rem;
      const sdR = Math.max(Math.sqrt(Math.max(f, 0.02)) * Math.max(0.45 * ev.ex, 3), 0.5);
      const pOver = (L) => { const need = L - cur; if (need < 0) return 1; if (fin) return 0; return SD[k].d === "p" ? poisOver(rem, need) : 1 - Phi((need - rem) / sdR); };
      // uso hasta ahora vs su promedio a esta altura
      const u = USE[k], uNow = b[u], uAvg = statVals(p, k).length ? p.g.slice(-8).reduce((a, r) => a + r[USE_IX[u]], 0) / Math.min(8, p.g.length) : null;
      return { p, k, line, cur, exp, rem, pOver, d, gs, uNow, uExp: uAvg != null ? uAvg * el : null, u };
    }
    // Los mejores jugadores del equipo (los mismos de Análisis IA) con su prop principal
    st.lpk = st.lpk || {};
    const lineFor = (p, k) => { const dk = dkLine(p, k); if (dk != null) return { line: dk, dk: true }; const v = statVals(p, k); return { line: v.length ? Math.floor([...v.slice(-8)].sort((a, b) => a - b)[Math.floor(Math.min(8, v.length) / 2)]) + 0.5 : 0.5, dk: false }; };
    const pr = !Object.keys(box).length ? [] : topPlayers(lT, 4).filter((t) => t.dk).map((t) => {
      const opts = (POS_STATS[t.p.pos] || [t.k]).filter((k) => k === t.k || statVals(t.p, k).length >= 3);
      const k = opts.includes(st.lpk[t.p.id]) ? st.lpk[t.p.id] : t.k; const LF = k === t.k ? { line: t.line, dk: true } : lineFor(t.p, k);
      const lp = liveProp(t.p, k, LF.line); if (!lp) return null; lp.opts = opts; lp.dkLine = LF.dk;
      const pO = lp.pOver(lp.line), ov = pO >= 0.5, prob = ov ? pO : 1 - pO;
      const dec = lp.cur > lp.line ? (ov ? "ok" : "ko") : null;
      return Object.assign(lp, { ov, prob, dec });
    }).filter(Boolean);
    const sel = `<select class="nf-sel" id="nfLT" aria-label="Equipo">${[g.away, g.home].map((a) => `<option value="${a}"${a === lT ? " selected" : ""}>${e(tShort(a))}</option>`).join("")}</select>`;
    const sel1 = pr.find((r) => String(r.p.id) === String(st.lvp)) || null;
    const odds = (pp) => Math.max(1.03, 1 / Math.min(0.97, pp + 0.025));          // cuota aprox. con el margen normal de una casa
    // Tu línea y cuota: el % de la IA para la línea exacta de tu casa (la cuota es opcional)
    st.tlv = st.tlv || {};
    const tlCalc = (r, v) => {
      const L = parseFloat(String(v.L || "").replace(",", ".")), C = parseFloat(String(v.C || "").replace(",", "."));
      if (!isFinite(L)) return { html: '<div class="nf-note" style="text-align:left">Escribe la línea de tu casa para ver el %.</div>' };
      const pO = r.pOver(L), q = v.side === "u" ? 1 - pO : pO;
      const need = isFinite(C) && C > 1 ? 1 / C : null, valor = need != null && C >= 1.7 && q - need >= 0.02;
      return { q, L, C, valor, html: `<div class="nf-tlres"><div class="nf-tlrow"><span>${v.side === "u" ? "Menos" : "Más"} de <b>${r1(L)}</b> ${e(SD[r.k].s)}</span><b class="pp" style="color:${q >= 0.55 ? "var(--ok,#15803D)" : "#B45309"}">${pc(q)}%</b></div>
        <i class="nf-tlbar"><s style="width:${pc(q)}%;background:${q >= 0.55 ? "#16A34A" : "#D97706"}"></s></i>
        ${need != null ? `<div class="nf-tlrow" style="font-size:12.5px;color:var(--muted)"><span>Tu cuota ${C.toFixed(2)} pide acertar</span><b style="color:var(--txt)">${pc(need)}%</b></div>` : ""}</div>
        ${valor ? `<div class="nf-tlval"><b aria-hidden="true">★</b><div><b>Valor · IA ${pc(q)}% contra ${pc(need)}%</b><small>La IA le da más % del que pide tu cuota</small></div></div>` : ""}` };
    };
    const tuLinea = (r) => {
      const key = r.p.id + "|" + r.k, v = st.tlv[key] || (st.tlv[key] = { side: r.ov ? "o" : "u", L: "", C: "" });
      if (String(st.tl) !== String(r.p.id)) return `<button class="nf-tlbtn" data-tlopen="${r.p.id}">✎ Poner tu línea y cuota</button>`;
      const R0 = tlCalc(r, v);
      return `<div class="nf-tl" data-tlkey="${key}"><div class="nf-tlh"><b>Tu línea y cuota</b><button class="nf-tlx" data-tlclose="1" aria-label="Cerrar">×</button></div>
        <div class="nf-seg" role="group" aria-label="Lado">${[["o", "Más"], ["u", "Menos"]].map(([k2, t]) => `<button data-tlside="${k2}" aria-pressed="${v.side === k2}">${t}</button>`).join("")}</div>
        <div class="nf-tlin"><label>Línea de tu casa<input id="nfTlL" inputmode="decimal" value="${e(v.L)}" placeholder="${r1(r.line)}"></label><label>Cuota (opcional)<input id="nfTlC" inputmode="decimal" value="${e(v.C)}" placeholder="1.85"></label></div>
        <div id="nfTlRes">${R0.html}</div>
        <button class="nf-tladd" data-tladd="1"${R0.q == null || st.tlAdded === key + "|" + v.L + "|" + v.side ? " disabled" : ""}>${st.tlAdded === key + "|" + v.L + "|" + v.side ? "✓ Agregado a Mis boletos" : "+ Agregar a Mis boletos"}</button>
        <div class="nf-note" style="text-align:left">Se recalcula en cada jugada con lo que lleva y cómo va el partido.</div></div>`;
    };
    live.tlCtx = { pr, tlCalc };
    let card = "";
    if (sel1 && !fin) {
      const r = sel1; const step = SD[r.k].d === "p" ? 1 : r.k === "PY" ? 5 : r.k === "RY" || r.k === "RECY" ? 2 : 1;
      const lines = []; for (let L = Math.floor(r.cur) + 0.5; L <= r.exp * 2 + 20; L += step) lines.push(L);
      const safe = lines.filter((L) => r.pOver(L) >= 0.8).pop();
      const val = lines.find((L) => { const q = r.pOver(L); return q <= 0.48 && q >= 0.36 && L > r.exp; });
      const sug = (L, lab, cls) => { const q = r.pOver(L); return `<div class="nf-sug ${cls}"><div class="grow"><div class="lab">${lab}</div><b>Más de ${r1(L)}</b><small>Gana si hace más de ${r1(L)} ${e(SD[r.k].s)}</small></div><div style="text-align:right"><b class="pp">${pc(q)}%</b><small>cuota aprox. <b>${odds(q).toFixed(2)}</b></small></div></div>`; };
      const usoTxt = r.uNow != null && r.uExp ? `${r1(r.uNow)} ${USE_ES[r.u]} (${r.uNow > r.uExp * 1.15 ? "más" : r.uNow < r.uExp * 0.85 ? "menos" : "igual"} que su promedio)` : "";
      const gsTxt = Math.abs(r.d) >= 9 ? (r.d > 0 ? `va arriba por ${r.d}: corre más, pasa menos` : `va abajo por ${-r.d}: pasa más, corre menos`) : Math.abs(r.d) > 0 ? `${r.d > 0 ? "arriba" : "abajo"} por ${Math.abs(r.d)}: ritmo normal` : "empatados: ritmo normal";
      card = `<section class="nf-card" style="gap:10px"><div style="display:flex;align-items:center;gap:10px">${photo(r.p, "l")}<div style="flex-grow:1"><b style="font-size:16px">${e(r.p.n)}</b><div class="nf-note" style="text-align:left">${e(r.p.pos)} · ${SD[r.k].n}</div></div>${crest(r.p.t)}</div>
        <div class="nf-res3"><div><span>Lleva</span><b>${r1(r.cur)}</b></div><div><span>Esperamos</span><b>${r1(r.exp)}</b></div><div><span>Línea antes</span><b>${r1(r.line)}</b></div></div>
        <div class="nf-frozen">📈 <b>Ajuste por el partido:</b> ${[usoTxt, gsTxt].filter(Boolean).join(" · ")}</div>
        ${tuLinea(r)}
        <b style="font-size:13.5px">¿Qué apostar ahora?</b>
        ${safe != null ? sug(safe, "MUY PROBABLE · PAGA POCO", "g") : ""}${val != null ? sug(val, "PAGA BIEN · RIESGO MEDIO", "a") : ""}
        ${safe == null && val == null ? '<div class="nf-note">Sin una línea clara ahora; revisa en unos minutos.</div>' : ""}
        <div class="nf-note" style="text-align:left">Líneas calculadas por la IA con lo que lleva y cómo va el partido. Cuota aprox. = lo que pagaría una casa por ese %; verifica la de tu casa.</div></section>`;
    }
    const props = pr.length ? `<section class="nf-card"><div class="nf-h">${crest(lT, "s")}<b>Props en vivo</b>${sel}</div>${pr.map((r) => `<div class="nf-prw"><button class="nf-pr tl" data-lvp="${r.p.id}" aria-pressed="${sel1 === r}">${photo(r.p)}<span class="grow"><b class="n">${e(r.p.n)}</b><small>lleva <b style="color:var(--txt)">${r1(r.cur)}</b> · esperamos ${r1(r.exp)}${r.dkLine ? "" : " · línea IA"}</small></span>${fin ? resChip(r.cur > r.line === r.ov ? "ok" : "ko") : r.dec ? resChip(r.dec) : `<span style="text-align:right">${pctBox(r.prob)}<small style="display:block;font-size:11px;color:var(--muted)">${r.ov ? "Más" : "Menos"} ${r1(r.line)}</small></span>`}<span aria-hidden="true" style="color:var(--faint)">›</span></button><div class="nf-prbar"><select class="nf-statsel" data-lpk="${r.p.id}" aria-label="Estadística de ${e(r.p.n)}">${r.opts.map((k) => `<option value="${k}"${k === r.k ? " selected" : ""}>${STAT_FULL[k] || SD[k].n}</option>`).join("")}</select>${fin ? "" : `<button class="nf-tlmini${String(st.tl) === String(r.p.id) ? " on" : ""}" data-tlopen="${r.p.id}" aria-label="Poner mi línea y cuota para ${e(r.p.n)}">✎ Tu línea</button>`}</div></div>`).join("")}${!fin ? '<div class="nf-note" style="text-align:left">Toca un jugador para ver sus líneas sugeridas</div>' : ""}</section>${card}` : "";
    const last = !fin && s.last ? `<div class="nf-last"><b>Última jugada:</b> ${e(s.last)}</div>` : "";
    const hc = halfCard(g, s);
    return board + (pause(s) === "Medio tiempo" && hc ? hc : ana + hc) + props + last;
  }

  // ---------------------------------------------------------------- Odds (movimiento de líneas)
  // Gráfica de escalones: pts = [[tiempo, valor], ...]
  function stepChart(pts, fmt, goodUp, endLbl) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = (y1 - y0) * 0.25 || 1, lo = y0 - pad, hi = y1 + pad;
    const W = 340, Hh = 140, X = (x) => 34 + ((x - x0) / Math.max(1, x1 - x0)) * (W - 46), Y = (y) => 10 + (1 - (y - lo) / (hi - lo)) * (Hh - 30);
    let d = `M${X(xs[0]).toFixed(1)} ${Y(ys[0]).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += ` L${X(xs[i]).toFixed(1)} ${Y(ys[i - 1]).toFixed(1)} L${X(xs[i]).toFixed(1)} ${Y(ys[i]).toFixed(1)}`;
    const diff = ys[ys.length - 1] - ys[0];
    const col = !diff ? "#5B6472" : (goodUp ? diff > 0 : diff < 0) ? "#15803D" : "#B91C1C";
    return `<svg class="nf-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Movimiento"><line x1="34" x2="${W - 8}" y1="${Y(ys[0])}" y2="${Y(ys[0])}" stroke="#E3E6EB" stroke-dasharray="4 4"/>
      <path d="${d}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${X(xs[xs.length - 1])}" cy="${Y(ys[ys.length - 1])}" r="4" fill="${col}"/>
      <text x="2" y="${Y(y1) + 4}" font-size="10" fill="#8A93A1">${fmt(y1)}</text>${y1 !== y0 ? `<text x="2" y="${Y(y0) + 4}" font-size="10" fill="#8A93A1">${fmt(y0)}</text>` : ""}
      <text x="34" y="${Hh - 4}" font-size="10" fill="#8A93A1">abrió</text><text x="${W - 8}" y="${Hh - 4}" font-size="10" fill="#8A93A1" text-anchor="end">${endLbl}</text></svg>`;
  }
  function series(rows, f, endT) {
    let pts = rows.map((r) => [r[0] === "open" ? null : Date.parse(r[0]), f(r)]).filter((x) => x[1] != null && isFinite(x[1]));
    if (!pts.length) return null;
    const t0 = (pts.find((p) => p[0]) || [Date.now()])[0] - 36e5;
    pts = pts.map((p) => [p[0] || t0, p[1]]);
    if (pts.length === 1 || pts[pts.length - 1][0] < endT) pts.push([endT, pts[pts.length - 1][1]]);
    return pts;
  }
  function oddsView(g) {
    const H = ((D.hist || {})[g.id] || []).filter((r) => r);
    const pre = lvState(g) === "pre"; const endLbl = pre ? "ahora" : "cierre";
    const kinds = { total: "Total", sp: "Hándicap", ml: "Ganador", props: "Props" };
    const seg = `<div class="nf-seg" style="grid-template-columns:repeat(4,minmax(0,1fr))" role="group">${Object.entries(kinds).map(([k, n]) => `<button data-ok="${k}" aria-pressed="${st.oKind === k}">${n}</button>`).join("")}</div>`;
    if (st.oKind === "props") return seg + propsMoves(g);
    // Lado (contraparte)
    const sides = st.oKind === "total" ? [["o", "Más"], ["u", "Menos"]] : [["a", tShort(g.away), g.away], ["h", tShort(g.home), g.home]];
    let side = st.oSide && sides.some((x) => x[0] === st.oSide) ? st.oSide : sides[0][0];
    const sideSeg = `<div class="nf-seg two" role="group" aria-label="Lado">${sides.map(([k, n, ab]) => `<button data-os="${k}" aria-pressed="${k === side}">${ab ? crest(ab, "s") : ""}${e(n)}</button>`).join("")}</div>`;
    const HK = ((D.hist || {})["k:" + g.id] || []).filter((r) => r);
    const ob = HK.length && st.oBook === "k" ? "k" : "dk";
    const bookSeg = HK.length ? `<div class="nf-seg two" role="group" aria-label="Casa"><button data-ob="dk" aria-pressed="${ob === "dk"}">DraftKings</button><button data-ob="k" aria-pressed="${ob === "k"}">Kalshi</button></div>` : "";
    const HH = ob === "k" ? HK : H;
    if (!HH.length) return seg + sideSeg + `<div class="nf-empty">Todavía no hay movimiento guardado para este partido. Se registra cada vez que DraftKings cambia algo.</div>`;
    const endT = pre ? Date.now() : Math.max(...HH.filter((r) => r[0] !== "open").map((r) => Date.parse(r[0])), 0) || Date.now();
    const inv = (x) => (x ? 1 / x : null);
    let lineS = null, oddS = null, fmt, goodUp, title, meaning = "";
    if (st.oKind === "total") {
      lineS = series(HH, (r) => r[1], endT); oddS = ob === "k" ? series(HH, (r) => (r[2] == null ? null : side === "o" ? inv(r[2]) : inv(1 - r[2])), endT) : series(HH, (r) => (side === "o" ? r[5] : r[6]), endT);
      fmt = (v) => r1(v); goodUp = side === "u"; title = `${side === "o" ? "Más" : "Menos"} de`;
    } else if (st.oKind === "sp") {
      const ix = ob === "k" ? 3 : 2;
      lineS = series(HH, (r) => (r[ix] == null ? null : side === "h" ? r[ix] : -r[ix]), endT); oddS = ob === "k" ? null : series(HH, (r) => (side === "h" ? r[7] : r[8]), endT);
      fmt = (v) => sg(v); goodUp = true; title = `${tShort(side === "h" ? g.home : g.away)}`;
    } else {
      oddS = ob === "k" ? series(HH, (r) => inv(side === "h" ? r[4] : r[5]), endT) : series(HH, (r) => (side === "h" ? r[3] : r[4]), endT); fmt = (v) => v.toFixed(2); goodUp = true; title = `${tShort(side === "h" ? g.home : g.away)} gana`;
    }
    const main = lineS || oddS;
    if (!main) return seg + bookSeg + sideSeg + `<div class="nf-empty">Sin datos de esta línea.</div>`;
    const first = main[0][1], last = main[main.length - 1][1], diff = last - first;
    const easier = st.oKind === "ml" ? diff > 0 : goodUp ? diff > 0 : diff < 0;    // la apuesta paga más o es más fácil
    if (!diff) meaning = "Sin movimiento desde que abrió.";
    else if (st.oKind === "total") meaning = side === "o" ? (diff < 0 ? `La línea bajó: el <b>Más</b> quedó más fácil, porque el dinero entró al <b>Menos</b>.` : `La línea subió: el <b>Más</b> quedó más difícil, porque el dinero entró al <b>Más</b>.`) : (diff < 0 ? `La línea bajó: el <b>Menos</b> quedó más difícil, porque el dinero entró al <b>Menos</b>.` : `La línea subió: el <b>Menos</b> quedó más fácil, porque el dinero entró al <b>Más</b>.`);
    else if (st.oKind === "sp") meaning = diff > 0 ? `<b>${e(title)}</b> recibe más puntos: el dinero está entrando al rival.` : `<b>${e(title)}</b> recibe menos puntos: el dinero está entrando a este equipo.`;
    else meaning = diff > 0 ? `La cuota de <b>${e(title)}</b> subió: el dinero va al rival.` : `La cuota de <b>${e(title)}</b> bajó: el dinero entra a este equipo.`;
    const oddTxt = oddS && st.oKind !== "ml" ? `<div class="nf-mv"><span>Cuota</span><span style="flex-grow:1"></span><b>${oddS[0][1].toFixed(2)}</b><span>→</span><b>${oddS[oddS.length - 1][1].toFixed(2)}</b></div>` : "";
    // Resultado al terminar
    const s = live.sb[g.id] || {}; const done = s.done || g.done; let res = "";
    if (done) {
      const sh = s.done ? s.sh : g.sh, sa = s.done ? s.sa : g.sa;
      let ok = null;
      if (st.oKind === "total") ok = last === sh + sa ? null : side === "o" ? sh + sa > last : sh + sa < last;
      else if (st.oKind === "sp") { const c = (side === "h" ? sh - sa : sa - sh) + last; ok = c === 0 ? null : c > 0; }
      else ok = side === "h" ? sh > sa : sa > sh;
      res = `<div class="nf-mv">Terminó ${sa}–${sh} · <b>${e(title)} ${st.oKind === "ml" ? "" : fmt(last)}</b> ${ok == null ? '<span class="nf-res push">Empate</span>' : ok ? '<span class="nf-res ok">✓ Se dio</span>' : '<span class="nf-res ko">✕ No se dio</span>'}</div>`;
    }
    return seg + bookSeg + sideSeg + `<section class="nf-card"><div class="nf-h">${crest(g.away, "s")}${crest(g.home, "s")}<b>${e(tShort(g.away))} @ ${e(tShort(g.home))}</b><small>${ob === "k" ? "Kalshi" : "DraftKings"}</small></div>
      <div class="nf-mv"><span>${e(title)}</span><span style="flex-grow:1"></span><span>Abrió <b>${fmt(first)}</b></span><span>→</span><span>${pre ? "Ahora" : "Cierre"} <b class="${diff ? (easier ? "up" : "dn") : ""}">${fmt(last)}</b></span></div>
      ${stepChart(main, fmt, st.oKind === "ml" ? true : goodUp, endLbl)}${oddTxt}<div class="nf-note" style="text-align:left">${meaning}</div>${res}</section>`;
  }
  // Movimiento de las líneas de props (DraftKings): mejores jugadores primero y los que más se movieron
  function propsMoves(g) {
    const side = st.oSide === "u" ? "u" : "o";
    const sideSeg = `<div class="nf-seg two" role="group" aria-label="Lado"><button data-os="o" aria-pressed="${side === "o"}">Más</button><button data-os="u" aria-pressed="${side === "u"}">Menos</button></div>`;
    const fin = (live.sb[g.id] || {}).done || g.done;
    const block = (team) => {
      const rows = topPlayers(team).filter((r) => r.dk).map((r) => {
        const pr = (D.props || {})[String(r.p.id)][r.k]; const cur = pr[0]; const H = (D.hist || {})[`p:${r.p.id}:${r.k}`] || [];
        const first = pr[1] != null ? pr[1] : H.length ? H[0][1] : cur; const diff = cur - first;
        const easier = side === "o" ? diff < 0 : diff > 0;
        const box = live.box[g.id] && live.box[g.id][String(r.p.id)]; const v = box ? box[r.k] || 0 : null;
        const res = fin && v != null ? resChip(v === cur ? "push" : (v > cur) === (side === "o") ? "ok" : "ko") : "";
        const spark = H.length >= 2 ? (() => { const ys = H.map((x) => x[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys); return `<svg width="56" height="22" viewBox="0 0 56 22" aria-hidden="true"><polyline fill="none" stroke="${diff ? (easier ? "#15803D" : "#B91C1C") : "#8A93A1"}" stroke-width="2" points="${ys.map((y, i) => `${(i / (ys.length - 1)) * 54 + 1},${20 - ((y - y0) / Math.max(0.5, y1 - y0)) * 18}`).join(" ")}"/></svg>`; })() : "";
        return `<div class="nf-pr">${photo(r.p)}<span class="grow"><b class="n">${e(r.p.n)}</b><small>${side === "o" ? "Más" : "Menos"} de · ${SD[r.k].n}</small></span>${spark}<span style="text-align:right;white-space:nowrap"><small>${r1(first)} → </small><b style="font:700 16px var(--display);color:${diff ? (easier ? "var(--good)" : "var(--bad)") : "var(--txt)"}">${r1(cur)}</b><br><small style="color:${diff ? (easier ? "var(--good)" : "var(--bad)") : "var(--muted)"}">${diff ? (easier ? "más fácil" : "más difícil") : "sin cambio"}</small></span>${res}</div>`;
      }).join("");
      return rows || '<div class="nf-note" style="text-align:left">DraftKings todavía no publica sus props.</div>';
    };
    const pmT = st.pmT && [g.home, g.away].includes(st.pmT) ? st.pmT : g.away;
    const tSeg = `<div class="nf-seg two" role="group" aria-label="Equipo">${[g.away, g.home].map((a) => `<button data-pmt="${a}" aria-pressed="${a === pmT}">${crest(a, "s")}${e(tShort(a))}</button>`).join("")}</div>`;
    return sideSeg + `<section class="nf-card"><div class="nf-h"><b>Mejores jugadores probables</b><small>DraftKings</small></div>${tSeg}${block(pmT)}
      <div class="nf-note" style="text-align:left">Verde = la línea se movió a favor de ${side === "o" ? "Más" : "Menos"}; rojo = en contra.</div></section>`;
  }

  // ---------------------------------------------------------------- eventos
  function bind(el) {
    const rr = (keep) => { const y = window.scrollY; render(); if (keep) window.scrollTo(0, y); };
    el.querySelectorAll("[data-nt]").forEach((b) => b.onclick = () => { st.tab = b.dataset.nt; st.pid = null; rr(); if (st.tab === "live") tick(); });
    const gs = $("#nfG", el); if (gs) gs.onchange = () => { st.gid = gs.value; st.manual = true; st.more = false; st.qres = null; st.seed = 0; st.odds = {}; rr(true); if (st.tab === "live") { live.sumT = 0; tick(); } };
    el.querySelectorAll("[data-sec]").forEach((b) => b.onclick = () => { st.sec = b.dataset.sec; st.more = false; rr(true); });
    el.querySelectorAll("[data-inj]").forEach((b) => b.onclick = () => { st.injT = b.dataset.inj; st.more = false; rr(true); });
    el.querySelectorAll("[data-lu]").forEach((b) => b.onclick = () => { st.luT = b.dataset.lu; rr(true); });
    el.querySelectorAll("[data-lug]").forEach((b) => b.onclick = () => { st.luG = b.dataset.lug; rr(true); });
    el.querySelectorAll("[data-more]").forEach((b) => b.onclick = () => { st.more = b.dataset.more; rr(true); });
    el.querySelectorAll("[data-ok]").forEach((b) => b.onclick = () => { st.oKind = b.dataset.ok; st.oSide = null; st.more = false; rr(true); });
    el.querySelectorAll("[data-os]").forEach((b) => b.onclick = () => { st.oSide = b.dataset.os; rr(true); });
    el.querySelectorAll("[data-book]").forEach((b) => b.onclick = () => { st.book = b.dataset.book; rr(true); });
    el.querySelectorAll("[data-ob]").forEach((b) => b.onclick = () => { st.oBook = b.dataset.ob; rr(true); });
    el.querySelectorAll("[data-lvp]").forEach((b) => b.onclick = () => { st.lvp = String(st.lvp) === b.dataset.lvp ? null : b.dataset.lvp; rr(true); });
    el.querySelectorAll("[data-lpk]").forEach((sl) => sl.onchange = () => { st.lpk[sl.dataset.lpk] = sl.value; st.lvp = sl.dataset.lpk; sl.blur(); rr(true); });
    el.querySelectorAll("[data-tlopen]").forEach((b) => b.onclick = () => { st.lvp = b.dataset.tlopen; st.tl = b.dataset.tlopen; rr(true); const t = el.querySelector(".nf-tl"); if (t) t.scrollIntoView({ block: "center" }); });
    el.querySelectorAll("[data-tlclose]").forEach((b) => b.onclick = () => { st.tl = null; rr(true); });
    const tlBox = el.querySelector(".nf-tl");
    if (tlBox && live.tlCtx) {
      const key = tlBox.dataset.tlkey, v = st.tlv[key], r = live.tlCtx.pr.find((x) => x.p.id + "|" + x.k === key);
      const upd = () => { if (!r) return; const R0 = live.tlCtx.tlCalc(r, v); tlBox.querySelector("#nfTlRes").innerHTML = R0.html; tlBox.querySelector("[data-tladd]").disabled = R0.q == null; };
      tlBox.querySelectorAll("[data-tlside]").forEach((b) => b.onclick = () => { v.side = b.dataset.tlside; rr(true); });
      const iL = tlBox.querySelector("#nfTlL"), iC = tlBox.querySelector("#nfTlC");
      iL.oninput = () => { v.L = iL.value; upd(); }; iC.oninput = () => { v.C = iC.value; upd(); };
      iL.onblur = iC.onblur = () => setTimeout(() => { if (!typing()) rr(true); }, 50);
      tlBox.querySelector("[data-tladd]").onclick = () => {
        const R0 = r && live.tlCtx.tlCalc(r, v); if (!R0 || R0.q == null) return;
        const tk = loadTk(); tk.push({ id: "t" + Date.now(), saved: Date.now(), odds: isFinite(R0.C) && R0.C > 1 ? R0.C : 1.87, live: true,
          legs: [{ pid: r.p.id, n: r.p.n, k: r.k, line: R0.L, over: v.side !== "u", gid: st.gid || (D.games.find((x) => [x.home, x.away].includes(r.p.t)) || {}).id }] });
        saveTk(tk); tkCount(); st.tlAdded = key + "|" + v.L + "|" + v.side; const b = tlBox.querySelector("[data-tladd]"); b.textContent = "✓ Agregado a Mis boletos"; b.disabled = true;
      };
    }
    el.querySelectorAll("[data-pmt]").forEach((b) => b.onclick = () => { st.pmT = b.dataset.pmt; rr(true); });
    el.querySelectorAll("[data-top]").forEach((b) => b.onclick = () => { st.topT = b.dataset.top; rr(true); });
    const pt = $("#nfPT", el); if (pt) pt.onchange = () => { st.pT = pt.value; st.more = false; rr(true); };
    const lt = $("#nfLT", el); if (lt) lt.onchange = () => { st.lT = lt.value; rr(true); };
    const q = $("#nfQ", el), qb = $("#nfQb", el);
    const doSearch = () => { st.q = q.value.trim(); const s = norm(st.q); st.qres = s.length < 2 ? [] : D.players.filter((p) => norm(p.n).includes(s)).slice(0, 8); rr(true); };
    if (qb) qb.onclick = doSearch;
    if (q) q.onkeydown = (ev) => { if (ev.key === "Enter") { q.blur(); doSearch(); } };
    const qx = $("#nfQx", el); if (qx) qx.onclick = () => { st.qres = null; st.q = ""; rr(true); };
    el.querySelectorAll("[data-pid]").forEach((b) => b.onclick = () => { st.pid = b.dataset.pid; st.stat = b.dataset.k || null; st.line = null; window.scrollTo(0, 0); render(); });
    const back = $("#nfBack", el); if (back) back.onclick = () => { st.pid = null; st.line = null; render(); };
    el.querySelectorAll("[data-stat]").forEach((b) => b.onclick = () => { st.stat = b.dataset.stat; st.line = null; rr(true); });
    const n = $("#nfN", el); if (n) n.onchange = () => { st.n = +n.value; rr(true); };
    el.querySelectorAll("[data-ln]").forEach((b) => b.onclick = () => { st.line = Math.max(0.5, (st.line || 0) + +b.dataset.ln); rr(true); });
    const li = $("#nfLine", el); if (li) li.onchange = () => { const v = parseFloat(li.value.replace(",", ".")); if (isFinite(v)) st.line = v; rr(true); };
    const why = $("#nfWhy", el); if (why) why.onclick = () => { const t = $("#nfWhyT", el); t.hidden = !t.hidden; };
    const add = $("#nfAdd", el); if (add) add.onclick = () => {
      const p = D.byId.get(String(st.pid)); const ev = propEval(p, st.stat, st.line); if (!ev) return;
      const g = D.games.find((x) => x.home === p.t || x.away === p.t);
      const tk = loadTk(); tk.push({ id: "t" + Date.now(), saved: Date.now(), odds: 1.87, legs: [{ pid: p.id, n: p.n, k: st.stat, line: st.line, over: ev.pOver >= 0.5, gid: g && g.id }] }); saveTk(tk);
      add.textContent = "✓ Guardado en Mis boletos NFL";
    };
    const nl = $("#nfNL", el); if (nl) nl.onchange = () => { st.nLegs = +nl.value; rr(true); };
    const lg = $("#nfLegs", el); if (lg) lg.onclick = () => { st.legsOpen = !st.legsOpen; rr(true); };
    el.querySelectorAll("[data-odd]").forEach((i) => i.onchange = () => { st.odds[i.dataset.odd] = i.value.replace(",", "."); rr(true); });
    el.querySelectorAll("[data-nbm]").forEach((b) => b.onclick = () => { st.bMode = b.dataset.nbm; st.bDay = null; st.calM = null; rr(true); });
    el.querySelectorAll("[data-nbday]").forEach((b) => b.onclick = () => { st.bDay = +b.dataset.nbday; rr(true); });
    const cm = (d) => { const base = st.calM || Math.floor((st.bDay || dayKey(Date.now())) / 100); let y = Math.floor(base / 100), m = base % 100 + d; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } st.calM = y * 100 + m; rr(true); };
    const cp = $("#nfCalP", el), cn = $("#nfCalN", el); if (cp) cp.onclick = () => cm(-1); if (cn) cn.onclick = () => cm(1);
    el.querySelectorAll("[data-ndel]").forEach((b) => b.onclick = () => {
      if (!confirm("¿Borrar este boleto?")) return;
      const id = b.dataset.ndel; saveTk(loadTk().filter((t, i) => (t.id || "t" + t.saved + "_" + i) !== id)); rr(true); tkCount();
    });
    const gen = $("#nfGen", el); if (gen) gen.onclick = () => { st.seed++; rr(true); };
    const sv = $("#nfSave", el); if (sv) sv.onclick = () => {
      const g = game(); const legs = piaLegs(g); if (!legs.length) return;
      const odd = (r) => parseFloat(st.odds[r.p.id + r.k]) || 1.87;
      const tk = loadTk(); tk.push({ id: "t" + Date.now(), saved: Date.now(), odds: legs.reduce((a, r) => a * odd(r), 1), legs: legs.map((r) => ({ pid: r.p.id, n: r.p.n, k: r.k, line: r.line, over: r.over, gid: g.id })) }); saveTk(tk);
      st.seed++; st.odds = {}; rr(true);
    };
  }

  function tkCount() { const n = $("#tkNNfl"); if (n) n.textContent = loadTk().filter((t) => !D || tkDay(t) === dayKey(Date.now())).length; }
  // ---------------------------------------------------------------- arranque
  function init() {
    const tb = $("#tkBtnNfl"); if (tb) tb.addEventListener("click", () => { st.tab = "ia"; st.sec = "pia"; st.pid = null; st.bMode = "hoy"; render(); const b = $("#nfBoletos"); if (b) b.scrollIntoView({ behavior: "smooth", block: "start" }); });
    const sw = $("#lgSw"); if (!sw || !$("#nflView")) return;
    sw.querySelectorAll("[data-lg]").forEach((b) => b.addEventListener("click", () => setLg(b.dataset.lg)));
    setLg(getLg());
  }
  window.PRNFL = { setLg, state: st, live, get data() { return D; } };
  init();
})();
