# shellcheck shell=bash
# Sourced by the other scripts. Finds a Node.js that MagicMirror supports
# (22.22.2+ in the 22 line, or 24 and newer) and puts it first on PATH,
# so an older or unsupported Node elsewhere on the Pi (e.g. v23) doesn't get used.

node_supported() {
	"$1" -e '
		const [a, b, c] = process.versions.node.split(".").map(Number);
		process.exit(a >= 24 || (a === 22 && (b > 22 || (b === 22 && c >= 2))) ? 0 : 1);
	' 2>/dev/null
}

use_supported_node() {
	local candidate
	for candidate in "$(command -v node 2>/dev/null)" /usr/bin/node /usr/local/bin/node; do
		[ -n "$candidate" ] && [ -x "$candidate" ] || continue
		if node_supported "$candidate"; then
			PATH="$(dirname "$candidate"):$PATH"
			export PATH
			hash -r
			return 0
		fi
	done
	return 1
}
