@echo off
rem Drag a product JSON file onto this file to import it into the LOCAL test database.
cd /d "%~dp0"
title Finds LOCAL PREVIEW - import
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 tools\local\local_preview.py import %*
) else (
  python tools\local\local_preview.py import %*
)
pause
