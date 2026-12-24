"""Kalshi (mercado de predicción, API pública y gratis): ganador, hándicap, total, cuartos y props NBA.

Se consulta con calma (una petición cada ~1.2 s) y cada ~5 min como mucho; si Kalshi responde
"demasiadas peticiones" (429) se detiene y se conserva lo anterior.
"""
import json
import re
import time
import unicodedata
import urllib.error
import urllib.request

API = "https://api.elections.kalshi.com/trade-api/v2"
GAME = {"win": "KXNBAGAME", "spread": "KXNBASPREAD", "total": "KXNBATOTAL"}
QTR = {f"q{i}t": f"KXNBA{i}QTOTAL" for i in range(1, 5)} | {f"q{i}s": f"KXNBA{i}QSPREAD" for i in range(1, 5)}
PROPS = {"PTS": "KXNBAPTS", "REB": "KXNBAREB", "AST": "KXNBAAST", "FG3M": "KXNBA3PT", "PRA": "KXNBAPRA"}
GAP = 1.2
MAX_SPREAD = 0.08        # compra/venta más separadas que 8 centavos = precio poco fiable


class Blocked(Exception):
    pass


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "props-nba (github.com/ed7-ux/Props-NBA)", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise Blocked() from e
        raise


def _markets(series):
    out, cursor = [], ""
    for _ in range(4):
        d = _get(f"{API}/markets?series_ticker={series}&status=open&limit=1000" + (f"&cursor={cursor}" if cursor else ""))
        out += d.get("markets", [])
        cursor = d.get("cursor") or ""
        if not cursor:
            break
        time.sleep(GAP)
    return out


def _mid(m):
    try:
        b, a = float(m.get("yes_bid_dollars") or 0), float(m.get("yes_ask_dollars") or 0)
    except (TypeError, ValueError):
        return None
    if a <= 0 or b <= 0 or a - b > MAX_SPREAD:
        return None
    return round((a + b) / 2, 3)


def _vol(m):
    try:
        return round(float(m.get("volume_fp") or 0))
    except (TypeError, ValueError):
        return 0


def _norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z ]", " ", s)
    return " ".join(w for w in s.split() if w not in ("jr", "sr", "ii", "iii", "iv"))


def _game_key(event_ticker):
    """KXNBAGAME-26DEC21CHIMIA -> 'CHIMIA' (visitante + local)."""
    tail = event_ticker.split("-")[-1]
    return tail[7:] if len(tail) > 7 else None


def fetch(games, players, log=print, only_game=False, only_props=False):
    """games: [{id, home, away, utc}] que aún no empiezan. players: [{id, n, t}]. Devuelve {gid: {...}}."""
    by_key = {(g["away"] + g["home"]): g for g in games}
    out = {g["id"]: {} for g in games}
    if not games:
        return out
    names = {}
    for p in players:
        names.setdefault(p["t"], {})[_norm(p["n"])] = p["id"]

    def ev_game(m):
        return by_key.get(_game_key(m.get("event_ticker", "")) or "")

    first = True
    if only_props:          # en vivo: solo las props de los jugadores (5 consultas)
        kinds = [("prop_" + k, v) for k, v in PROPS.items()]
    else:
        kinds = list(GAME.items()) if only_game else list(GAME.items()) + list(QTR.items()) + [("prop_" + k, v) for k, v in PROPS.items()]
    for kind, series in kinds:
        if not first:
            time.sleep(GAP)
        first = False
        ms = _markets(series)
        for m in ms:
            g = ev_game(m)
            if not g:
                continue
            mid = _mid(m)
            if mid is None:
                continue
            e = out[g["id"]]
            tick = m.get("ticker", "")
            team = re.sub(r"[0-9.]+$", "", tick.split("-")[-1])
            strike = m.get("floor_strike")
            if kind == "win":
                e.setdefault("win", {})[team] = mid
            elif kind in ("spread",) or kind.endswith("s") and kind.startswith("q"):
                if strike is not None and team in (g["home"], g["away"]):
                    e.setdefault(kind, []).append([team, float(strike), mid] + ([_vol(m)] if only_game else []))
            elif kind == "total" or (kind.startswith("q") and kind.endswith("t")):
                if strike is not None:
                    e.setdefault(kind, []).append([float(strike), mid] + ([_vol(m)] if only_game else []))
            elif kind.startswith("prop_"):
                st = kind[5:]
                sub = m.get("yes_sub_title") or ""
                mt = re.match(r"(.+?):\s*(\d+)\+", sub)
                if not mt:
                    continue
                nm, thr = _norm(mt.group(1)), int(mt.group(2))
                pid = names.get(g["home"], {}).get(nm) or names.get(g["away"], {}).get(nm)
                if not pid:
                    continue
                e.setdefault("props", {}).setdefault(str(pid), {}).setdefault(st, []).append([thr - 0.5, mid, _vol(m)])
    for e in out.values():
        for k, v in e.items():
            if isinstance(v, list):
                v.sort(key=lambda x: (x[0], x[1]) if isinstance(x[0], str) else x[0])
        for p in (e.get("props") or {}).values():
            for v in p.values():
                v.sort()
    n = sum(1 for e in out.values() if e.get("win"))
    if only_props:
        log(f"   Kalshi props en vivo: {sum(len(e.get('props') or {}) for e in out.values())} jugadores")
        return out
    if only_game:
        log(f"   Kalshi en vivo: {n} partidos con líneas")
        return out
    log(f"   Kalshi: {n} partidos con ganador, {sum(len(e.get('props') or {}) for e in out.values())} jugadores con props")
    return out
