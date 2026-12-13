# Dovkie

A small web player for [Lyrion Music Server](https://lyrion.org). It shows
releases and radio, and every page has its own URL, so reloading or
bookmarking a page brings you back to it.

- `/`: six random releases, with Load more
- `/releases`: every release, sortable by title, artist or year (`?sort=artist`)
- `/release/<id>`: cover, tracks, Play and Add to queue
- `/radio`: live streams from Lyrion Favorites, then downloaded shows
- `/radio/<id>`: a show's episodes, newest first, each with its song list

A bar at the bottom of every page shows what's playing, with previous/next,
back and forward 30 seconds, seek, volume, and a switch between players. For
radio episodes it also shows the song that's on, from the episode's song list.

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
- `bar.js`: the player bar; asks Lyrion for status every 2 seconds
- `lms.js`: Lyrion API calls; loads the whole album list once

## Run it

Needs Node 18 or newer.

```bash
LMS=http://192.168.4.38:9000 PORT=8080 node server.js
```

`LMS` defaults to `http://127.0.0.1:9000` (Lyrion on the same machine) and
`PORT` to 8080.

Dovkie only answers to `localhost`, `dovkie.local`, `<hostname>.local` and
its own IP addresses, and only accepts API requests sent as JSON from its own
pages. That stops other websites from controlling your players through it. To
use another name, list it in `DOVKIE_HOSTS` (comma-separated).

On a Mac, macOS may block Node from reaching other machines on your network
(`EHOSTUNREACH`). Allow your terminal app under System Settings → Privacy &
Security → Local Network.

## Genre tagger (on the Mac)

`tagger/` is a separate page that runs on your Mac, not the Pi. It sets the
genre on whole albums by drag and drop, using only the genres listed in
`tagger/genres.json`.

```
pip3 install --user mutagen   # once: the library that reads and writes tags
npm run tagger                # then open http://localhost:8090
```

- Drag an album onto a genre, or select albums and click a genre. Click an
  artist's name to select all of their albums.
- Albums with no genre, mixed genres, or a genre outside your list are shown
  first.
- It writes the genre tag into the files in `~/Documents/Music` (set `MUSIC`
  to use another folder) and changes nothing else. The `Radio` folder is left
  alone.
- Syncthing copies the changes to the Pi. Then press **Look for new and
  changed music** on Dovkie's Admin page.
- It only listens on this Mac (127.0.0.1), and only answers its own page.

## Install on the Pi

These steps are needed once. They assume the Pi is at `192.168.4.38` with
user `peter`; set `DOVKIE_HOST=user@address` to deploy elsewhere.

**On your Mac**, so deploys don't ask for a password:

```bash
ssh-copy-id peter@192.168.4.38
```

**On the Pi**, install Node and Avahi's tools, and make the install folder
yours:

```bash
sudo apt install -y nodejs avahi-utils
sudo mkdir -p /opt/dovkie && sudo chown peter:peter /opt/dovkie
```

**On your Mac**, copy Dovkie over (it says Dovkie didn't answer the first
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

Then open `http://dovkie.local`, or `http://192.168.4.38` on devices that
don't resolve `.local` names (some Android phones and Windows PCs).

On the Pi, Dovkie listens on port 80 (plain HTTP). `dovkie-mdns` announces
the name `dovkie.local` alongside the Pi's own hostname.

## Deploy

```bash
npm run deploy
```

This copies `server.js`, `public/` and `pi/` to `/opt/dovkie` on the Pi,
then writes `/opt/dovkie/.deployed`. A systemd watcher
(`dovkie-restart.path`) sees that file change and restarts Dovkie, so no sudo
is needed. The script waits until Dovkie answers and prints ✓ or ✗.

If you change a file in `pi/`, copy it into `/etc/systemd/system/` again and
run `sudo systemctl daemon-reload`.

There's no login: anyone on your network can use it, as with Lyrion itself.
Don't expose it to the internet.
