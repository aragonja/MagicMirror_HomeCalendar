#!/usr/bin/env bash
# Closes the home screen so you can use the desktop. Start it again with restart.sh, or reboot.
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
touch "$HOME/.home-screen-stop"
if pkill -u "$(id -u)" -f "^$DIR/node_modules/electron/dist/electron js/electron.js|--home-screen-browser"; then
	echo "Closing the screen. Run restart.sh (or reboot) to bring it back."
else
	rm -f "$HOME/.home-screen-stop"
	echo "The screen isn't running."
fi
