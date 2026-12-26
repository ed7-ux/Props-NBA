"""Modelo NFL de Pick&Roll (antes del partido).

Fórmula medida con 2015-2025 y probada en 2026 (partidos que no vio):
  - base: línea de DraftKings/mercado + rating de puntos + cambio de QB titular
          + descanso + partido divisional + clima (viento y frío)
  - + viento fuerte (> 15 mph)                 -> mejora Más/Menos
  - + reajuste automático cada semana          -> mejora Más/Menos
  - + números clave 3 y 7 en los % de hándicap -> % correctos (curva real, no normal)
Datos: nflverse (GitHub), gratis.
"""
import io, json, math, sys, urllib.request
import numpy as np, pandas as pd

GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
# Diferencia: probado 2019-2026 semana a semana, nada le gana a la línea de DraftKings (rating propio, cambio de QB,
# descanso, viaje, bye, divisional… todo empeoraba). Se usa la línea y los números clave (3, 7) para los %.
FM = ["spread_line"]
# Total: lo que sí le suma a la línea (2019-2026): rating de ataque/defensa, cambio de QB, viento y partidos de noche.
FT = ["total_line", "s_t", "qbs", "wind", "wind15", "prime"]
SHARES = np.array([0.19, 0.31, 0.20, 0.30])   # reparto normal de puntos por cuarto en la NFL


def load_games(path=None):
    if path:
        return pd.read_csv(path, low_memory=False)
    with urllib.request.urlopen(GAMES_URL, timeout=60) as r:
        return pd.read_csv(io.BytesIO(r.read()), low_memory=False)


def features(g):
    g = g[g.season >= 2012].copy()
    g = g.sort_values(["gameday", "gametime"]).reset_index(drop=True)
    LG, K, HFA = 22.0, 0.12, 1.5
    off, dfn, last, hist = {}, {}, {}, {}
    sm, stt, qh, qa = [], [], [], []

    def qb_change(team, qb):
        h = hist.get(team, [])[-4:]
        if not h or pd.isna(qb):
            return 0.0
        return float(qb != max(reversed(h), key=h.count))   # si dos QB empatan, cuenta el más reciente (antes salía al azar)

    for r in g.itertuples():
        h, a, s = r.home_team, r.away_team, r.season
        for t in (h, a):
            if t not in off:
                off[t] = dfn[t] = 0.0; last[t] = s
            if last[t] != s:
                off[t] *= 0.6; dfn[t] *= 0.6; last[t] = s
        hp = LG + off[h] - dfn[a] + HFA / 2; ap = LG + off[a] - dfn[h] - HFA / 2
        sm.append(hp - ap); stt.append(hp + ap)
        qh.append(qb_change(h, r.home_qb_id)); qa.append(qb_change(a, r.away_qb_id))
        hist.setdefault(h, []).append(r.home_qb_id); hist.setdefault(a, []).append(r.away_qb_id)
        if not pd.isna(r.home_score):
            eh = r.home_score - hp; ea = r.away_score - ap
            off[h] += K * eh; dfn[a] -= K * eh; off[a] += K * ea; dfn[h] -= K * ea
    g["s_m"], g["s_t"] = sm, stt
    g["qbd"] = np.array(qa) - np.array(qh); g["qbs"] = np.array(qa) + np.array(qh)
    g["rest"] = (g.home_rest - g.away_rest).clip(-7, 7).fillna(0)
    outdoor = ~g.roof.isin(["dome", "closed"])
    w = g.wind.fillna(g.wind.median())
    g["wind"] = np.where(outdoor, w, 0)
    g["wind15"] = np.where(outdoor, (w - 15).clip(lower=0), 0)
    g["cold"] = np.where(outdoor, (40 - g.temp.fillna(55)).clip(lower=0), 0)
    g["div"] = g.div_game.fillna(0)
    # Partidos de noche (jueves/domingo/lunes, 7 pm ET o más): históricamente salen más bajos que la línea
    g["prime"] = (g.gametime.astype(str) >= "19:00").astype(float)
    g["M"] = g.home_score - g.away_score; g["T"] = g.home_score + g.away_score
    return g


def _fit(X, y):
    return np.linalg.lstsq(np.c_[np.ones(len(X)), X], y, rcond=None)[0]


def _pred(c, X):
    return np.c_[np.ones(len(X)), X] @ c


def fit_until(g, season, week):
    """Reajuste semanal: usa todo lo jugado desde 2015 hasta la semana anterior."""
    d = g[(g.season >= 2015) & g.M.notna() & g.spread_line.notna() & g.total_line.notna()]
    d = d[(d.season < season) | ((d.season == season) & (d.week < week))]
    return _fit(d[FM].values, d.M.values), _fit(d[FT].values, d["T"].values), d


def cover_prob(hist, pm, x, bw=1.5):
    """P(local gana por más de x) con la curva REAL de la NFL (números clave 3 y 7).
    Toma partidos históricos con diferencia esperada parecida y mira cómo terminaron."""
    w = np.exp(-0.5 * ((hist.pm.values - pm) / bw) ** 2)
    m = hist.M.values - hist.pm.values + pm           # recentrado en nuestra diferencia esperada
    m = np.round(m)
    win = (w * (m > x)).sum(); push = (w * (m == x)).sum()
    return float(win / max(w.sum() - push, 1e-9))


def predict_week(g, season, week):
    cm, ct, hist = fit_until(g, season, week)
    hist = hist.assign(pm=_pred(cm, hist[FM].values))
    d = g[(g.season == season) & (g.week == week)].copy()
    d["pm"] = _pred(cm, d[FM].fillna(0).values); d["pt"] = _pred(ct, d[FT].fillna(0).values)
    out = []
    for r in d.itertuples():
        ph = (r.pt + r.pm) / 2; pa = (r.pt - r.pm) / 2
        out.append({
            "id": r.game_id, "home": r.home_team, "away": r.away_team,
            "pts": [round(ph, 1), round(pa, 1)],
            "q_home": [round(x, 1) for x in ph * SHARES], "q_away": [round(x, 1) for x in pa * SHARES],
            "pWinHome": round(cover_prob(hist, r.pm, 0), 3),
            "spreadHome": -r.spread_line,   # hándicap del local como en DraftKings (−3 = local favorito)
            "pCoverHome": round(cover_prob(hist, r.pm, r.spread_line), 3) if not pd.isna(r.spread_line) else None,
            "total": r.total_line, "expTotal": round(r.pt, 1),
        })
    return out


if __name__ == "__main__":
    g = features(load_games(sys.argv[1] if len(sys.argv) > 1 else None))
    s = int(g[g.home_score.notna()].season.max())
    wk = int(g[(g.season == s) & g.home_score.isna()].week.min())
    print(json.dumps({"season": s, "week": wk, "games": predict_week(g, s, wk)}, ensure_ascii=False, indent=1))
