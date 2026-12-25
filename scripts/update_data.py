"""
Props NBA - actualizador de datos
=================================
Descarga las estadísticas de la NBA (gratis, sin API key) de la API pública
de ESPN y las guarda en data/nba.json, que es el archivo que lee la app.
(Con --nba usa el CDN de NBA.com, que funciona desde casa pero no desde GitHub.)

Uso:
    python scripts/update_data.py          -> datos reales de NBA.com
    python scripts/update_data.py --demo   -> datos inventados (para probar la app sin internet)

Qué descarga:
  * Todos los partidos de cada jugador de la temporada actual.
  * Los de la temporada pasada (solo se usan para los enfrentamientos H2H).
  * Rating defensivo, ofensivo y ritmo de cada equipo (calculados de los box scores).
  * Cuánto permite cada equipo a bases (G), aleros (F) y pivots (C).
  * Los partidos de hoy.
"""

import json
import os
import random
import sys
import time
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_FILE = os.path.join(ROOT, "data", "nba.json")

# Orden de las estadísticas guardadas por partido (la app usa este mismo orden)
STATS = ["PTS", "REB", "AST", "FG3M", "STL", "BLK"]
POS_GROUPS = ["G", "F", "C"]


# --------------------------------------------------------------------------
# Utilidades
# --------------------------------------------------------------------------
def season_string(d):
    """Temporada NBA para una fecha: diciembre 2026 -> '2026-27'."""
    y = d.year if d.month >= 8 else d.year - 1
    return f"{y}-{str(y + 1)[2:]}"


def log(msg):
    print(msg, flush=True)


def retry(fn, tries=4, wait=6):
    """NBA.com a veces tarda o corta; reintenta unas veces antes de rendirse."""
    last = None
    for i in range(tries):
        try:
            return fn()
        except Exception as e:  # noqa: BLE001
            last = e
            log(f"   intento {i + 1} falló: {e.__class__.__name__}; reintento en {wait}s")
            time.sleep(wait)
    raise last


def rows_from(endpoint, index=0):
    """Convierte un resultSet de nba_api en lista de diccionarios (sin pandas)."""
    data = endpoint.get_dict()
    rs = data.get("resultSets") or data.get("resultSet")
    if isinstance(rs, dict):
        rs = [rs]
    head = rs[index]["headers"]
    return [dict(zip(head, r)) for r in rs[index]["rowSet"]]


def pos_group(position):
    """'G-F' -> 'G', 'C-F' -> 'C', vacío -> 'F'."""
    p = (position or "").strip().upper()
    return p[0] if p and p[0] in POS_GROUPS else "F"


def ymd(s):
    """'2026-12-17' o '2026-12-17T00:00:00' -> 20261217"""
    return int(str(s)[:10].replace("-", ""))


# --------------------------------------------------------------------------
# Fuente REAL: CDN público de NBA.com (marcadores y box scores de nba.com)
# stats.nba.com bloquea a servidores como GitHub; el CDN normalmente no.
# Los box scores se guardan en data/cache/ para no descargarlos dos veces.
# --------------------------------------------------------------------------
CDN = "https://cdn.nba.com/static/json"
CACHE_DIR = os.path.join(ROOT, "data", "cache")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://www.nba.com/",
    "Origin": "https://www.nba.com",
}
POS_MAP = {"PG": "G", "SG": "G", "G": "G", "SF": "F", "PF": "F", "F": "F", "C": "C"}


def et_today():
    """Fecha de hoy en hora del Este (EE. UU.), aproximada sin depender de tzdata."""
    return (datetime.now(timezone.utc) - timedelta(hours=5)).date()


def parse_min(m):
    """'PT34M12.00S' -> 34.2"""
    m = str(m or "")
    if not m.startswith("PT"):
        try:
            return round(float(m), 1)
        except ValueError:
            return 0.0
    mins = secs = 0.0
    body = m[2:]
    if "M" in body:
        a, body = body.split("M", 1)
        mins = float(a or 0)
    if "S" in body:
        secs = float(body.replace("S", "") or 0)
    return round(mins + secs / 60, 1)


class CdnSource:
    WORKERS = 8

    def __init__(self):
        try:
            import requests
        except ImportError:
            log("Falta la librería requests. Instálala con:  pip install requests")
            sys.exit(1)
        self.http = requests.Session()
        self.http.headers.update(HEADERS)
        self.schedule = self._get(f"{CDN}/staticData/scheduleLeagueV2.json")["leagueSchedule"]
        self.season_now = self.schedule.get("seasonYear") or season_string(et_today())
        self._games = []          # partidos de temporada regular de la temporada actual
        self._teams = {}
        for d in self.schedule.get("gameDates", []):
            for g in d.get("games", []):
                gid = str(g.get("gameId", ""))
                if not gid.startswith("002"):
                    continue  # solo temporada regular
                self._games.append(g)
                for side in ("homeTeam", "awayTeam"):
                    t = g.get(side) or {}
                    tri = t.get("teamTricode")
                    if tri and t.get("teamId"):
                        self._teams[tri] = {"id": t["teamId"], "abbr": tri,
                                            "name": f"{t.get('teamCity', '')} {t.get('teamName', '')}".strip(),
                                            "short": t.get("teamName") or tri}
        self._box = {}

    # ---------- HTTP ----------
    def _get(self, url, tries=3):
        last = None
        for i in range(tries):
            try:
                r = self.http.get(url, timeout=25)
                if r.status_code in (403, 404):
                    return None
                r.raise_for_status()
                return r.json()
            except Exception as e:  # noqa: BLE001
                last = e
                time.sleep(2 + i * 3)
        raise last

    # ---------- caché ----------
    def _cache_path(self, season):
        return os.path.join(CACHE_DIR, f"box_{season}.json")

    def _load_cache(self, season):
        try:
            with open(self._cache_path(season), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {"games": {}, "missing": []}

    def _save_cache(self, season, cache):
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(self._cache_path(season), "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))

    # ---------- box score ----------
    def _fetch_box(self, gid):
        data = self._get(f"{CDN}/liveData/boxscore/boxscore_{gid}.json")
        if data is None:
            return gid, None
        g = data.get("game") or {}
        if g.get("gameStatus") not in (3, "3"):
            return gid, "notfinal"
        date_s = str(g.get("gameEt") or g.get("gameTimeUTC") or "")[:10]
        out = {"date": date_s, "home": g["homeTeam"]["teamTricode"], "away": g["awayTeam"]["teamTricode"],
               "teams": {}, "players": []}
        for side in ("homeTeam", "awayTeam"):
            t = g[side]
            ts = t.get("statistics") or {}
            out["teams"][t["teamTricode"]] = {
                "pts": ts.get("points", t.get("score", 0)) or 0,
                "fga": ts.get("fieldGoalsAttempted", 0) or 0,
                "oreb": ts.get("reboundsOffensive", 0) or 0,
                "tov": ts.get("turnoversTotal", ts.get("turnovers", 0)) or 0,
                "fta": ts.get("freeThrowsAttempted", 0) or 0,
            }
            for p in t.get("players", []):
                st = p.get("statistics") or {}
                mins = parse_min(st.get("minutes") or st.get("minutesCalculated"))
                if str(p.get("played", "1")) != "1" or mins <= 0:
                    continue
                name = p.get("name") or f"{p.get('firstName', '')} {p.get('familyName', '')}".strip()
                out["players"].append([
                    p.get("personId"), name, t["teamTricode"], POS_MAP.get(str(p.get("position") or "").upper(), ""),
                    mins, st.get("points", 0) or 0, st.get("reboundsTotal", 0) or 0, st.get("assists", 0) or 0,
                    st.get("threePointersMade", 0) or 0, st.get("steals", 0) or 0, st.get("blocks", 0) or 0,
                ])
        return gid, out

    def _download(self, season, ids, cache, label):
        from concurrent.futures import ThreadPoolExecutor
        todo = [i for i in ids if i not in cache["games"] and i not in cache["missing"]]
        log(f"   {label}: {len(cache['games'])} en caché, {len(todo)} por descargar")
        done = 0
        with ThreadPoolExecutor(self.WORKERS) as ex:
            for gid, box in ex.map(self._safe_fetch, todo):
                if box is None:
                    cache["missing"].append(gid)
                elif box not in ("notfinal", "error"):
                    cache["games"][gid] = box
                done += 1
                if done % 200 == 0:
                    log(f"   …{done}/{len(todo)}")
                    self._save_cache(season, cache)
        self._save_cache(season, cache)

    def _safe_fetch(self, gid):
        try:
            return self._fetch_box(gid)
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudo {gid}: {e.__class__.__name__}")
            return gid, "error"

    def _season_box(self, season):
        if season in self._box:
            return self._box[season]
        cache = self._load_cache(season)
        if season == self.season_now:
            ids = [str(g["gameId"]) for g in self._games if g.get("gameStatus") in (3, "3")]
            self._download(season, ids, cache, f"temporada {season}")
        else:
            # Temporada pasada: los ids siguen el patrón 002YY00001 … 002YY01230
            yy = season[2:4]
            ids = [f"002{yy}{n:05d}" for n in range(1, 1231)]
            if not cache["games"] and not cache.get("checked"):
                probe = [self._safe_fetch(i) for i in ids[:3]]
                if all(b in (None, "error") for _, b in probe):
                    log("   la temporada pasada no está disponible en el CDN; el H2H usará solo esta temporada")
                    cache["checked"] = et_today().isoformat()
                    self._save_cache(season, cache)
                    self._box[season] = cache
                    return cache
            if not cache.get("checked"):
                self._download(season, ids, cache, f"temporada {season}")
        self._box[season] = cache
        return cache

    # ---------- interfaz usada por build() ----------
    def teams(self):
        return list(self._teams.values())

    def game_logs(self, season):
        cache = self._season_box(season)
        rows = []
        for gid, g in cache["games"].items():
            for pid, name, team, pos, mins, pts, reb, ast, fg3, stl, blk in g["players"]:
                opp = g["away"] if team == g["home"] else g["home"]
                rows.append({
                    "PLAYER_ID": pid, "PLAYER_NAME": name, "TEAM_ABBREVIATION": team,
                    "GAME_ID": gid, "GAME_DATE": g["date"],
                    "MATCHUP": f"{team} vs. {opp}" if team == g["home"] else f"{team} @ {opp}",
                    "MIN": mins, "PTS": pts, "REB": reb, "AST": ast, "FG3M": fg3, "STL": stl, "BLK": blk,
                })
        return rows

    def positions(self, season):
        """Posición: la que más usó de titular; si nunca fue titular, se deduce por sus números."""
        votes, prof = {}, {}
        for s in (season,):
            for g in self._season_box(s)["games"].values():
                for pid, _, _, pos, mins, pts, reb, ast, *_ in g["players"]:
                    if pos:
                        votes.setdefault(pid, {}).setdefault(pos, 0)
                        votes[pid][pos] += 1
                    a = prof.setdefault(pid, [0.0, 0, 0])
                    a[0] += mins
                    a[1] += reb
                    a[2] += ast
        out = {}
        for pid, (mins, reb, ast) in prof.items():
            if pid in votes:
                out[pid] = max(votes[pid], key=votes[pid].get)
            elif mins > 0:
                rpm, apm = reb / mins, ast / mins
                out[pid] = "C" if rpm >= 0.27 and apm < 0.12 else "G" if apm >= 0.15 and rpm < 0.2 else "F"
        return out

    def team_ratings(self, season):
        acc = {}
        for g in self._season_box(season)["games"].values():
            if len(g["teams"]) != 2:
                continue
            (a, ta), (b, tb) = g["teams"].items()
            pa = ta.get("fga", 0) - ta.get("oreb", 0) + ta.get("tov", 0) + 0.44 * ta.get("fta", 0)
            pb = tb.get("fga", 0) - tb.get("oreb", 0) + tb.get("tov", 0) + 0.44 * tb.get("fta", 0)
            poss = (pa + pb) / 2
            if poss <= 0:
                continue
            for me, t, o in ((a, ta, tb), (b, tb, ta)):
                x = acc.setdefault(me, [0.0, 0.0, 0.0, 0])
                x[0] += t["pts"]
                x[1] += o["pts"]
                x[2] += poss
                x[3] += 1
        rows = []
        for abbr, (pf, pa_, poss, n) in acc.items():
            if poss <= 0:
                continue
            rows.append({"TEAM_ABBREVIATION": abbr,
                         "OFF_RATING": round(100 * pf / poss, 1),
                         "DEF_RATING": round(100 * pa_ / poss, 1),
                         "PACE": round(poss / n, 1)})
        return rows

    def today_games(self):
        """Los partidos de la próxima jornada que aún no termina."""
        today = et_today().isoformat()
        by_day = {}
        for g in self._games:
            day = str(g.get("gameDateEst") or g.get("gameDateTimeUTC") or "")[:10]
            if day >= today:
                by_day.setdefault(day, []).append(g)
        for day in sorted(by_day):
            games = by_day[day]
            if any(g.get("gameStatus") not in (3, "3") for g in games):
                return [{"home": g["homeTeam"]["teamTricode"], "away": g["awayTeam"]["teamTricode"],
                         "utc": g.get("gameDateTimeUTC"), "status": g.get("gameStatusText", "")}
                        for g in games if g.get("gameStatus") not in (3, "3")]
        return []


# --------------------------------------------------------------------------
# Fuente REAL por defecto: API pública de ESPN (responde desde GitHub;
# NBA.com bloquea a los servidores en la nube).
# --------------------------------------------------------------------------
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
ESPN_ABBR = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS", "PHO": "PHX", "BRK": "BKN"}


def abbr(a):
    a = (a or "").upper()
    return ESPN_ABBR.get(a, a)


class EspnSource(CdnSource):
    def __init__(self):
        try:
            import requests
        except ImportError:
            log("Falta la librería requests. Instálala con:  pip install requests")
            sys.exit(1)
        self.http = requests.Session()
        self.http.headers.update({"User-Agent": HEADERS["User-Agent"], "Accept": "application/json"})
        self.season_now = season_string(et_today())
        self._box = {}
        self._teams = {}
        self._events = {}

    def _list_events(self, season):
        """Partidos de temporada regular de una temporada: {id: evento}."""
        if season in self._events:
            return self._events[season]
        y = int(season[:4])
        start, end = date(y, 10, 1), min(date(y + 1, 6, 30), et_today() + timedelta(days=3))
        out = {}
        days = [start + timedelta(days=i) for i in range((end - start).days + 1)]

        def day_events(d):
            try:
                return (self._get(f"{ESPN}/scoreboard?dates={d:%Y%m%d}") or {}).get("events", [])
            except Exception as ex:  # noqa: BLE001
                log(f"   no se pudo leer el calendario del {d}: {ex.__class__.__name__}")
                return []
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(self.WORKERS) as ex:
            for evs in ex.map(day_events, days):
                for e in evs:
                    if (e.get("season") or {}).get("type") not in (2, "2"):
                        continue  # solo temporada regular
                    out[str(e["id"])] = e
                    for c in e["competitions"][0]["competitors"]:
                        t = c.get("team") or {}
                        a = abbr(t.get("abbreviation"))
                        if a and a not in self._teams:
                            self._teams[a] = {"id": t.get("id"), "abbr": a,
                                              "name": t.get("displayName") or a,
                                              "short": t.get("name") or t.get("shortDisplayName") or a}
        self._events[season] = out
        return out

    @staticmethod
    def _done(e):
        return bool(((e.get("status") or {}).get("type") or {}).get("completed"))

    def _fetch_box(self, gid):
        data = self._get(f"{ESPN}/summary?event={gid}")
        if data is None:
            return gid, None
        comp = (data.get("header") or {}).get("competitions", [{}])[0]
        if not ((comp.get("status") or {}).get("type") or {}).get("completed"):
            return gid, "notfinal"
        when = datetime.strptime(comp["date"][:16], "%Y-%m-%dT%H:%M") - timedelta(hours=5)
        out = {"date": when.date().isoformat(), "teams": {}, "players": []}
        for c in comp.get("competitors", []):
            a = abbr(c["team"]["abbreviation"])
            out["home" if c.get("homeAway") == "home" else "away"] = a
            out["teams"][a] = {"pts": int(float(c.get("score") or 0))}
            q = quarters(c)
            if q:
                out["teams"][a]["q"] = q
        for t in (data.get("boxscore") or {}).get("teams", []):
            a = abbr(t["team"]["abbreviation"])
            st = {x.get("name"): x.get("displayValue") for x in t.get("statistics", [])}
            fg = (st.get("fieldGoalsMade-fieldGoalsAttempted") or "0-0").split("-")
            ft = (st.get("freeThrowsMade-freeThrowsAttempted") or "0-0").split("-")
            num = lambda v: float(v) if v not in (None, "", "--") else 0.0  # noqa: E731
            out["teams"].setdefault(a, {"pts": 0}).update({
                "fga": num(fg[-1]), "fta": num(ft[-1]), "oreb": num(st.get("offensiveRebounds")),
                "tov": num(st.get("totalTurnovers") or st.get("turnovers")),
            })
        for side in (data.get("boxscore") or {}).get("players", []):
            a = abbr(side["team"]["abbreviation"])
            block = (side.get("statistics") or [{}])[0]
            labels = block.get("labels") or []
            idx = {k: i for i, k in enumerate(labels)}
            for ath in block.get("athletes", []):
                vals = ath.get("stats") or []
                if ath.get("didNotPlay") or not vals or "MIN" not in idx:
                    continue

                def g(k):
                    try:
                        return float(str(vals[idx[k]]).split("-")[0]) if k in idx else 0.0
                    except (ValueError, IndexError):
                        return 0.0
                mins = g("MIN")
                if mins <= 0:
                    continue
                three = str(vals[idx["3PT"]]).split("-")[0] if "3PT" in idx else "0"
                p = ath.get("athlete") or {}
                pos = POS_MAP.get(str((p.get("position") or {}).get("abbreviation") or "").upper()[:2].rstrip("-"), "")
                out["players"].append([int(p.get("id") or 0), p.get("displayName") or p.get("shortName") or "?", a, pos,
                                       round(mins, 1), int(g("PTS")), int(g("REB")), int(g("AST")),
                                       int(float(three or 0)), int(g("STL")), int(g("BLK"))])
        if "home" not in out or "away" not in out:
            return gid, "error"
        return gid, out

    def _season_box(self, season):
        if season in self._box:
            return self._box[season]
        cache = self._load_cache(season)
        if season != self.season_now and len(cache["games"]) >= 1200:
            self._box[season] = cache   # temporada pasada ya completa en caché
            return cache
        events = self._list_events(season)
        ids = [i for i, e in events.items() if self._done(e)]
        self._download(season, ids, cache, f"temporada {season}")
        self._box[season] = cache
        return cache

    def teams(self):
        self._list_events(self.season_now)
        return list(self._teams.values())

    def injuries(self):
        """Reporte de lesiones/suspensiones de ESPN (se actualiza varias veces al día)."""
        import re
        data = self._get(f"{ESPN}/injuries") or {}
        by_name = {t["name"]: a for a, t in self._teams.items()}
        out = []
        for team in data.get("injuries", []):
            team_abbr = by_name.get(team.get("displayName"))
            for i in team.get("injuries", []):
                ath = i.get("athlete") or {}
                pid = 0
                for l in ath.get("links", []):
                    m = re.search(r"/id/(\d+)", l.get("href", ""))
                    if m:
                        pid = int(m.group(1))
                        break
                short = i.get("shortComment") or ""
                # La parte del cuerpo va entre paréntesis: "Lillard (calf) won't play…"; se ignoran estadísticas tipo "(2-9 FG)"
                part = next((x for x in re.findall(r"\(([^)]+)\)", short) if not re.search(r"\d", x) and len(x) < 30), "")
                out.append({
                    "id": pid, "n": ath.get("displayName") or "", "t": team_abbr,
                    "s": i.get("status") or "", "d": i.get("date") or "",
                    "part": part,
                    "susp": "suspen" in (short + (i.get("longComment") or "")).lower(),
                    "c": short,
                })
        return out

    # Props de jugador con momios de DraftKings que publica ESPN (sin registro).
    PROP_MAIN = {"Total Points": "PTS", "Total Rebounds": "REB", "Total Assists": "AST",
                 "Total 3-Point Field Goals": "FG3M", "Total Points, Rebounds, and Assists": "PRA",
                 "Total Points and Rebounds": "PR", "Total Points + Rebounds": "PR", "Total Points, Rebounds": "PR"}
    PROP_ALT = {"Points Milestones": "PTS", "Rebounds Milestones": "REB", "Assists Milestones": "AST",
                "3-Point Field Goals Milestones": "FG3M", "Points + Assists + Rebounds Milestones": "PRA",
                "Steals + Blocks Milestones": "SB",
                "Points + Rebounds Milestones": "PR", "Points and Rebounds Milestones": "PR"}

    def player_odds(self, games):
        import re
        core = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{0}/competitions/{0}/odds"
        out, book = {}, None
        for g in games:
            gid = g.get("id")
            if not gid:
                continue
            try:
                provs = (self._get(core.format(gid)) or {}).get("items", [])
            except Exception:  # noqa: BLE001
                continue
            for pv in provs[:1]:
                pid_book = (pv.get("provider") or {}).get("id")
                book = (pv.get("provider") or {}).get("name") or book
                items, page = [], 1
                while page <= 5:
                    try:
                        j = self._get(f"{core.format(gid)}/{pid_book}/propBets?limit=1000&page={page}") or {}
                    except Exception:  # noqa: BLE001
                        break
                    items += j.get("items", [])
                    if page >= int(j.get("pageCount") or 1):
                        break
                    page += 1
                mains, alts = {}, {}
                for it in items:
                    tname = (it.get("type") or {}).get("name", "")
                    m = re.search(r"/athletes/(\d+)", (it.get("athlete") or {}).get("$ref", ""))
                    if not m or "Quarter" in tname or "Half" in tname:
                        continue
                    ath = int(m.group(1))
                    try:
                        dec = float(it["odds"]["decimal"]["value"])
                        tgt = float(((it.get("current") or {}).get("target") or {}).get("value"))
                    except (KeyError, TypeError, ValueError):
                        continue
                    if tname not in self.PROP_MAIN and tname not in self.PROP_ALT:
                        self._unk = getattr(self, "_unk", set()); self._unk.add(tname)
                    if tname in self.PROP_MAIN:
                        mains.setdefault((ath, self.PROP_MAIN[tname], tgt), []).append(dec)
                    elif tname in self.PROP_ALT:
                        alts.setdefault((ath, self.PROP_ALT[tname]), {})[tgt - 0.5] = dec   # "15+" = más de 14.5
                for (ath, k), lad in alts.items():
                    out.setdefault(ath, {}).setdefault(k, {})["alt"] = sorted([[ln, o] for ln, o in lad.items()])
                for (ath, k, line), prices in mains.items():
                    if len(prices) != 2:
                        continue
                    over, under = prices
                    # ESPN no siempre pone primero el MÁS: lo confirmamos con las líneas alternativas
                    # (son todas de MÁS), interpolando el momio esperado en esa línea.
                    lad = sorted(alts.get((ath, k), {}).items())
                    ref = None
                    for (l0, o0), (l1, o1) in zip(lad, lad[1:]):
                        if l0 <= line <= l1:
                            ref = o0 + (o1 - o0) * (line - l0) / (l1 - l0) if l1 > l0 else o0
                            break
                    if ref is None and lad:
                        ref = None if not (lad[0][0] <= line <= lad[-1][0]) else lad[0][1]
                    if ref is not None:
                        if abs(under - ref) < abs(over - ref):
                            over, under = under, over
                    elif over < under and line > 0:
                        pass  # sin referencia: se deja el orden de ESPN
                    out.setdefault(ath, {}).setdefault(k, {})["main"] = [line, over, under]
        return out, book

    # Titulares confirmados (la NBA los da ~30 min antes de cada partido)
    def starters(self, gid, teams):
        """{abreviatura: [ids de los 5 titulares]} si ESPN ya los publicó; si no, {}."""
        out, why = {}, []
        data = self._get(f"{ESPN}/summary?event={gid}") or {}
        # 1) box score (ESPN lo llena con la alineación antes del salto)
        for side in (data.get("boxscore") or {}).get("players", []):
            a = abbr((side.get("team") or {}).get("abbreviation"))
            ids = []
            for block in side.get("statistics") or []:
                for ath in block.get("athletes") or []:
                    if ath.get("starter"):
                        try:
                            ids.append(int((ath.get("athlete") or {}).get("id")))
                        except (TypeError, ValueError):
                            pass
            if len(ids) >= 5:
                out[a] = ids[:5]
        why.append(f"box={sorted(out)}")
        # 2) rosters del resumen
        if len(out) < 2:
            for r in data.get("rosters") or []:
                a = abbr((r.get("team") or {}).get("abbreviation"))
                ids = []
                for e in r.get("roster") or []:
                    if e.get("starter"):
                        try:
                            ids.append(int((e.get("athlete") or {}).get("id")))
                        except (TypeError, ValueError):
                            pass
                if len(ids) >= 5 and a not in out:
                    out[a] = ids[:5]
            why.append(f"rosters={len(data.get('rosters') or [])}")
        # 3) API "core": roster de cada equipo en el partido
        if len(out) < 2:
            core = f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{gid}/competitions/{gid}/competitors"
            comp = self._get(core) or {}
            for item in comp.get("items", []):
                ref = item.get("$ref")
                c = self._get(ref) if ref else item
                if not c:
                    continue
                tref = ((c.get("team") or {}).get("$ref") or "")
                tid = tref.rstrip("/").split("/")[-1].split("?")[0]
                a = next((x for x, t in self._teams.items() if t.get("id") and str(t.get("id")) == tid), None)
                if not a and tref:
                    a = abbr((self._get(tref) or {}).get("abbreviation")) or None
                ros = self._get(((c.get("roster") or {}).get("$ref") or f"{core}/{tid}/roster")) or {}
                ents = ros.get("entries") or ros.get("items") or []
                ids = []
                for e in ents:
                    if e.get("starter"):
                        try:
                            ids.append(int(e.get("playerId") or ((e.get("athlete") or {}).get("$ref") or "").rstrip("/").split("/")[-1].split("?")[0]))
                        except (TypeError, ValueError):
                            pass
                why.append(f"core {a or tid}: {len(ents)} jugadores, {len(ids)} titulares")
                if a and len(ids) >= 5 and a not in out:
                    out[a] = ids[:5]
        log(f"   {gid} {'/'.join(teams)}: " + "; ".join(why))
        return {k: v for k, v in out.items() if k in teams}

    # Líneas principales del partido (total, hándicap y ganador) que publica ESPN
    @staticmethod
    def _am(v):
        """Momio americano (o texto) a decimal."""
        try:
            x = float(str(v).replace("+", "").strip())
        except (TypeError, ValueError):
            return None
        if abs(x) < 100:
            return None
        return round(1 + x / 100, 3) if x > 0 else round(1 + 100 / abs(x), 3)

    @staticmethod
    def _num(v):
        try:
            return float(str(v).lower().replace("o", "").replace("u", "").replace("+", "").strip())
        except (TypeError, ValueError):
            return None

    def game_lines(self, games):
        core = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{0}/competitions/{0}/odds"
        n = 0
        for g in games:
            gid = g.get("id")
            if not gid:
                continue
            try:
                items = (self._get(core.format(gid)) or {}).get("items", [])
            except Exception:  # noqa: BLE001
                continue
            if not items:
                continue
            pv = items[0]
            ho, ao = pv.get("homeTeamOdds") or {}, pv.get("awayTeamOdds") or {}
            if n == 0:
                log(f"   casas: {len(items)} · campos: {sorted(pv.keys())}")
                log("   ejemplo de líneas: " + json.dumps({k: pv.get(k) for k in ("details", "overUnder", "spread", "overOdds", "underOdds")})
                    + " home=" + json.dumps({k: ho.get(k) for k in ("favorite", "moneyLine", "spreadOdds", "current")})[:700])
            cur = pv.get("current") or {}
            hc, ac = ho.get("current") or {}, ao.get("current") or {}
            pick = lambda *xs: next((x for x in xs if x is not None), None)  # noqa: E731
            total = pick(self._num(pv.get("overUnder")), self._num((cur.get("total") or {}).get("american")))
            over = pick(self._am(pv.get("overOdds")), self._am((cur.get("over") or {}).get("american")))
            under = pick(self._am(pv.get("underOdds")), self._am((cur.get("under") or {}).get("american")))
            hs = self._num((hc.get("pointSpread") or {}).get("american"))
            if hs is None and pv.get("details"):
                parts = str(pv["details"]).split()
                if len(parts) == 2 and self._num(parts[1]) is not None:
                    v = self._num(parts[1])
                    hs = v if abbr(parts[0]) == g.get("home") else -v
            if hs is None and pv.get("spread") is not None:
                hs = self._num(pv.get("spread"))
            line = {"book": (pv.get("provider") or {}).get("name"),
                    "total": total, "over": over, "under": under, "spreadHome": hs,
                    "spreadHomeOdds": pick(self._am(ho.get("spreadOdds")), self._am((hc.get("spread") or {}).get("american"))),
                    "spreadAwayOdds": pick(self._am(ao.get("spreadOdds")), self._am((ac.get("spread") or {}).get("american"))),
                    "mlHome": pick(self._am(ho.get("moneyLine")), self._am((hc.get("moneyLine") or {}).get("american"))),
                    "mlAway": pick(self._am(ao.get("moneyLine")), self._am((ac.get("moneyLine") or {}).get("american")))}
            if any(line[k] is not None for k in ("total", "spreadHome", "mlHome")):
                g["lines"] = line
                n += 1
        return n

    def today_games(self):
        """La próxima jornada que aún no termina. Empieza por la de ayer (hora del Este): los partidos
        de la noche terminan después de medianoche y no deben desaparecer antes de acabar."""
        for k in range(-1, 3):
            day = et_today() + timedelta(days=k)
            data = self._get(f"{ESPN}/scoreboard?dates={day:%Y%m%d}") or {}
            games, pending = [], 0
            for e in data.get("events", []):
                if (e.get("season") or {}).get("type") not in (2, "2"):
                    continue
                done = self._done(e)
                pending += 0 if done else 1
                cs = {c.get("homeAway"): abbr(c["team"]["abbreviation"]) for c in e["competitions"][0]["competitors"]}
                d = e.get("date", "")
                games.append({"id": str(e.get("id")), "home": cs.get("home"), "away": cs.get("away"),
                              "utc": d[:16] + ":00Z" if len(d) >= 16 else d,
                              "status": ((e.get("status") or {}).get("type") or {}).get("shortDetail", ""), "done": done})
            # La jornada sigue mientras quede algún partido por terminar; los ya terminados se quedan en la lista
            if pending:
                return games
        return []


# --------------------------------------------------------------------------
# Fuente DEMO (datos inventados con el mismo formato que NBA.com)
# --------------------------------------------------------------------------
DEMO_TEAMS = [
    ("ATL", "Atlanta Hawks", "Hawks"), ("BOS", "Boston Celtics", "Celtics"),
    ("BKN", "Brooklyn Nets", "Nets"), ("CHA", "Charlotte Hornets", "Hornets"),
    ("CHI", "Chicago Bulls", "Bulls"), ("CLE", "Cleveland Cavaliers", "Cavaliers"),
    ("DAL", "Dallas Mavericks", "Mavericks"), ("DEN", "Denver Nuggets", "Nuggets"),
    ("DET", "Detroit Pistons", "Pistons"), ("GSW", "Golden State Warriors", "Warriors"),
    ("HOU", "Houston Rockets", "Rockets"), ("IND", "Indiana Pacers", "Pacers"),
    ("LAC", "LA Clippers", "Clippers"), ("LAL", "Los Angeles Lakers", "Lakers"),
    ("MEM", "Memphis Grizzlies", "Grizzlies"), ("MIA", "Miami Heat", "Heat"),
    ("MIL", "Milwaukee Bucks", "Bucks"), ("MIN", "Minnesota Timberwolves", "Timberwolves"),
    ("NOP", "New Orleans Pelicans", "Pelicans"), ("NYK", "New York Knicks", "Knicks"),
    ("OKC", "Oklahoma City Thunder", "Thunder"), ("ORL", "Orlando Magic", "Magic"),
    ("PHI", "Philadelphia 76ers", "76ers"), ("PHX", "Phoenix Suns", "Suns"),
    ("POR", "Portland Trail Blazers", "Trail Blazers"), ("SAC", "Sacramento Kings", "Kings"),
    ("SAS", "San Antonio Spurs", "Spurs"), ("TOR", "Toronto Raptors", "Raptors"),
    ("UTA", "Utah Jazz", "Jazz"), ("WAS", "Washington Wizards", "Wizards"),
]
FIRST = ["Marcus", "Jalen", "Tyler", "Devin", "Andre", "Malik", "Chris", "Darius", "Isaiah", "Jordan",
         "Kevin", "Luka", "Miles", "Nate", "Oscar", "Paul", "Ray", "Sam", "Trey", "Victor"]
LAST = ["Hale", "Okafor", "Vance", "Brooks", "Carter", "Diaz", "Ellis", "Foster", "Grant", "Hayes",
        "Ingram", "Jones", "Knight", "Lopez", "Moore", "Nash", "Owens", "Price", "Reed", "Stone"]


class DemoSource:
    def __init__(self):
        self.rng = random.Random(7)
        r = self.rng
        self.t = [{"id": 1610612700 + i, "abbr": a, "name": n, "short": s} for i, (a, n, s) in enumerate(DEMO_TEAMS)]
        self.defq = {t["abbr"]: r.uniform(0.88, 1.12) for t in self.t}   # <1 = defiende bien
        self.offq = {t["abbr"]: r.uniform(0.9, 1.1) for t in self.t}
        self.pace = {t["abbr"]: r.uniform(96, 103) for t in self.t}
        self.players = []
        pid = 1000
        for t in self.t:
            for k in range(13):
                pid += 1
                pos = "G" if k in (0, 3, 6, 9) else "C" if k in (2, 7, 12) else "F"
                star = max(0.25, 1.15 - k * 0.08)
                self.players.append({
                    "id": pid, "team": t["abbr"], "pos": pos,
                    "name": f"{r.choice(FIRST)} {r.choice(LAST)}",
                    "min": max(8, 36 - k * 2.3 + r.uniform(-2, 2)),
                    "ppm": 0.42 * star + r.uniform(0.05, 0.25),
                    "rpm": (0.28 if pos == "C" else 0.17 if pos == "F" else 0.11) * r.uniform(0.8, 1.2),
                    "apm": (0.22 if pos == "G" else 0.09) * r.uniform(0.7, 1.4),
                    "tpm": (0.09 if pos != "C" else 0.02) * r.uniform(0.5, 1.6),
                })
        self._schedule = {}

    def teams(self):
        return self.t

    def _season_games(self, season, n_dates):
        if season in self._schedule:
            return self._schedule[season]
        r = random.Random(hash(season) & 0xFFFF)
        abbrs = [t["abbr"] for t in self.t]
        start = date(int(season[:4]), 10, 21)
        sched = []
        gid = 0
        for d in range(n_dates):
            day = start + timedelta(days=d)
            todays = abbrs[:]
            r.shuffle(todays)
            for i in range(0, r.choice([10, 12, 14, 16]), 2):
                gid += 1
                sched.append((f"{season[:4]}{gid:05d}", day, todays[i], todays[i + 1]))
        self._schedule[season] = sched
        return sched

    def game_logs(self, season):
        current = season_string(date.today()) == season
        n_dates = (date.today() - date(int(season[:4]), 10, 21)).days if current else 170
        sched = self._season_games(season, max(n_dates, 10))
        r = random.Random(season)
        rows = []
        for gid, day, home, away in sched:
            for team, opp, is_home in ((home, away, True), (away, home, False)):
                for p in [x for x in self.players if x["team"] == team]:
                    if r.random() < 0.08:
                        continue  # no jugó
                    m = max(4, r.gauss(p["min"], 4))
                    f = self.defq[opp] * (self.pace[opp] / 99.5) * (1.03 if is_home else 0.97)
                    rows.append({
                        "PLAYER_ID": p["id"], "PLAYER_NAME": p["name"], "TEAM_ABBREVIATION": team,
                        "GAME_ID": gid, "GAME_DATE": day.isoformat(),
                        "MATCHUP": f"{team} vs. {opp}" if is_home else f"{team} @ {opp}",
                        "MIN": round(m, 1),
                        "PTS": max(0, round(r.gauss(p["ppm"] * m * f, 4.5))),
                        "REB": max(0, round(r.gauss(p["rpm"] * m, 2))),
                        "AST": max(0, round(r.gauss(p["apm"] * m * (0.95 + 0.1 * (f > 1)), 1.6))),
                        "FG3M": max(0, round(r.gauss(p["tpm"] * m * f, 1.1))),
                        "STL": max(0, round(r.gauss(0.03 * m, 0.8))),
                        "BLK": max(0, round(r.gauss((0.05 if p["pos"] == "C" else 0.015) * m, 0.7))),
                    })
        return rows

    def positions(self, season):
        return {p["id"]: p["pos"] for p in self.players}

    def team_ratings(self, season):
        out = []
        for t in self.t:
            a = t["abbr"]
            out.append({"TEAM_ID": t["id"], "TEAM_NAME": t["name"],
                        "DEF_RATING": round(113 * self.defq[a], 1),
                        "OFF_RATING": round(113 * self.offq[a], 1),
                        "PACE": round(self.pace[a], 1)})
        return out

    def injuries(self):
        r = random.Random(5)
        out = []
        for p in r.sample(self.players, 40):
            st = r.choice(["Out", "Out", "Day-To-Day"])
            part = r.choice(["Knee", "Ankle", "Hamstring", "Back", "Illness", "Rest", "Foot"])
            out.append({"id": p["id"], "n": p["name"], "t": p["team"], "s": st, "d": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                        "part": part, "susp": False, "c": f"{p['name']} ({part}) status: {st}."})
        return out

    def today_games(self):
        r = random.Random(3)
        abbrs = [t["abbr"] for t in self.t]
        r.shuffle(abbrs)
        now = datetime.now(timezone.utc).replace(hour=0, minute=30, second=0, microsecond=0) + timedelta(days=1)
        games = [{"home": "BOS", "away": "LAL"}] + [
            {"home": abbrs[i], "away": abbrs[i + 1]} for i in range(0, 10, 2)
            if "BOS" not in abbrs[i:i + 2] and "LAL" not in abbrs[i:i + 2]]
        for k, g in enumerate(games):
            g["utc"] = (now + timedelta(minutes=30 * k)).strftime("%Y-%m-%dT%H:%M:%SZ")
            g["status"] = ""
        return games


# --------------------------------------------------------------------------
# Procesado (igual para datos reales y demo)
# --------------------------------------------------------------------------
def parse_matchup(m):
    """'LAL vs. BOS' -> ('BOS', 1)   'LAL @ BOS' -> ('BOS', 0)"""
    if " vs. " in m:
        return m.split(" vs. ")[1].strip(), 1
    if " @ " in m:
        return m.split(" @ ")[1].strip(), 0
    return m[-3:], 0


def game_row(r):
    opp, home = parse_matchup(r["MATCHUP"])
    vals = [int(r.get(s) or 0) for s in STATS]
    return [ymd(r["GAME_DATE"]), opp, home, round(float(r.get("MIN") or 0), 1)] + vals


def rank(values, reverse):
    """Posición 1..30. reverse=True: el número más alto es el 1.º"""
    order = sorted(values, key=lambda kv: kv[1], reverse=reverse)
    return {k: i + 1 for i, (k, _) in enumerate(order)}


def build(src):
    season = getattr(src, "season_now", None) or season_string(date.today())
    y = int(season[:4])
    prev = f"{y - 1}-{str(y)[2:]}"

    log(f"Temporada actual: {season}  |  anterior: {prev}")
    teams = src.teams()
    by_id = {t["id"]: t for t in teams}
    by_name = {t["name"]: t for t in teams}
    by_abbr = {t["abbr"]: t for t in teams}

    log("1/5 Partidos de la temporada actual…")
    cur_rows = src.game_logs(season)
    log(f"   {len(cur_rows)} registros")
    time.sleep(1)

    log("2/5 Partidos de la temporada pasada (para H2H)…")
    try:
        prev_rows = src.game_logs(prev)
    except Exception as e:  # noqa: BLE001
        log(f"   no se pudo ({e}); el H2H usará solo esta temporada")
        prev_rows = []
    log(f"   {len(prev_rows)} registros")
    time.sleep(1)

    log("3/5 Posiciones de los jugadores…")
    positions = src.positions(season)
    time.sleep(1)

    log("4/5 Defensa, ataque y ritmo de los equipos…")
    ratings = src.team_ratings(season)
    time.sleep(1)

    log("5/5 Partidos de hoy y lesiones…")
    today_games = src.today_games()
    odds, book = {}, None
    if hasattr(src, "player_odds"):
        try:
            odds, book = src.player_odds(today_games)
            log(f"   momios de {len(odds)} jugadores ({book or '—'})")
            if getattr(src, "_unk", None):
                log("   mercados sin usar: " + "; ".join(sorted(src._unk))[:900])
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudieron leer los momios ({e.__class__.__name__})")
    if hasattr(src, "game_lines"):
        try:
            log(f"   líneas del partido en {src.game_lines(today_games)} partidos")
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudieron leer las líneas del partido ({e.__class__.__name__})")
    injuries = []
    if hasattr(src, "injuries"):
        try:
            injuries = src.injuries()
            log(f"   {len(injuries)} jugadores en el reporte de lesiones")
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudo leer el reporte de lesiones ({e.__class__.__name__})")

    # ---- Jugadores ----
    players = {}
    for r in sorted(cur_rows, key=lambda x: x["GAME_DATE"]):
        pid = r["PLAYER_ID"]
        p = players.setdefault(pid, {"id": pid, "n": r["PLAYER_NAME"], "t": r["TEAM_ABBREVIATION"],
                                     "pos": pos_group(positions.get(pid)), "g": [], "p": []})
        p["t"] = r["TEAM_ABBREVIATION"]  # equipo del último partido
        p["g"].append(game_row(r))
    for r in prev_rows:
        p = players.get(r["PLAYER_ID"])
        if p is not None:
            p["p"].append(game_row(r))
    for p in players.values():
        p["p"].sort(key=lambda g: g[0])

    # ---- Lo que permite cada equipo por posición (por partido) ----
    allow_sum = {}
    allow_games = {}
    for r in cur_rows:
        opp, _ = parse_matchup(r["MATCHUP"])
        grp = pos_group(positions.get(r["PLAYER_ID"]))
        acc = allow_sum.setdefault(opp, {g: [0] * len(STATS) for g in POS_GROUPS})
        for i, s in enumerate(STATS):
            acc[grp][i] += int(r.get(s) or 0)
        allow_games.setdefault(opp, set()).add(r["GAME_ID"])

    team_out = {}
    for opp, acc in allow_sum.items():
        n = max(1, len(allow_games[opp]))
        team_out[opp] = {"allow": {g: [round(v / n, 2) for v in acc[g]] for g in POS_GROUPS}}

    league_allow = {}
    for g in POS_GROUPS:
        cols = list(zip(*[t["allow"][g] for t in team_out.values()])) if team_out else []
        league_allow[g] = [round(sum(c) / len(c), 2) for c in cols] if cols else [0] * len(STATS)

    # ---- Ratings de equipo ----
    rated = []
    for r in ratings:
        t = by_id.get(r.get("TEAM_ID")) or by_name.get(r.get("TEAM_NAME")) or by_abbr.get(r.get("TEAM_ABBREVIATION"))
        if not t:
            continue
        rated.append((t["abbr"], float(r["DEF_RATING"]), float(r["OFF_RATING"]), float(r["PACE"])))
    def_rank = rank([(a, d) for a, d, o, p in rated], reverse=False)   # menos puntos permitidos = mejor
    off_rank = rank([(a, o) for a, d, o, p in rated], reverse=True)
    pace_rank = rank([(a, p) for a, d, o, p in rated], reverse=True)   # 1 = el más rápido
    for a, d, o, p in rated:
        t = team_out.setdefault(a, {"allow": {g: league_allow[g][:] for g in POS_GROUPS}})
        t.update({"def": d, "off": o, "pace": p, "defRank": def_rank[a], "offRank": off_rank[a], "paceRank": pace_rank[a]})
    for t in teams:
        if t["abbr"] in team_out:
            team_out[t["abbr"]]["name"] = t["name"]
            team_out[t["abbr"]]["short"] = t["short"]

    league_pace = round(sum(p for *_, p in rated) / len(rated), 2) if rated else 99.0

    # Solo jugadores con algo de actividad (menos peso para el celular)
    plist = [p for p in players.values() if len(p["g"]) >= 2]
    plist.sort(key=lambda p: (p["t"], -sum(g[3] for g in p["g"][-10:])))

    try:
        record_odds(today_games, {str(k): v for k, v in odds.items()}, {p["id"]: p["t"] for p in plist}, datetime.now(timezone.utc))
    except Exception as e:  # noqa: BLE001
        log(f"   movimiento de líneas: error {e.__class__.__name__}")
    out = {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "season": season,
        "stats": STATS,
        "teams": team_out,
        "league": {"pace": league_pace, "allow": league_allow},
        "players": plist,
        "today": today_games,
        "injuries": injuries,
        "odds": {str(k): v for k, v in odds.items()},
        "oddsBook": book,
        "oddsUpdated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if odds else None,
        "injUpdated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if injuries else None,
    }
    # Modelo de partido (ritmo, ataque, defensa, local) ajustado con los box scores guardados
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import game_model
        files = [os.path.join(ROOT, "data", "cache", f"box_{s}.json") for s in (prev, season)]
        gm = game_model.export(files, date.today() + timedelta(days=1))
        if gm:
            out["gm"] = gm
            log("   modelo de partido listo")
    except Exception as e:  # noqa: BLE001
        log(f"   no se pudo calcular el modelo de partido ({e.__class__.__name__}: {e})")
    # Marcadores de cada equipo en la temporada (para AnálisisIA: últimos N, H2H y contra los demás)
    try:
        if isinstance(src, EspnSource):
            backfill_quarters(src, season)
    except Exception as e:  # noqa: BLE001
        log(f"   cuartos: error {e.__class__.__name__}")
    try:
        with open(os.path.join(ROOT, "data", "cache", f"box_{season}.json"), encoding="utf-8") as f:
            sg = json.load(f).get("games", {})
        tg = {}
        for g in sg.values():
            h, a = g.get("home"), g.get("away")
            th, ta = (g.get("teams") or {}).get(h), (g.get("teams") or {}).get(a)
            if not th or not ta or not th.get("pts") or not ta.get("pts"):
                continue
            ymd = int(str(g["date"]).replace("-", ""))
            ps = lambda t: (t.get("fga") or 0) - (t.get("oreb") or 0) + (t.get("tov") or 0) + 0.44 * (t.get("fta") or 0)  # noqa: E731
            poss = round((ps(th) + ps(ta)) / 2, 1) if th.get("fga") and ta.get("fga") else 0
            qh = th.get("q") if th.get("q") and sum(th["q"]) else 0
            qa = ta.get("q") if ta.get("q") and sum(ta["q"]) else 0
            tg.setdefault(h, []).append([ymd, a, 1, th["pts"], ta["pts"], poss, qh])
            tg.setdefault(a, []).append([ymd, h, 0, ta["pts"], th["pts"], poss, qa])
        out["tg"] = {k: sorted(v) for k, v in tg.items()}
        import cuartos
        qm = cuartos.qm_from_cache([os.path.join(ROOT, "data", "cache", f"box_{season}.json")])
        if qm:
            out["qm"] = qm
            log(f"   patrón por cuarto: {qm}")
        log(f"   marcadores por equipo: {sum(len(v) for v in tg.values()) // 2} partidos")
    except Exception as e:  # noqa: BLE001
        log(f"   no se pudieron armar los marcadores por equipo ({e.__class__.__name__})")
    # El equipo del jugador según nuestros datos (más fiable que la agrupación del reporte)
    team_of = {p["id"]: p["t"] for p in plist}
    for i in injuries:
        i["t"] = team_of.get(i["id"]) or i["t"]
    return out


def quarters(c):
    """Puntos por cuarto de un competidor de ESPN (solo los 4 cuartos; el tiempo extra no cuenta)."""
    out = []
    for x in (c.get("linescores") or [])[:4]:
        try:
            out.append(int(float(x.get("value", x.get("displayValue")))))
        except (TypeError, ValueError):
            return None
    return out if len(out) == 4 else None


def backfill_quarters(src, season, limit=300):
    """Agrega los puntos por cuarto a los partidos guardados que todavía no los tienen."""
    from concurrent.futures import ThreadPoolExecutor
    path = os.path.join(ROOT, "data", "cache", f"box_{season}.json")
    try:
        with open(path, encoding="utf-8") as f:
            cache = json.load(f)
    except (OSError, ValueError):
        return
    games = cache.get("games", {})
    todo = [gid for gid, g in games.items() if not all("q" in t for t in (g.get("teams") or {}).values())][:limit]
    if not todo:
        return

    def one(gid):
        try:
            data = src._get(f"{ESPN}/summary?event={gid}") or {}
            comp = (data.get("header") or {}).get("competitions", [{}])[0]
            return gid, {abbr(c["team"]["abbreviation"]): quarters(c) for c in comp.get("competitors", [])}
        except Exception:  # noqa: BLE001
            return gid, None
    n = 0
    with ThreadPoolExecutor(8) as ex:
        for gid, qs in ex.map(one, todo):
            for a, q in (qs or {}).items():
                t = games[gid].get("teams", {}).get(a)
                if t is not None:
                    t["q"] = q or [0, 0, 0, 0]
                    n += 1
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))
    log(f"   cuartos: {n // 2} partidos completados ({len(todo)} revisados)")


LIVE_FILE = os.path.join(ROOT, "data", "titulares.json")


RES_FILE = os.path.join(ROOT, "data", "resultados.json")


HIST_ODDS_FILE = os.path.join(ROOT, "data", "odds_hist.json")


def record_odds(games, odds, team_of, now):
    """Guarda la línea de puntos y las cuotas de Más/Menos antes del inicio de cada partido: cada cambio y un punto cada ~10 min."""
    try:
        with open(HIST_ODDS_FILE, encoding="utf-8") as f:
            H = json.load(f)
    except OSError:
        H = {}                                         # todavía no existe: se crea
    except ValueError:
        log("   movimiento de líneas: archivo dañado, no se sobrescribe")
        return
    G = H.get("games") or {}
    t = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    n = 0
    for g in games:
        if not g.get("id") or not g.get("utc") or g["utc"][:16] <= now.strftime("%Y-%m-%dT%H:%M"):
            continue                                   # solo antes de que empiece
        e = G.setdefault(g["id"], {"utc": g["utc"], "home": g.get("home"), "away": g.get("away"), "p": {}})
        # Líneas del partido (total, hándicap, ganador) para la gráfica de "Cuotas" en Análisis IA
        L = g.get("lines") or {}
        if L.get("total") is not None or L.get("spreadHome") is not None:
            row = [t] + [L.get(k) for k in ("total", "over", "under", "spreadHome", "spreadHomeOdds", "spreadAwayOdds", "mlHome", "mlAway")]
            seq = e.setdefault("l", [])
            if not seq or seq[-1][1:] != row[1:]:
                seq.append(row)
                n += 1
        for pid, o in (odds or {}).items():
            if team_of.get(int(pid)) not in (g.get("home"), g.get("away")):
                continue
            m = ((o or {}).get("PTS") or {}).get("main")
            if not m or len(m) < 2:
                continue
            row = [t, m[0], m[1], m[2] if len(m) > 2 else None]
            seq = e["p"].setdefault(str(pid), [])
            # cada cambio al momento, y aunque no cambie, un punto cada ~10 min para la gráfica detallada
            try:
                old = (now - datetime.strptime(seq[-1][0], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() >= 570 if seq else True
            except (TypeError, ValueError):
                old = True
            if not seq or seq[-1][1:] != row[1:] or old:
                seq.append(row)
                n += 1
    cut = (now - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M")
    G = {k: v for k, v in G.items() if v.get("utc", "")[:16] >= cut}
    tmp = HIST_ODDS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"updated": t, "games": G}, f, separators=(",", ":"))
    os.replace(tmp, HIST_ODDS_FILE)
    log(f"   movimiento de líneas: {n} cambios guardados")


def halftime(src, g, data, comp, stt):
    """Datos del medio tiempo (solo mientras el partido está en el 2º cuarto terminado / descanso)."""
    period = int((comp.get("status") or {}).get("period") or 0)
    name = stt.get("name") or ""
    # Solo en el descanso (o el instante en que termina el 2º cuarto)
    if not (name == "STATUS_HALFTIME" or (period == 2 and name == "STATUS_END_PERIOD")):
        return None
    teams = {}
    for c in comp.get("competitors", []):
        a = abbr(c["team"]["abbreviation"])
        qs = []
        for x in (c.get("linescores") or [])[:2]:
            try:
                qs.append(int(float(x.get("value") if x.get("value") is not None else x.get("displayValue"))))
            except (TypeError, ValueError):
                qs.append(None)
        teams[a] = {"pts": int(float(c.get("score") or 0)), "q": qs}
    for t in (data.get("boxscore") or {}).get("teams", []):
        a = abbr(t["team"]["abbreviation"])
        st = {x.get("name"): x.get("displayValue") for x in t.get("statistics", [])}

        def num(*keys):
            for k in keys:
                v = st.get(k)
                if v is None:
                    continue
                try:
                    return float(str(v).split("-")[-1]) if "-" in str(v) and k.endswith("Attempted") is False else float(str(v).split("-")[0])
                except ValueError:
                    pass
            return 0.0
        fg = str(st.get("fieldGoalsMade-fieldGoalsAttempted") or "0-0").split("-")
        ft = str(st.get("freeThrowsMade-freeThrowsAttempted") or "0-0").split("-")
        try:
            fga, fta = float(fg[1]), float(ft[1])
        except (IndexError, ValueError):
            fga = fta = 0.0
        tp = str(st.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted") or "0-0").split("-")
        try:
            fgm, ftm, tpm, tpa = float(fg[0]), float(ft[0]), float(tp[0]), float(tp[1])
        except (IndexError, ValueError):
            fgm = ftm = tpm = tpa = 0.0
        if a in teams:
            teams[a].update({"fga": fga, "fta": fta, "oreb": num("offensiveRebounds"), "tov": num("turnovers", "totalTurnovers"),
                             "fgm": fgm, "ftm": ftm, "tpm": tpm, "tpa": tpa, "pf": num("fouls")})
    # Faltas por jugador al descanso (2 o más) para ver estrellas en problemas
    for side in (data.get("boxscore") or {}).get("players", []):
        a = abbr((side.get("team") or {}).get("abbreviation", ""))
        block = (side.get("statistics") or [{}])[0]
        keys = block.get("keys") or []
        if a not in teams or "fouls" not in keys:
            continue
        fi, mi = keys.index("fouls"), keys.index("minutes") if "minutes" in keys else None
        pf = {}
        for ath in block.get("athletes", []):
            vals = ath.get("stats") or []
            try:
                f = int(float(vals[fi]))
            except (ValueError, IndexError, TypeError):
                continue
            if f >= 2:
                pid = str((ath.get("athlete") or {}).get("id"))
                try:
                    mn = float(vals[mi]) if mi is not None else None
                except (ValueError, IndexError, TypeError):
                    mn = None
                pf[pid] = [f, mn]
        teams[a]["pfp"] = pf
    # Líneas en vivo: pickcenter del resumen y odds del API core
    pc = []
    for x in data.get("pickcenter") or []:
        pc.append({"book": (x.get("provider") or {}).get("name"), "total": x.get("overUnder"), "spread": x.get("spread"),
                   "over": x.get("overOdds"), "under": x.get("underOdds"),
                   "mlHome": (x.get("homeTeamOdds") or {}).get("moneyLine"), "mlAway": (x.get("awayTeamOdds") or {}).get("moneyLine"),
                   "spHome": (x.get("homeTeamOdds") or {}).get("spreadOdds"), "spAway": (x.get("awayTeamOdds") or {}).get("spreadOdds"),
                   "details": x.get("details")})
    gg = {"id": g["id"], "home": g["home"], "away": g["away"]}
    try:
        src.game_lines([gg])
    except Exception:  # noqa: BLE001
        pass
    # ESPN da las líneas de ANTES del partido (no en vivo); se guardan solo como referencia
    out = {"t": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "status": name, "teams": teams,
           "pre": gg.get("lines"), "pc": pc[:1]}
    log(f"   MEDIO TIEMPO {g['away']}@{g['home']}: {json.dumps(out, ensure_ascii=False)[:900]}")
    return out


def live_results(src, games, now):
    """data/resultados.json: estadísticas de cada jugador en los partidos de hoy ya empezados."""
    try:
        with open(RES_FILE, encoding="utf-8") as f:
            old = json.load(f).get("games") or {}
    except (OSError, ValueError):
        old = {}
    ids = {g["id"] for g in games if g.get("id")}
    res = {k: v for k, v in old.items() if k in ids}
    n = 0
    need_kal = []
    for g in games:
        try:
            t0 = datetime.strptime(g["utc"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
        except (KeyError, ValueError):
            continue
        if t0 > now or (res.get(g["id"]) or {}).get("done"):
            continue
        data = src._get(f"{ESPN}/summary?event={g['id']}") or {}
        comp = ((data.get("header") or {}).get("competitions") or [{}])[0]
        stt = (comp.get("status") or {}).get("type") or {}
        ps = {}
        for side in (data.get("boxscore") or {}).get("players", []):
            block = (side.get("statistics") or [{}])[0]
            idx = {k: i for i, k in enumerate(block.get("labels") or [])}
            for ath in block.get("athletes", []):
                vals = ath.get("stats") or []
                if ath.get("didNotPlay") or not vals:
                    continue

                def gv(k):
                    try:
                        return float(str(vals[idx[k]]).split("-")[0]) if k in idx else 0.0
                    except (ValueError, IndexError):
                        return 0.0
                pid = (ath.get("athlete") or {}).get("id")
                if pid:
                    ps[str(pid)] = [gv("MIN"), gv("PTS"), gv("REB"), gv("AST"), gv("3PT"), gv("STL"), gv("BLK")]
        res[g["id"]] = {"done": bool(stt.get("completed")), "state": stt.get("state"), "ps": ps}
        prev_half = (old.get(g["id"]) or {}).get("half")
        try:
            half = halftime(src, g, data, comp, stt)
        except Exception as e:  # noqa: BLE001
            log(f"   medio tiempo {g.get('away')}@{g.get('home')}: error {e.__class__.__name__}")
            half = None
        if half:
            # Líneas en vivo de Kalshi en el descanso (se reusan si tienen menos de 2 min)
            pk = (prev_half or {}).get("kal")
            try:
                kal_age = (now - datetime.strptime(pk["t"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() if pk and pk.get("t") else 1e9
            except (TypeError, ValueError):
                kal_age = 1e9
            if pk and kal_age < 120:
                half["kal"] = pk
            else:
                if pk:
                    half["kal"] = pk
                need_kal.append(g)
            res[g["id"]]["half"] = half
        elif prev_half and prev_half.get("teams"):
            res[g["id"]]["half"] = prev_half          # ya empezó el 3er cuarto: queda congelado
        n += 1
    if need_kal:
        try:
            import kalshi
            kd = kalshi.fetch([{"id": g["id"], "home": g["home"], "away": g["away"]} for g in need_kal], [], log=log, only_game=True)
            for g in need_kal:
                v = kd.get(g["id"])
                if v and (v.get("total") or v.get("spread") or v.get("win")):
                    v["t"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
                    res[g["id"]]["half"]["kal"] = v
        except Exception as e:  # noqa: BLE001
            log(f"   Kalshi en vivo: sin datos esta vez ({e.__class__.__name__})")
    with open(RES_FILE, "w", encoding="utf-8") as f:
        json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "games": res}, f, separators=(",", ":"))
    log(f"   resultados en vivo: {n} partidos revisados")


def games_active(margin_before=80, margin_after=240):
    """¿Hay partidos por empezar pronto, en juego o sin resultado? (para seguir revisando)"""
    with open(OUT_FILE, encoding="utf-8") as f:
        base = json.load(f)
    try:
        with open(RES_FILE, encoding="utf-8") as f:
            res = json.load(f).get("games") or {}
    except (OSError, ValueError):
        res = {}
    now = datetime.now(timezone.utc)
    for g in base.get("today", []):
        try:
            t0 = datetime.strptime(g["utc"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
        except (KeyError, ValueError):
            continue
        mins = (t0 - now).total_seconds() / 60
        if -margin_after <= mins <= margin_before and not (res.get(g.get("id")) or {}).get("done"):
            return True
    # Partidos recientes que todavía no tienen su resultado en el historial
    try:
        with open(os.path.join(ROOT, "data", "historial.json"), encoding="utf-8") as f:
            hist = json.load(f).get("games") or {}
        for h in hist.values():
            t0 = datetime.strptime(h["utc"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
            if not h.get("res") and timedelta(0) < now - t0 < timedelta(hours=8):
                return True
    except (OSError, ValueError, KeyError):
        pass
    return False


DAYS_DIR = os.path.join(ROOT, "data", "dias")


def archive_day(games, live):
    """Copia del día (data/dias/AAAAMMDD.json) para revisar después el análisis de cada partido en el calendario:
    líneas finales y de apertura, Kalshi antes del partido, movimiento de líneas y medio tiempo."""
    if not games:
        return
    try:
        with open(RES_FILE, encoding="utf-8") as f:
            res = json.load(f).get("games") or {}
    except (OSError, ValueError):
        res = {}
    try:
        with open(HIST_ODDS_FILE, encoding="utf-8") as f:
            oh = json.load(f).get("games") or {}
    except (OSError, ValueError):
        oh = {}
    try:
        with open(OUT_FILE, encoding="utf-8") as f:
            team_of = {str(p["id"]): p["t"] for p in json.load(f).get("players", [])}
    except (OSError, ValueError):
        team_of = {}
    by_day = {}
    for g in games:
        if not g.get("id") or not g.get("utc"):
            continue
        day = (datetime.strptime(g["utc"][:16], "%Y-%m-%dT%H:%M") - timedelta(hours=5)).strftime("%Y%m%d")
        gid = g["id"]
        k = {kk: vv for kk, vv in ((live.get("kalshi") or {}).get(gid) or {}).items() if kk in ("win", "spread", "total")}
        by_day.setdefault(day, {})[gid] = {
            "home": g["home"], "away": g["away"], "utc": g["utc"], "lines": (live.get("lines") or {}).get(gid) or g.get("lines"),
            "lo": (live.get("linesOpen") or {}).get(gid), "k": k or None, "ko": (live.get("kalshiOpen") or {}).get(gid),
            "l": (oh.get(gid) or {}).get("l"), "half": (res.get(gid) or {}).get("half"),
            # Odds: movimiento de la línea de puntos de cada jugador, su equipo y lo que hizo (minutos, puntos)
            "p": (oh.get(gid) or {}).get("p"),
            "team": {pid: team_of.get(pid) for pid in ((oh.get(gid) or {}).get("p") or {}) if team_of.get(pid)} or None,
            "ps": {pid: v[:2] for pid, v in ((res.get(gid) or {}).get("ps") or {}).items()} or None}
    os.makedirs(DAYS_DIR, exist_ok=True)
    for day, gs in by_day.items():
        path = os.path.join(DAYS_DIR, f"{day}.json")
        try:
            with open(path, encoding="utf-8") as f:
                old = json.load(f).get("games") or {}
        except (OSError, ValueError):
            old = {}
        for gid, v in gs.items():
            o = old.get(gid) or {}
            # no se borra lo ya guardado si hoy falta (ej. el medio tiempo ya congelado)
            old[gid] = {kk: (vv if vv is not None else o.get(kk)) for kk, vv in v.items()}
        new = {"day": day, "games": old}
        try:
            with open(path, encoding="utf-8") as f:
                if json.load(f) == new:
                    continue
        except (OSError, ValueError):
            pass
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(new, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)


def lineups_only():
    """Revisión rápida (cada 15 min en horario de partidos): titulares, lesiones y líneas.
    Escribe data/titulares.json; la app lo mezcla con nba.json."""
    with open(OUT_FILE, encoding="utf-8") as f:
        base = json.load(f)
    try:
        with open(LIVE_FILE, encoding="utf-8") as f:
            live = json.load(f)
    except (OSError, ValueError):
        live = {}
    src = EspnSource()
    src._teams = {a: {"id": t.get("id"), "name": t.get("name")} for a, t in base.get("teams", {}).items()}
    now = datetime.now(timezone.utc)
    games = [dict(g) for g in base.get("today", [])]
    old = live.get("starters") or {}
    starters = {gid: v for gid, v in old.items() if any(g.get("id") == gid for g in games)}
    for g in games:
        try:
            t0 = datetime.strptime(g["utc"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
        except (KeyError, ValueError):
            continue
        mins = (t0 - now).total_seconds() / 60
        if not (-20 <= mins <= 75):
            continue
        if len(starters.get(g["id"], {})) == 2:
            continue
        try:
            s = src.starters(g["id"], (g["home"], g["away"]))
        except Exception as e:  # noqa: BLE001
            log(f"   titulares {g['id']}: error {e.__class__.__name__}")
            continue
        if s:
            starters[g["id"]] = {**starters.get(g["id"], {}), **s}
    out = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "starters": starters,
           "injuries": live.get("injuries"), "injUpdated": live.get("injUpdated"), "lines": live.get("lines") or {}}
    try:
        inj = src.injuries()
        if inj:
            out["injuries"], out["injUpdated"] = inj, out["updated"]
    except Exception as e:  # noqa: BLE001
        log(f"   lesiones: error {e.__class__.__name__}")
    try:
        src.game_lines(games)
        # Al empezar el partido se congela la última línea de antes del inicio
        old_lines = live.get("lines") or {}
        for g in games:
            if g.get("utc") and g["utc"][:16] <= now.strftime("%Y-%m-%dT%H:%M") and g.get("id") in old_lines:
                g["lines"] = old_lines[g["id"]]
        out["lines"] = {g["id"]: g["lines"] for g in games if g.get("lines")}
        # Primera línea que vimos de cada partido (apertura), para mostrar el movimiento
        lo = {k: v for k, v in (live.get("linesOpen") or {}).items() if k in out["lines"]}
        for k, v in out["lines"].items():
            lo.setdefault(k, {x: v.get(x) for x in ("total", "spreadHome", "t") if x in v} or v)
            lo[k].setdefault("t", out.get("updated"))
        out["linesOpen"] = lo
    except Exception as e:  # noqa: BLE001
        log(f"   líneas: error {e.__class__.__name__}")
    # Cuotas de jugadores (DraftKings) de los partidos que aún no empiezan; las de partidos ya
    # empezados se quedan como estaban antes del inicio.
    team_of = {p["id"]: p["t"] for p in base.get("players", [])}
    todays = {t for g in games for t in (g.get("home"), g.get("away"))}
    up = [g for g in games if g.get("utc") and g["utc"][:16] > now.strftime("%Y-%m-%dT%H:%M")]
    keep = {k: v for k, v in (live.get("odds") or {}).items() if team_of.get(int(k)) in todays}
    out["odds"], out["oddsUpdated"], out["oddsBook"] = keep, live.get("oddsUpdated"), live.get("oddsBook")
    out["oddsChanged"] = live.get("oddsChanged") or live.get("oddsUpdated")
    def _age(iso):
        try:
            return (now - datetime.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)).total_seconds()
        except (TypeError, ValueError):
            return 1e9
    # Las cuotas de jugadores son lo más lento: se piden cada ~3.5 min aunque la revisión sea cada minuto
    if up and _age(live.get("oddsUpdated")) >= 210:
        try:
            odds, book = src.player_odds(up)
            if odds:
                out["odds"] = {**keep, **{str(k): v for k, v in odds.items()}}
                out["oddsUpdated"], out["oddsBook"] = out["updated"], book or out["oddsBook"]
                if out["odds"] != (live.get("odds") or {}):      # alguna línea o cuota se movió
                    out["oddsChanged"] = out["updated"]
        except Exception as e:  # noqa: BLE001
            log(f"   cuotas de jugadores: error {e.__class__.__name__}")
    # Movimiento de líneas: se registra en CADA vuelta (jugadores y partido), pase lo que pase con lo demás
    if up:
        try:
            record_odds(up, out.get("odds") or {}, team_of, now)
        except Exception as e:  # noqa: BLE001
            log(f"   movimiento de líneas: error {e.__class__.__name__}: {e}")
    # Kalshi (segunda opinión del mercado): cada ~5 min, con pausas; se congela al empezar cada partido
    out["kalshi"] = {k: v for k, v in (live.get("kalshi") or {}).items() if any(g.get("id") == k for g in games)}
    out["kalshiUpdated"] = live.get("kalshiUpdated")
    if up and _age(live.get("kalshiUpdated")) >= 290:
        try:
            import kalshi
            kd = kalshi.fetch([{"id": g["id"], "home": g["home"], "away": g["away"]} for g in up], base.get("players", []), log=log)
            for gid, v in kd.items():
                if v:
                    out["kalshi"][gid] = v
            out["kalshiUpdated"] = out["updated"]
        except Exception as e:  # noqa: BLE001  (incluye 429: se reintenta en la siguiente vuelta)
            log(f"   Kalshi: sin datos esta vez ({e.__class__.__name__})")
    # Kalshi EN VIVO (props de jugadores de los partidos en juego): aparte de lo de antes del partido, cada ~25 s
    nowm = now.strftime("%Y-%m-%dT%H:%M")
    enjuego = [g for g in games if g.get("utc") and g["utc"][:16] <= nowm
               and (now - datetime.strptime(g["utc"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)).total_seconds() < 4 * 3600]
    out["kalshiLive"] = {k: v for k, v in (live.get("kalshiLive") or {}).items() if any(g.get("id") == k for g in enjuego)}
    out["kalshiLiveUpdated"] = live.get("kalshiLiveUpdated")
    if enjuego and _age(live.get("kalshiLiveUpdated")) >= 25:
        try:
            import kalshi
            kd = kalshi.fetch([{"id": g["id"], "home": g["home"], "away": g["away"]} for g in enjuego], base.get("players", []), log=log, only_props=True)
            for gid, v in kd.items():
                out["kalshiLive"][gid] = {"props": (v or {}).get("props") or {}}
            out["kalshiLiveUpdated"] = out["updated"]
        except Exception as e:  # noqa: BLE001  (429: se reintenta en la siguiente vuelta)
            log(f"   Kalshi en vivo: sin datos esta vez ({e.__class__.__name__})")
    # Apertura de Kalshi: primera línea principal vista de cada partido (total y diferencia local−visitante)
    ko = {k: v for k, v in (live.get("kalshiOpen") or {}).items() if k in out["kalshi"]}
    for g in games:
        K = out["kalshi"].get(g.get("id"))
        if not K or g["id"] in ko:
            continue
        o = {}
        tot = K.get("total") or []
        if tot:
            o["t"] = min(tot, key=lambda x: abs(x[1] - 0.5))[0]
        mar = [(x, p) if t == g["home"] else (-x, 1 - p) for t, x, p in (K.get("spread") or []) if t in (g["home"], g["away"])]
        if mar:
            o["m"] = min(mar, key=lambda x: abs(x[1] - 0.5))[0]
        if o:
            ko[g["id"]] = o
    out["kalshiOpen"] = ko
    # Cuotas con valor: se guardan al empezar cada partido y se califican al terminar (data/valor.json)
    try:
        import valor
        valor.run(base, out, games, now, log=log)
    except Exception as e:  # noqa: BLE001
        log(f"   valor: error {e.__class__.__name__}")
    # Aciertos de la app en Props: se guardan al empezar cada partido y se califican al terminar (data/aciertos.json)
    try:
        import aciertos
        aciertos.run(out, games, now, log=log)
    except Exception as e:  # noqa: BLE001
        log(f"   aciertos: error {e.__class__.__name__}: {e}")
    # Validación ligera: se quita lo dañado antes de guardarlo (y queda en el registro de qué fuente vino)
    try:
        import validar
        validar.limpiar_live(out, log=log)
    except Exception as e:  # noqa: BLE001
        log(f"   validación: error {e.__class__.__name__}: {e}")
    # Sin cambios (y hace menos de 4 min de la última escritura): no se reescribe, para no subir el archivo cada minuto
    same = {k: v for k, v in out.items() if k != "updated"} == {k: v for k, v in live.items() if k != "updated"}
    if same and _age(live.get("updated")) < 240:
        log("   titulares sin cambios")
    else:
        with open(LIVE_FILE, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    log(f"Listo: {len(out['odds'] or {})} jugadores con cuotas; titulares en {len(starters)} partidos, {len(out['injuries'] or [])} en lesiones -> data/titulares.json")
    # Marcador jugador por jugador de los partidos de hoy (en vivo y finales) para revisar los boletos
    try:
        live_results(src, games, now)
    except Exception as e:  # noqa: BLE001
        log(f"   resultados: error {e.__class__.__name__}")
    try:
        import historial
        historial.update(base, injuries=out.get("injuries"), lines=out.get("lines"), src=src, log=log, live=out)
    except Exception as e:  # noqa: BLE001
        log(f"   historial: error {e.__class__.__name__}: {e}")
    try:
        archive_day(games, out)
    except Exception as e:  # noqa: BLE001
        log(f"   archivo del día: error {e.__class__.__name__}: {e}")


def main():
    if "--active" in sys.argv:
        sys.exit(0 if games_active() else 3)
    if "--fast" in sys.argv:                # ¿partido en juego o por empezar en <40 min? -> revisar cada minuto
        sys.exit(0 if games_active(margin_before=40, margin_after=240) else 3)
    if "--active-day" in sys.argv:          # ¿quedan partidos hoy (aunque falten horas)?
        sys.exit(0 if games_active(margin_before=18 * 60) else 3)
    if "--lineups" in sys.argv:
        lineups_only()
        return
    demo = "--demo" in sys.argv
    src = DemoSource() if demo else (CdnSource() if "--nba" in sys.argv else EspnSource())
    data = build(src)
    if demo:
        data["demo"] = True
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    # Validación: si lo descargado viene dañado no se pisa el nba.json bueno (y el workflow falla para avisar)
    import validar
    graves = [] if demo else validar.problemas_nba(data)
    if graves:
        for x in graves:
            log(f"   VALIDACIÓN: {x}")
        log("No se guardó data/nba.json: se conserva el anterior")
        sys.exit(4)
    if not demo:
        for x in validar.avisos_nba(data):
            log(f"   aviso: {x}")
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    kb = os.path.getsize(OUT_FILE) / 1024
    log(f"\nListo: {len(data['players'])} jugadores, {len(data['today'])} partidos hoy -> data/nba.json ({kb:.0f} KB)")
    if not demo:
        try:
            import historial
            historial.update(data, src=src, log=log)
        except Exception as e:  # noqa: BLE001
            log(f"   historial: error {e.__class__.__name__}: {e}")


if __name__ == "__main__":
    main()
