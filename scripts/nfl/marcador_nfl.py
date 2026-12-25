#!/usr/bin/env python3
"""Marcador NFL rápido (VPS).

Lo arranca vivo_nfl.py cuando hay un partido en juego y corre aparte del ciclo de la NBA,
así el reloj no se atrasa aunque la NBA tarde. Cada ~8 s lee el scoreboard de ESPN y
actualiza en nfl_vivo.json solo lo del partido: marcador, cuarto, reloj, posesión,
down y distancia, última jugada. Se apaga solo cuando ya no hay partidos en juego.

Uso: python3 scripts/nfl/marcador_nfl.py /var/www/pickroll
"""
import json, os, sys, time
from datetime import datetime, timezone

import requests

SITE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/var/www/pickroll"
FILE = os.path.join(OUT, "nfl_vivo.json")
PID = "/tmp/pickroll-nfl-marcador.pid"
CADA = 8            # segundos entre lecturas
MAX_H = 6           # nunca corre más de 6 horas seguidas


def vivo(pid):
    try:
        os.kill(pid, 0); return True
    except Exception:  # noqa: BLE001
        return False


def ya_corre():
    try:
        p = int(open(PID).read().strip())
        return p != os.getpid() and vivo(p)
    except Exception:  # noqa: BLE001
        return False


def leer():
    r = requests.get(f"{SITE}/scoreboard", params={"_": int(time.time())}, timeout=8,
                     headers={"Cache-Control": "no-cache", "User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    out = {}
    for ev in r.json().get("events", []):
        c = (ev.get("competitions") or [{}])[0]
        stt = c.get("status") or ev.get("status") or {}
        ty = stt.get("type") or {}
        side = {x.get("homeAway"): x for x in c.get("competitors", [])}
        h, a = side.get("home") or {}, side.get("away") or {}
        sit = c.get("situation") or {}
        out[ev.get("id")] = {
            "state": ty.get("state"), "done": bool(ty.get("completed")),
            "sh": int(h.get("score") or 0), "sa": int(a.get("score") or 0),
            "period": stt.get("period") or 0, "clock": stt.get("displayClock") or "",
            "tname": ty.get("name") or "", "detail": ty.get("shortDetail") or "",
            "poss": sit.get("possession") or "", "possText": sit.get("possessionText") or "",
            "dd": sit.get("downDistanceText") or sit.get("shortDownDistanceText") or "",
            "red": bool(sit.get("isRedZone")), "last": (sit.get("lastPlay") or {}).get("text") or "",
            "homeId": (h.get("team") or {}).get("id"), "awayId": (a.get("team") or {}).get("id"),
            "lq": {"h": [float(q.get("value") or 0) for q in h.get("linescores") or []],
                   "a": [float(q.get("value") or 0) for q in a.get("linescores") or []]},
        }
    return out


def guardar(sb):
    try:
        V = json.load(open(FILE))
    except Exception:  # noqa: BLE001
        return
    G = V.get("games") or {}
    t = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cambio = False
    for gid, s in sb.items():
        if gid in G and s["state"] in ("in", "post"):
            G[gid].update(s); G[gid]["sbT"] = t; cambio = True
    if cambio:
        tmp = FILE + ".m.tmp"
        json.dump(V, open(tmp, "w"), separators=(",", ":"), ensure_ascii=False)
        os.replace(tmp, FILE)


def main():
    if ya_corre():
        return
    open(PID, "w").write(str(os.getpid()))
    t0, sin_vivo = time.time(), 0
    try:
        while time.time() - t0 < MAX_H * 3600:
            try:
                sb = leer()
                guardar(sb)
                sin_vivo = 0 if any(s["state"] == "in" for s in sb.values()) else sin_vivo + 1
            except Exception:  # noqa: BLE001  (un fallo de red no lo detiene)
                pass
            if sin_vivo >= 5:          # ~40 s sin partidos en juego: se apaga
                break
            time.sleep(CADA)
    finally:
        try:
            os.remove(PID)
        except Exception:  # noqa: BLE001
            pass


if __name__ == "__main__":
    main()
