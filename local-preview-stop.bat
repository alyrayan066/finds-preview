@echo off
rem Double-click to stop the local test database. Test data is kept.
cd /d "%~dp0"
title Finds LOCAL PREVIEW - stop
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 tools\local\local_preview.py stop %*
) else (
  python tools\local\local_preview.py stop %*
)
pause
