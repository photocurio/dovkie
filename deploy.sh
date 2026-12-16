#!/bin/sh
# Copies Dovkie to the Pi and waits for it to come back up.
#
#   npm run deploy
#
# The Pi restarts Dovkie by itself when /opt/dovkie/.deployed changes (see
# pi/dovkie-restart.path), so no sudo is needed. Set DOVKIE_HOST to the Pi's
# user@address, and DOVKIE_URL if Dovkie isn't on port 80 there. Both can go
# in .env, which is copied to the Pi too.
set -e
cd "$(dirname "$0")"
ENV_FILE=
if [ -f .env ]; then
	. ./.env
	ENV_FILE=.env
fi
HOST=${DOVKIE_HOST:?Set DOVKIE_HOST=user@address in .env (see .env.example)}
URL=${DOVKIE_URL:-http://${HOST#*@}}

echo "Copying to $HOST:/opt/dovkie"
# COPYFILE_DISABLE keeps macOS metadata files out of the archive.
COPYFILE_DISABLE=1 tar czf - server.js public pi $ENV_FILE |
	ssh "$HOST" 'cd /opt/dovkie && rm -rf public pi && tar xzf - --warning=no-unknown-keyword && date > .deployed'

printf "Waiting for Dovkie to restart"
sleep 2
for i in 1 2 3 4 5 6 7 8 9 10; do
	if curl -s -m 3 -H "Content-Type: application/json" "$URL/jsonrpc.js" \
		-d '{"id":1,"method":"slim.request","params":["",["version","?"]]}' | grep -q '"_version"'; then
		echo
		echo "✓ Dovkie is up at $URL"
		exit 0
	fi
	printf "."
	sleep 1
done
echo
echo "✗ Dovkie didn't answer. On the Pi, check: journalctl -u dovkie -n 30"
exit 1
