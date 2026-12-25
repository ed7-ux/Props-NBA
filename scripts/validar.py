"""Validación ligera de los datos antes de guardarlos.

- problemas_nba(data): lista de problemas GRAVES de data/nba.json (si hay, no se sobrescribe el archivo bueno).
- limpiar_live(out): quita entradas dañadas de titulares.json (cuotas no numéricas, partidos sin equipos) y avisa.
Cada problema dice de qué fuente viene, para saber dónde buscar.
"""
from datetime import datetime


def _fecha_ok(s):
    try:
        datetime.strptime(str(s)[:16], "%Y-%m-%dT%H:%M")
        return True
    except (TypeError, ValueError):
        return False


def _num(x):
    return isinstance(x, (int, float)) and x == x and abs(x) != float("inf")


def problemas_nba(data):
    """Problemas graves de nba.json (ESPN / NBA.com). Lista vacía = se puede guardar."""
    p = []
    teams = data.get("teams") or {}
    players = data.get("players") or []
    if len(teams) < 25:
        p.append(f"ESPN: solo {len(teams)} equipos (se esperan 30)")
    if len(players) < 300:
        p.append(f"ESPN: solo {len(players)} jugadores (se esperan ~500)")
    ids = [x.get("id") for x in players]
    if len(ids) != len(set(ids)):
        p.append("ESPN: hay jugadores repetidos")
    malos = [x.get("n") for x in players if not isinstance(x.get("id"), int) or x.get("t") not in teams or not isinstance(x.get("g"), list)]
    if len(malos) > 10:
        p.append(f"ESPN: {len(malos)} jugadores con id/equipo/partidos inválidos (ej. {malos[:3]})")
    filas = [g for x in players for g in x.get("g", [])[-3:]]
    if filas and sum(1 for g in filas if not (isinstance(g, list) and len(g) >= 8 and _num(g[3]))) > len(filas) * 0.05:
        p.append("ESPN: formato de partidos de jugador dañado")
    for g in data.get("today") or []:
        if g.get("home") not in teams or g.get("away") not in teams:
            p.append(f"ESPN: partido de hoy con equipo desconocido {g.get('away')}@{g.get('home')}")
        if not g.get("id") or not _fecha_ok(g.get("utc")):
            p.append(f"ESPN: partido de hoy sin id u hora válida {g.get('away')}@{g.get('home')}")
    ids_hoy = [g.get("id") for g in data.get("today") or []]
    if len(ids_hoy) != len(set(ids_hoy)):
        p.append("ESPN: partidos de hoy repetidos")
    gm = data.get("gm") or {}
    if gm and not all(_num(gm.get(k)) for k in ("L", "Lp", "h", "sdM", "sdT")):
        p.append("Modelo de partido (gm): parámetros faltantes o no numéricos")
    return p


def avisos_nba(data, hoy=None):
    """Cosas raras que NO impiden guardar pero conviene saber (se escriben en el registro)."""
    a = []
    players = data.get("players") or []
    # Datos viejos: la fecha más reciente de partido de cualquier jugador
    try:
        ult = max(g[0] for x in players for g in (x.get("g") or [])[-1:])
        hoy = hoy or int(datetime.utcnow().strftime("%Y%m%d"))
        dias = (datetime.strptime(str(hoy), "%Y%m%d") - datetime.strptime(str(ult), "%Y%m%d")).days
        if dias > 4:
            a.append(f"ESPN: el último partido de jugadores es del {ult} ({dias} días): ¿datos atrasados?")
    except (ValueError, TypeError):
        a.append("ESPN: no se pudo leer la fecha del último partido de jugadores")
    # Valores fuera de rango en partidos de jugador: minutos 0-65, puntos 0-90
    raros = [x.get("n") for x in players for g in (x.get("g") or [])[-3:]
             if isinstance(g, list) and len(g) > 4 and _num(g[3]) and _num(g[4]) and not (0 <= g[3] <= 65 and 0 <= g[4] <= 90)]
    if raros:
        a.append(f"ESPN: {len(raros)} partidos de jugador con minutos/puntos fuera de rango (ej. {raros[:3]})")
    # Marcadores por cuarto que no cuadran con el final (sin tiempo extra la suma debe ser igual; con TE, menor)
    malos = 0
    for team, rows in (data.get("tg") or {}).items():
        for r in rows[-5:]:
            if isinstance(r, list) and len(r) > 6 and isinstance(r[6], list) and _num(r[3]):
                if len(r[6]) != 4 or sum(r[6]) > r[3] or sum(r[6]) < r[3] - 40:
                    malos += 1
    if malos:
        a.append(f"ESPN: {malos} marcadores por cuarto que no cuadran con el final")
    # Líneas del día fuera de rango
    for g in data.get("today") or []:
        L = g.get("lines") or {}
        if _num(L.get("total")) and not (170 <= L["total"] <= 290):
            a.append(f"DraftKings: total raro {L['total']} en {g.get('away')}@{g.get('home')}")
        if _num(L.get("spreadHome")) and abs(L["spreadHome"]) > 30:
            a.append(f"DraftKings: hándicap raro {L['spreadHome']} en {g.get('away')}@{g.get('home')}")
    return a


def limpiar_live(out, log=print):
    """Quita lo dañado de titulares.json (DraftKings vía ESPN, Kalshi, lesiones) y avisa qué se quitó."""
    quit = []
    odds = out.get("odds") or {}
    for pid in list(odds):
        for k in list((odds[pid] or {}).keys()):
            m = ((odds[pid] or {}).get(k) or {}).get("main")
            if m is not None and not (isinstance(m, list) and len(m) >= 2 and _num(m[0]) and all(x is None or (_num(x) and x > 1) for x in m[1:3])):
                del odds[pid][k]
                quit.append(f"DraftKings: cuota inválida {pid}/{k}")
    for gid, L in list((out.get("lines") or {}).items()):
        if not isinstance(L, dict) or any(L.get(k) is not None and not _num(L.get(k)) for k in ("total", "spreadHome", "over", "under", "mlHome", "mlAway")) \
                or (_num(L.get("total")) and not 150 <= L["total"] <= 300) or (_num(L.get("spreadHome")) and abs(L["spreadHome"]) > 35):
            del out["lines"][gid]
            quit.append(f"DraftKings: líneas inválidas del partido {gid}")
    for gid, K in list((out.get("kalshi") or {}).items()):
        if not isinstance(K, dict):
            del out["kalshi"][gid]
            quit.append(f"Kalshi: datos inválidos del partido {gid}")
            continue
        for k in ("total", "spread"):
            if K.get(k) is not None and not isinstance(K.get(k), list):
                del K[k]
                quit.append(f"Kalshi: {k} inválido en {gid}")
            elif isinstance(K.get(k), list):
                ok = [r for r in K[k] if isinstance(r, list) and len(r) >= 2 and _num(r[-1]) and 0 <= r[-1] <= 1]
                if len(ok) != len(K[k]):
                    quit.append(f"Kalshi: {len(K[k]) - len(ok)} precios fuera de 0-1 en {gid}/{k}")
                    K[k] = ok
    inj = out.get("injuries")
    if inj is not None and not isinstance(inj, list):
        out["injuries"] = []
        quit.append("ESPN: lista de lesiones inválida")
    for q in quit[:10]:
        log(f"   validación: {q}")
    if len(quit) > 10:
        log(f"   validación: … y {len(quit) - 10} más")
    return quit
