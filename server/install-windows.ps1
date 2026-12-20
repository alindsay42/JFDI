# Sets up J.F.D.I. sync on this PC: lets the tablet and phone reach it, starts it whenever you sign in,
# starts it now, and shows the address and pairing code to type into the app.
# Run it by double-clicking install.cmd.
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js isn't installed. Install it from https://nodejs.org (the LTS version), or run:"
  Write-Host "    winget install OpenJS.NodeJS.LTS"
  Write-Host "then run this again."
  Read-Host "Press Enter to close"
  exit 1
}

# Files unzipped from a download are marked as from the internet; clear that so Windows doesn't ask at every sign-in
Get-ChildItem -Path $here -File | Unblock-File

# The firewall: devices on the home network may reach port 8765 (asks for permission once)
if (-not (Get-NetFirewallRule -DisplayName "J.F.D.I. sync" -ErrorAction SilentlyContinue)) {
  Write-Host "Allowing the tablet and phone through the Windows firewall (Windows will ask for permission)..."
  Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -Command "New-NetFirewallRule -DisplayName ''J.F.D.I. sync'' -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Any -RemoteAddress LocalSubnet"'
}

# Start at sign-in, with no window
$startup = [Environment]::GetFolderPath("Startup")
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $startup "J.F.D.I. sync.lnk"))
$shortcut.TargetPath = "wscript.exe"
$shortcut.Arguments = "`"$(Join-Path $here 'start-hidden.vbs')`""
$shortcut.WorkingDirectory = $here
$shortcut.Save()

# Stop the copy that's running, if any, so an updated one takes over
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like '*jfdi-sync.mjs*' -and $_.CommandLine -notlike '*--info*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 1

# Start it now
Start-Process wscript.exe -ArgumentList "`"$(Join-Path $here 'start-hidden.vbs')`""
Start-Sleep -Seconds 2

Write-Host ""
Write-Host "Done. J.F.D.I. sync now starts whenever you sign in to Windows."
node (Join-Path $here "jfdi-sync.mjs") --info
Write-Host ""
Write-Host "Type the address and pairing code into J.F.D.I. on each device: Settings, then Sync with the home PC (or Connect to the home PC on a new device)."
Write-Host "To see them again later, double-click show-pairing.cmd."
Read-Host "Press Enter to close"
