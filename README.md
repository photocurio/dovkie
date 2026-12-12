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

On a Mac, macOS may block Node from reaching other machines on your network
(`EHOSTUNREACH`). Allow your terminal app under System Settings → Privacy &
Security → Local Network.

## Install on the Pi

On the Pi that runs Lyrion:

```bash
sudo apt install nodejs
sudo mkdir -p /opt/dovkie
sudo cp -r server.js public /opt/dovkie/
sudo cp pi/dovkie.service /etc/systemd/system/
sudo systemctl enable --now dovkie
```

Then open `http://<pi address>:8080`. To update, copy the files again and
run `sudo systemctl restart dovkie`.

There's no login: anyone on your network can use it, as with Lyrion itself.
Don't expose it to the internet.
