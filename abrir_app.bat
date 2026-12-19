@echo off
chcp 65001 >nul
title Props NBA - no cierres esta ventana
cd /d "%~dp0"
echo Abriendo Props NBA en tu navegador...
echo (Para cerrar la app, cierra esta ventana)
start "" "http://localhost:8000/"
python -m http.server 8000
if errorlevel 1 (
  echo.
  echo No se encontro Python. Instalalo desde python.org y marca "Add Python to PATH".
  pause
)
