"""Turn on GDM automatic login for one user.

Usage: python3 gdm_autologin.py /etc/gdm3/custom.conf USER

Puts AutomaticLoginEnable/AutomaticLogin under [daemon], replacing any earlier
(or commented-out) lines for them, and leaves the rest of the file alone.
"""

import re
import sys


def set_autologin(text, user):
    lines = [
        line
        for line in text.splitlines()
        if not re.match(r"^\s*#?\s*AutomaticLogin(Enable)?\s*=", line)
    ]
    wanted = ["AutomaticLoginEnable=true", f"AutomaticLogin={user}"]
    for i, line in enumerate(lines):
        if line.strip() == "[daemon]":
            lines[i + 1 : i + 1] = wanted
            break
    else:
        lines = ["[daemon]", *wanted, ""] + lines
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    path, user = sys.argv[1], sys.argv[2]
    if not re.fullmatch(r"[a-z_][a-z0-9_.-]*\$?", user):
        sys.exit(f"Unexpected user name: {user}")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    with open(path, "w", encoding="utf-8") as f:
        f.write(set_autologin(text, user))
