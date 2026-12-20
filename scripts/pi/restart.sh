#!/usr/bin/env bash
# Restarts the home screen, e.g. after changing config/config.js.
# start.sh notices it stopped and starts it again within a few seconds.
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
rm -f "$HOME/.home-screen-stop"
if pkill -u "$(id -u)" -f "^$DIR/node_modules/electron/dist/electron js/electron.js|--home-screen-browser"; then
	echo "Restarting the screen. It comes back in about 10 seconds."
elif pgrep -f "scripts/pi/start.sh" >/dev/null; then
	echo "The screen is starting already."
else
	echo "The screen isn't running. Starting it."
	nohup "$DIR/scripts/pi/start.sh" >/dev/null 2>&1 &
fi
