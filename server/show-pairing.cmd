@echo off
rem Shows the address and pairing code to type into J.F.D.I. on each device.
cd /d "%~dp0"
node jfdi-sync.mjs --info
echo.
pause
