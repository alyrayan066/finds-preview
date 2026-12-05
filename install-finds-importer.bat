@echo off
rem Puts a "Finds Importer" shortcut on your desktop. Run it again if you move this folder.
cd /d "%~dp0"
title Finds Importer - desktop shortcut
set "PYW="
set "PY="
for /f "delims=" %%X in ('where pyw 2^>nul') do if not defined PYW set "PYW=%%X"
for /f "delims=" %%X in ('where py 2^>nul') do if not defined PY set "PY=%%X"
if not defined PYW for /f "delims=" %%X in ('where pythonw 2^>nul') do if not defined PYW set "PYW=%%X"
if not defined PY for /f "delims=" %%X in ('where python 2^>nul') do if not defined PY set "PY=%%X"
if not defined PYW (
  echo Python isn't installed. Get it from https://www.python.org/downloads/
  echo During setup, tick "Add python.exe to PATH" and keep "tcl/tk" selected.
  pause
  exit /b 1
)
"%PY%" -c "import tkinter" >nul 2>nul
if errorlevel 1 (
  echo Your Python is missing tkinter, which the app window needs.
  echo Run the Python installer again, choose Modify, and tick "tcl/tk and IDLE".
  pause
  exit /b 1
)
"%PY%" -c "import PIL" >nul 2>nul
if errorlevel 1 (
  echo Installing Pillow so photos are resized for the web...
  "%PY%" -m pip install --user Pillow
)
set "FINDS_APP=%~dp0tools\importer\finds_desktop.pyw"
set "FINDS_ICON=%~dp0tools\importer\assets\finds.ico"
set "FINDS_DIR=%~dp0"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'Finds Importer.lnk')); $s.TargetPath=$env:PYW; $s.Arguments='\"'+$env:FINDS_APP+'\"'; $s.WorkingDirectory=$env:FINDS_DIR; $s.IconLocation=$env:FINDS_ICON; $s.Description='Invite Finds sellers and import their pieces'; $s.Save()"
if errorlevel 1 (
  echo The shortcut couldn't be created.
  pause
  exit /b 1
)
echo Done. Double-click "Finds Importer" on your desktop.
pause
