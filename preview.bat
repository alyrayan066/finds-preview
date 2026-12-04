@echo off
rem Double-click to preview the Finds website on this computer at http://localhost:5173
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serve.py %*
) else (
  python serve.py %*
)
pause
