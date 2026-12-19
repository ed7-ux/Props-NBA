"""
Props NBA - actualizador de datos
=================================
Descarga las estadísticas de la NBA (gratis, sin API key) con la librería
nba_api y las guarda en data/nba.json, que es el archivo que lee la app.

Uso:
    python scripts/update_data.py          -> datos reales de NBA.com
    python scripts/update_data.py --demo   -> datos inventados (para probar la app sin internet)

Qué descarga:
  * Todos los partidos de cada jugador de la temporada actual.
  * Los de la temporada pasada (solo se usan para los enfrentamientos H2H).
  * Rating defensivo, ofensivo y ritmo de cada equipo.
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
# Fuente REAL (nba_api)
# --------------------------------------------------------------------------
class RealSource:
    TIMEOUT = 60

    def __init__(self):
        try:
            from nba_api.stats.static import teams  # noqa: F401
        except ImportError:
            log("Falta nba_api. Instálala con:  pip install nba_api")
            sys.exit(1)

    def teams(self):
        from nba_api.stats.static import teams
        return [
            {"id": t["id"], "abbr": t["abbreviation"], "name": t["full_name"], "short": t["nickname"]}
            for t in teams.get_teams()
        ]

    def game_logs(self, season):
        from nba_api.stats.endpoints import leaguegamelog
        ep = retry(lambda: leaguegamelog.LeagueGameLog(
            season=season,
            season_type_all_star="Regular Season",
            player_or_team_abbreviation="P",
            timeout=self.TIMEOUT,
        ))
        return rows_from(ep)

    def positions(self, season):
        try:
            from nba_api.stats.endpoints import playerindex
            ep = retry(lambda: playerindex.PlayerIndex(season=season, timeout=self.TIMEOUT))
            return {r["PERSON_ID"]: r.get("POSITION") for r in rows_from(ep)}
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudieron leer las posiciones ({e}); se usará 'F' para todos")
            return {}

    def team_ratings(self, season):
        from nba_api.stats.endpoints import leaguedashteamstats
        ep = retry(lambda: leaguedashteamstats.LeagueDashTeamStats(
            season=season,
            measure_type_detailed_defense="Advanced",
            per_mode_detailed="PerGame",
            timeout=self.TIMEOUT,
        ))
        return rows_from(ep)

    def today_games(self):
        try:
            from nba_api.live.nba.endpoints import scoreboard
            games = scoreboard.ScoreBoard().get_dict()["scoreboard"]["games"]
            return [
                {
                    "home": g["homeTeam"]["teamTricode"],
                    "away": g["awayTeam"]["teamTricode"],
                    "utc": g.get("gameTimeUTC"),
                    "status": g.get("gameStatusText", ""),
                }
                for g in games
            ]
        except Exception as e:  # noqa: BLE001
            log(f"   no se pudieron leer los partidos de hoy ({e})")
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
    today = date.today()
    season = season_string(today)
    y = int(season[:4])
    prev = f"{y - 1}-{str(y)[2:]}"

    log(f"Temporada actual: {season}  |  anterior: {prev}")
    teams = src.teams()
    by_id = {t["id"]: t for t in teams}
    by_name = {t["name"]: t for t in teams}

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

    log("5/5 Partidos de hoy…")
    today_games = src.today_games()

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
        t = by_id.get(r.get("TEAM_ID")) or by_name.get(r.get("TEAM_NAME"))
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

    out = {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "season": season,
        "stats": STATS,
        "teams": team_out,
        "league": {"pace": league_pace, "allow": league_allow},
        "players": plist,
        "today": today_games,
    }
    return out


def main():
    demo = "--demo" in sys.argv
    src = DemoSource() if demo else RealSource()
    data = build(src)
    if demo:
        data["demo"] = True
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    kb = os.path.getsize(OUT_FILE) / 1024
    log(f"\nListo: {len(data['players'])} jugadores, {len(data['today'])} partidos hoy -> data/nba.json ({kb:.0f} KB)")


if __name__ == "__main__":
    main()
