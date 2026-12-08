@echo off
rem Sets up J.F.D.I. sync on this PC. Double-click to run.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"
if errorlevel 1 pause
