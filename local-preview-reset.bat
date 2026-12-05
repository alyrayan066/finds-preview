@echo off
rem Double-click to delete all local test data and create it fresh. The live site is not affected.
cd /d "%~dp0"
title Finds LOCAL PREVIEW - reset test data
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 tools\local\local_preview.py reset %*
) else (
  python tools\local\local_preview.py reset %*
)
pause
