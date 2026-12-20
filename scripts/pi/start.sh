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

# How to show the screen:
#   electron  MagicMirror's own window (default on bigger computers)
#   browser   MagicMirror runs as a server and Chromium shows it full screen. Much more dependable
#             on small Pis like the Pi 3, so it's the default when there's 1.5 GB of memory or less.
# Override by writing "electron" or "browser" into ~/.home-screen-mode.
CHROMIUM="${HOME_SCREEN_CHROMIUM:-$(command -v chromium-browser || command -v chromium || true)}"
MODE="${HOME_SCREEN_MODE:-$(cat "$HOME/.home-screen-mode" 2>/dev/null || true)}"
if [ "$MODE" != "electron" ] && [ "$MODE" != "browser" ]; then
	MEM_KB="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
	if [ "${MEM_KB:-0}" -lt 1500000 ] && [ -n "$CHROMIUM" ]; then MODE=browser; else MODE=electron; fi
fi
[ "$MODE" = "browser" ] && [ -z "$CHROMIUM" ] && MODE=electron
PROFILE="$HOME/.config/home-screen-browser"
# Extra switches for the window program, kept apart for Electron and Chromium
FLAGS="$HOME/.home-screen-$MODE-flags"

if [ -n "${HOME_SCREEN_TARGET:-}" ]; then
	target="$HOME_SCREEN_TARGET"
elif [ "$MODE" = "browser" ]; then
	target="server"
elif [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
	target="start:x11"
else
	target="start:wayland"
fi

# Shows the screen in Chromium once the server answers; returns when either one stops
run_browser() {
	node ./serveronly >>"$LOG" 2>&1 &
	local server=$!
	local tries=0
	until curl -s -o /dev/null "http://localhost:8080/"; do
		tries=$((tries + 1))
		if [ "$tries" -gt 90 ] || ! kill -0 "$server" 2>/dev/null; then
			kill "$server" 2>/dev/null
			return 1
		fi
		sleep 2
	done
	# Chromium remembers a crash and offers to restore; tell it the last run ended fine
	sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$PROFILE/Default/Preferences" 2>/dev/null
	# The screen's size, so the window fills it even before the desktop's window manager steps in
	local size=()
	local wh
	wh="$(xrandr 2>/dev/null | awk '/\*/ {print $1; exit}' | tr x ,)"
	[ -n "$wh" ] && size=("--window-position=0,0" "--window-size=$wh")
	"$CHROMIUM" --kiosk --app="http://localhost:8080/" --user-data-dir="$PROFILE" "${size[@]}" \
		--noerrdialogs --disable-infobars --no-first-run --password-store=basic \
		--disable-session-crashed-bubble --disable-features=Translate --check-for-update-interval=31536000 \
		--home-screen-browser "${extra[@]}" >>"$LOG" 2>&1 &
	local browser=$!
	wait -n "$server" "$browser"
	local code=$?
	kill "$server" "$browser" 2>/dev/null
	wait "$server" "$browser" 2>/dev/null
	return "$code"
}

echo "--- $(date) session: type=${XDG_SESSION_TYPE:-unset} wayland=${WAYLAND_DISPLAY:-unset} x11=${DISPLAY:-unset} desktop=${XDG_CURRENT_DESKTOP:-unset} node=$(node -v) mode=$MODE" >>"$LOG"

while true; do
	# Keep the log from growing forever
	if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 5000000 ]; then mv -f "$LOG" "$LOG.old"; fi
	echo "--- $(date) starting ($target)" >>"$LOG"
	# Extra Electron or Chromium switches, one line, e.g. "--disable-gpu" (written below if the graphics chip fails)
	extra=()
	[ -f "$FLAGS" ] && read -r -a extra <"$FLAGS"
	if [ "$MODE" = "browser" ] && [ -z "${HOME_SCREEN_TARGET:-}" ]; then
		run_browser
	else
		node --run "$target" -- "${extra[@]}" >>"$LOG" 2>&1
	fi
	code=$?
	echo "--- $(date) stopped with code $code, starting again in 5 seconds" >>"$LOG"
	# Older Pis (like the Pi 3) can't always use the graphics chip; draw without it from now on
	if tail -n 60 "$LOG" | grep -q "GPU process isn't usable" && ! grep -q -- "--disable-gpu" "$FLAGS" 2>/dev/null; then
		echo "--disable-gpu" >"$FLAGS"
		echo "--- graphics chip failed; using --disable-gpu from now on (delete $FLAGS to undo)" >>"$LOG"
	fi
	[ -f "$HOME/.home-screen-stop" ] && { rm -f "$HOME/.home-screen-stop"; exit 0; }
	sleep 5
done
