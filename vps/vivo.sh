#!/usr/bin/env bash
# Pick&Roll · datos en vivo desde la VPS
# Lee titulares, líneas de DraftKings (vía ESPN) y Kalshi cada ~15 s cuando hay partido
# en juego o por empezar, y deja data/titulares.json en /var/www/pickroll para que la app lo lea.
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
  if python3 scripts/update_data.py --fast; then
    if timeout 120 python3 scripts/update_data.py --lineups > /tmp/pickroll-vivo.log 2>&1; then
      cp data/titulares.json "$OUT/titulares.tmp" && mv "$OUT/titulares.tmp" "$OUT/titulares.json"
    fi
    sleep "$RAPIDO"
  else
    sleep "$LENTO"
  fi
done
