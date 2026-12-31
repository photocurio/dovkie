# Dovkie

A small web player for [Lyrion Music Server](https://lyrion.org). It shows
releases and radio, and every page has its own URL, so reloading or
bookmarking a page brings you back to it.

![Dovkie's home page, with the players panel open](docs/screenshot.jpg)

- `/`: six random releases, with Load more
- `/releases`: every release, sortable by title, artist or year (`?sort=artist`),
  or grouped by genre (`?sort=genre`), with untagged albums first
- `/release/<id>`: cover, tracks, Play and Add to queue
- `/radio`: live streams from Lyrion Favorites, then downloaded shows
- `/radio/<id>`: a show's episodes, newest first, each with its song list
- `/now`: what's playing, with track details and lyrics (or a radio episode's song
  list). Click the track in the player bar to open it
- `/admin`: library totals, and buttons to rescan the library

A bar at the bottom of every page shows what's playing, with previous/next,
back and forward 30 seconds, and seek. Its speaker button opens a panel to
switch players and set the selected player's volume. For radio episodes the bar
also shows the song that's on, from the episode's song list.

While playback is paused or stopped, the bar has an ✕ that dismisses it. The
queue isn't touched. The bar comes back when playback starts, from Dovkie or
anywhere else, or with the note button in the header.

[WiiM](https://www.wiimhome.com) players also get EQ buttons in that panel.
Dovkie talks to the WiiM directly for these, since Lyrion can't set its EQ.

Lyrics come from the track's own tags. For tracks without any, Dovkie asks
Lyrion's Music and Artist Information plugin, if it's installed, which looks them
up online.

Albums in the genre **Radio** are treated as radio shows; everything else is
a release. Live streams are the Favorites that aren't library albums.

Material and Lyrion's other skins keep working alongside it.

## How it works

`server.js` is a Node server with no dependencies. It serves the app in
`public/` for every page path and passes `/jsonrpc.js` and artwork requests
through to Lyrion, so the browser only talks to one address. The app is
plain JavaScript modules with no build step:

- `app.js`: the router (path → page function) and link handling
- `pages.js`: one function per page
- `now.js`: the Now Playing page
- `bar.js`: the player bar; asks Lyrion for status every 2 seconds
- `lms.js`: Lyrion API calls; loads the whole album list once

## Run it

Needs Node 18 or newer.

```bash
LMS=http://192.168.1.50:9000 PORT=8080 node server.js
```

`LMS` defaults to `http://127.0.0.1:9000` (Lyrion on the same machine) and
`PORT` to 8080. `WIIM_EQ` lists the EQ buttons for WiiM players, by preset
name: `WIIM_EQ="Flat,Radio=my radio preset"` shows **Flat** and **Radio**. The
default is `Flat,Spoken Word`.

With Node 20.12 or newer, settings can go in a `.env` file instead; copy
`.env.example` to start. On older versions, set them in the environment.

Dovkie only answers to `localhost`, `dovkie.local`, `<hostname>.local` and
its own IP addresses, and only accepts API requests sent as JSON from its own
pages. That stops other websites from controlling your players through it. To
use another name, list it in `DOVKIE_HOSTS` (comma-separated).

On a Mac, macOS may block Node from reaching other machines on your network
(`EHOSTUNREACH`). Allow your terminal app under System Settings → Privacy &
Security → Local Network.

## Install on the Pi

These steps are needed once. They assume Lyrion runs on the same Pi, and that
the Pi is at `192.168.1.50` with user `pi`; use your own address and user.

**On your computer**, copy `.env.example` to `.env` and set `DOVKIE_HOST`.
Then set up an SSH key, so deploys don't ask for a password:

```bash
ssh-copy-id pi@192.168.1.50
```

**On the Pi**, install Node and Avahi's tools, and make the install folder
yours:

```bash
sudo apt install -y nodejs avahi-utils
sudo mkdir -p /opt/dovkie && sudo chown $USER: /opt/dovkie
```

**On your computer**, copy Dovkie over (it says Dovkie didn't answer the first
time; that's expected):

```bash
npm run deploy
```

**On the Pi**, install and start the services:

```bash
sudo cp /opt/dovkie/pi/dovkie*.service /opt/dovkie/pi/dovkie-restart.path /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dovkie dovkie-restart.path dovkie-mdns
```

Then open `http://dovkie.local`, or `http://192.168.1.50` on devices that
don't resolve `.local` names (some Android phones and Windows PCs).

On the Pi, Dovkie listens on port 80 (plain HTTP). `dovkie-mdns` announces
the name `dovkie.local` alongside the Pi's own hostname.

## Deploy

```bash
npm run deploy
```

This copies `server.js`, `public/`, `pi/` and your `.env` to `/opt/dovkie` on the Pi,
then writes `/opt/dovkie/.deployed`. A systemd watcher
(`dovkie-restart.path`) sees that file change and restarts Dovkie, so no sudo
is needed. The script waits until Dovkie answers and prints ✓ or ✗.

If you change a file in `pi/`, copy it into `/etc/systemd/system/` again and
run `sudo systemctl daemon-reload`.

There's no login: anyone on your network can use it, as with Lyrion itself.
Don't expose it to the internet.

## License

MIT
