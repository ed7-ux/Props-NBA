#!/usr/bin/env bash
# Pick&Roll · datos en vivo desde la VPS
# Lee titulares, líneas de DraftKings (vía ESPN) y Kalshi cada ~15 s cuando hay partido
# en juego o por empezar, y deja data/titulares.json en /var/www/pickroll para que la app lo lea.
# NFL: scripts/nfl/vivo_nfl.py deja nfl_vivo.json en la misma carpeta.
# GitHub sigue siendo el respaldo y el que guarda el historial: aquí no se sube nada.
set -u
REPO=/opt/pickroll/Props-NBA
OUT=/var/www/pickroll
RAPIDO=15        # segundos entre lecturas con partidos en vivo
LENTO=240        # segundos entre revisiones sin partidos
cd "$REPO" || exit 1
ultimo_pull=0
while true; do
  ahora=$(date +%s)
  # cada 5 min: código y datos del día al corriente (lo que subió GitHub)
  if [ $((ahora - ultimo_pull)) -gt 300 ]; then
    git fetch -q origin main && git reset -q --hard origin/main
    ultimo_pull=$ahora
  fi
  rapido=0
  if python3 scripts/update_data.py --fast; then
    if timeout 120 python3 scripts/update_data.py --lineups > /tmp/pickroll-vivo.log 2>&1; then
      cp data/titulares.json "$OUT/titulares.tmp" && mv "$OUT/titulares.tmp" "$OUT/titulares.json"
    fi
    rapido=1
  fi
  # NFL: marcador, DraftKings, Kalshi, inactivos y props (el script decide qué toca según la hora)
  if timeout 150 python3 scripts/nfl/vivo_nfl.py "$OUT" >> /tmp/pickroll-nfl.log 2>&1; then
    rapido=1
  fi
  tail -n 200 /tmp/pickroll-nfl.log > /tmp/pickroll-nfl.tmp 2>/dev/null && mv /tmp/pickroll-nfl.tmp /tmp/pickroll-nfl.log
  if [ "$rapido" = 1 ]; then sleep "$RAPIDO"; else sleep "$LENTO"; fi
done
