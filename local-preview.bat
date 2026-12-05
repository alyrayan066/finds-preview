@echo off
rem Double-click to open the Finds LOCAL preview (test data, never the live site). See LOCAL-PREVIEW.md.
cd /d "%~dp0"
title Finds LOCAL PREVIEW
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 tools\local\local_preview.py start %*
) else (
  python tools\local\local_preview.py start %*
)
pause
