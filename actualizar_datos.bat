@echo off
chcp 65001 >nul
title Props NBA - actualizar datos
cd /d "%~dp0"
echo Instalando/revisando nba_api...
python -m pip install -q -r requirements.txt
echo.
echo Descargando estadisticas de NBA.com (tarda 1-2 minutos)...
python scripts\update_data.py
if errorlevel 1 (
  echo.
  echo Hubo un error al descargar. Revisa tu internet e intenta de nuevo.
  pause
  exit /b
)
echo.
if not exist ".git" goto fin
choice /c SN /m "Subir los datos a GitHub para verlos en el celular? (S/N)"
if errorlevel 2 goto fin
git add data/nba.json
git commit -m "Datos NBA %date%"
git push
:fin
echo.
echo Listo.
pause
