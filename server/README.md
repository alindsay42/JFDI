# J.F.D.I. sync, for the home PC

Keeps the household's master copy of J.F.D.I. on this PC, and swaps changes with the app on the tablet, phone
and the PC's own browser over the home Wi-Fi. Each device keeps working without it; whatever's changed goes
across the next time the app is open while this PC is on.

## Setting up (once)

1. Install Node.js (the LTS version) from https://nodejs.org, or run `winget install OpenJS.NodeJS.LTS`.
2. Unzip this folder somewhere it can stay, such as `Documents\JFDI sync`.
3. Double-click `install.cmd`. Say yes when Windows asks about the firewall. It starts the sync program now and at every sign-in, and shows an address and pairing code.
4. In J.F.D.I. on each device, open **Settings**, then **Sync with the home PC** (on a new device, **Connect to the home PC** on the first screen), and type them in. On this PC
   itself, use `127.0.0.1:8765`. Connect the tablet first, since it has the data.

Give the PC a fixed address in your router's settings (often called a DHCP reservation), so the tablet can
always find it.

## Day to day

- `show-pairing.cmd` shows the address and pairing code again.
- If you move this folder, run `install.cmd` again so it still starts at sign-in.
- To update it, download the sync program again, unzip it over this folder (replacing the files), and run
  `install.cmd`. It stops the old one and starts the new. Your data stays.
- `data\` holds each app's data (`jfdi.json` is the real app; the test copy and test versions have their own
  files), `data\backups\` a copy a day for the last 30 days, and `data\sync.log` what the program has done.
- To stop it starting at sign-in, delete `J.F.D.I. sync` from the Startup folder (Win+R, `shell:startup`).

The program has no dependencies beyond Node.js. Its code is `jfdi-sync.mjs`.
