#!/usr/bin/env python3
"""Stamp the Shruti service worker with a version derived from app files and data.

The version is a hash of the app shell files, icons, fonts and everything under
data/, as tracked by git. When any of them changes, the version in sw.js changes, so the
browser sees a new service worker and the app shows its update prompt.

Usage:
    python3 scripts/stamp_sw.py          # update sw.js in place
    python3 scripts/stamp_sw.py --check  # exit 1 if sw.js is out of date

Enable the pre-commit hook once per clone:
    git config core.hooksPath .githooks
"""
import hashlib
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SW = ROOT / "sw.js"
VERSION_RE = re.compile(r"const VERSION = '[^']*';")
VERSION_PREFIX = "shruti-"

# Paths whose contents decide the service worker version (sw.js itself is excluded).
WATCHED = ["index.html", "styles.css", "app.js", "manifest.webmanifest", "icons", "fonts", "data"]


def tracked_files():
    out = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "-z", "--"] + WATCHED,
        check=True,
        stdout=subprocess.PIPE,
    ).stdout
    paths = [p for p in out.decode("utf-8").split("\0") if p]
    return sorted(set(paths))


def compute_version():
    digest = hashlib.sha256()
    for rel in tracked_files():
        path = ROOT / rel
        if not path.is_file():
            continue
        digest.update(rel.encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return VERSION_PREFIX + digest.hexdigest()[:12]


def main():
    check_only = "--check" in sys.argv[1:]
    text = SW.read_text(encoding="utf-8")
    match = VERSION_RE.search(text)
    if not match:
        print("stamp_sw: could not find 'const VERSION' in sw.js", file=sys.stderr)
        return 2
    current = match.group(0)[len("const VERSION = '"):-2]
    wanted = compute_version()
    if current == wanted:
        print(f"stamp_sw: sw.js version is current ({wanted})")
        return 0
    if check_only:
        print(f"stamp_sw: sw.js version {current} is stale; expected {wanted}", file=sys.stderr)
        return 1
    SW.write_text(VERSION_RE.sub(f"const VERSION = '{wanted}';", text, count=1), encoding="utf-8")
    print(f"stamp_sw: sw.js version {current} -> {wanted}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
