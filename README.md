<p align="center">
  <img src="resources/icon.png" width="96" alt="Nova logo">
</p>

<h1 align="center">Nova</h1>

<p align="center">
  Everything you open every day, in one sleek window that greets you when you sign in.<br>
  <a href="https://oaukie.github.io/nova/"><b>Download for Windows</b></a>
</p>

![Nova's window with pinned apps, game covers, websites, a now-playing bar, and system stats](docs/assets/hub.jpg)

Nova is a launcher hub for Windows 10 and 11. Pin your apps, games, websites, and folders into sections, then
open anything with a click or by typing its name. It's a normal app window with Windows 11 frosted glass. It
doesn't replace the Start menu, the taskbar, or your desktop.

## Features

- **Pin anything:** desktop and Store apps (with their real icons), websites, folders, and files.
- **Your games, with real covers:** finds installed Steam and Epic Games titles and uses their library art, with
  Steam hours played on each cover and a spotlight for the game you played last (or "Surprise me").
- **See what's open:** a glowing dot on tiles whose app or game is running.
- **Type to launch anything:** start typing anywhere. Nova searches your tiles, every app and game on your PC, and
  falls back to a web search (Google, Bing, or DuckDuckGo). Press Enter to open the top match.
- **Now playing:** see and control what's playing in Spotify, YouTube, and other media apps. Drag the seek bar or
  scroll on the card to skip through a song; shuffle and repeat when the app supports them.
- **Jump back in:** a row of the tiles you open most.
- **Widgets:** clock and greeting, live CPU / memory / GPU / disk, a focus timer, to-do and notes.
- **Quick setup:** the first launch walks you through pinning your apps, games, and sites.
- **Updates itself** from this repo's releases.
- **Opens when you sign in**, and **Ctrl+Alt+O** brings it forward from anywhere.
- **Make it yours:** drag tiles between sections, rename anything, pick an accent color, tile size, and a solid,
  frosted-glass, or picture background.
- **Back up and restore** your layout to a file.

## Install

Download the latest installer from the [Nova page](https://oaukie.github.io/nova/) or the
[Releases](https://github.com/oAukie/nova/releases/latest) tab and run it. It installs for your user only (no admin
needed) and adds Start menu and desktop shortcuts.

Nova isn't code-signed yet, so Windows may show **"Windows protected your PC"** the first time. Click
**More info → Run anyway**.

To uninstall: **Settings → Apps → Installed apps → Nova → Uninstall**. Your layout stays in `%APPDATA%\Nova` in case
you reinstall; delete that folder to remove it too.

## Privacy

Nova runs on your PC and has no accounts or analytics. It only goes online to fetch a website's icon when you pin
it, to download Epic Games cover art, and to check GitHub for Nova updates. A web search is only sent when you press
Enter on it.

## Build from source

Requires Node.js 22 or newer on Windows.

```powershell
npm install
npm run dev        # run with hot reload
npm run build:win  # build the installer into dist\
```

Built with Electron, React, TypeScript, Tailwind CSS, and Motion.

## License

[MIT](LICENSE)
