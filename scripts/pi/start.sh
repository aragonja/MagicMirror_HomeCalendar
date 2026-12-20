#!/usr/bin/env bash
# Starts the home screen in the desktop session and restarts it if it ever stops.
# The installer runs this when you log in. Logs go to ~/.home-screen.log.
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
LOG="$HOME/.home-screen.log"
LOCK="${XDG_RUNTIME_DIR:-/tmp}/home-screen.lock"

# Only one copy at a time
exec 9>"$LOCK"
flock -n 9 || exit 0

cd "$DIR" || exit 1
# shellcheck source=node-env.sh
source "$DIR/scripts/pi/node-env.sh"
use_supported_node || echo "No supported Node.js found. Run the installer again." >&2
rm -f "$HOME/.home-screen-stop"

# Keep the screen awake and unlocked (GNOME, as on Ubuntu Desktop)
if command -v gsettings >/dev/null 2>&1; then
	gsettings set org.gnome.desktop.session idle-delay 0 2>/dev/null
	gsettings set org.gnome.desktop.screensaver lock-enabled false 2>/dev/null
	gsettings set org.gnome.desktop.screensaver idle-activation-enabled false 2>/dev/null
	gsettings set org.gnome.settings-daemon.plugins.power sleep-inactive-ac-type "nothing" 2>/dev/null
	gsettings set org.gnome.desktop.notifications show-banners false 2>/dev/null
fi

if [ -n "${HOME_SCREEN_TARGET:-}" ]; then
	target="$HOME_SCREEN_TARGET"
elif [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
	target="start:x11"
else
	target="start:wayland"
fi

echo "--- $(date) session: type=${XDG_SESSION_TYPE:-unset} wayland=${WAYLAND_DISPLAY:-unset} x11=${DISPLAY:-unset} desktop=${XDG_CURRENT_DESKTOP:-unset} node=$(node -v)" >>"$LOG"

while true; do
	# Keep the log from growing forever
	if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 5000000 ]; then mv -f "$LOG" "$LOG.old"; fi
	echo "--- $(date) starting ($target)" >>"$LOG"
	node --run "$target" >>"$LOG" 2>&1
	echo "--- $(date) stopped with code $?, starting again in 5 seconds" >>"$LOG"
	[ -f "$HOME/.home-screen-stop" ] && { rm -f "$HOME/.home-screen-stop"; exit 0; }
	sleep 5
done
