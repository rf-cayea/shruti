#!/usr/bin/env python3
"""Build the Monier-Williams dictionary shards in data/dict/.

Source:
  * sa-head/en-entries/mw-cologne/mw-cologne.babylon from
    github.com/indic-dict/stardict-sanskrit (master branch).
  * The dictionary text is Monier-Williams, A Sanskrit-English Dictionary
    (1899), from Cologne Digital Sanskrit Dictionaries, CC BY-SA 4.0.

Usage:
    python3 scripts/build_dictionary.py
    python3 scripts/build_dictionary.py --source /path/to/mw-cologne.babylon
"""
import argparse
import html
import json
import re
import sys
import tempfile
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "dict"
CACHE = Path(tempfile.gettempdir()) / "shruti-reference" / "mw-cologne.babylon"
RAW_URL = ("https://raw.githubusercontent.com/indic-dict/stardict-sanskrit/"
           "master/sa-head/en-entries/mw-cologne/mw-cologne.babylon")
UA = "ShrutiStudyBuilder/1.0 (offline PWA dictionary build)"
LICENSE = "CC BY-SA 4.0 (digital dictionary text); original dictionary public domain"
SOURCE = ("Monier-Williams, A Sanskrit-English Dictionary (1899), via Cologne Digital "
          "Sanskrit Dictionaries; Stardict files from github.com/indic-dict/stardict-sanskrit "
          "(sa-head/en-entries/mw-cologne).")

ACCENT_RE = re.compile(r"[\u0951-\u0954\u1cd0-\u1cff]")
LINK_RE = re.compile(r'<a\b[^>]*href="https://dub\.sh/[^"]*"[^>]*>.*?</a>', re.I | re.S)
BR_RE = re.compile(r"<br\s*/?>", re.I)
TAG_RE = re.compile(r"<[^>]+>")


def clean_html(text):
    text = ACCENT_RE.sub("", text or "")
    text = BR_RE.sub("\n", text)
    text = LINK_RE.sub("", text)
    text = TAG_RE.sub("", text)
    text = html.unescape(text)
    lines = []
    for line in text.split("\n"):
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            lines.append(line)
    return "\n".join(lines)


def clean_head(text):
    text = ACCENT_RE.sub("", text or "")
    text = re.sub(r"\s+", " ", text).strip()
    alts = []
    seen = set()
    for alt in text.split("|"):
        alt = alt.strip()
        if alt and alt not in seen:
            seen.add(alt)
            alts.append(alt)
    return "|".join(alts), alts


def fetch_source():
    if CACHE.exists():
        return CACHE
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    print("Downloading mw-cologne.babylon (about 72 MB) ...")
    req = urllib.request.Request(RAW_URL, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=240) as r:
        CACHE.write_bytes(r.read())
    return CACHE


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default="")
    args = parser.parse_args()
    if args.source:
        source = Path(args.source)
    elif Path("/tmp/stardict-sanskrit/sa-head/en-entries/mw-cologne/mw-cologne.babylon").exists():
        source = Path("/tmp/stardict-sanskrit/sa-head/en-entries/mw-cologne/mw-cologne.babylon")
    else:
        source = fetch_source()
    raw = source.read_text(encoding="utf-8", errors="replace")
    blocks = raw.split("\n\n")

    grouped = defaultdict(list)
    seen_defs = defaultdict(set)
    skipped = 0
    for block in blocks[1:]:
        block = block.strip("\n")
        if not block:
            continue
        lines = block.split("\n")
        if len(lines) < 2:
            skipped += 1
            continue
        head, alts = clean_head(lines[0])
        body = clean_html("\n".join(lines[1:]))
        if not head or not body or not alts:
            skipped += 1
            continue
        if body in seen_defs[head]:
            continue
        seen_defs[head].add(body)
        grouped[head].append(body)

    shards = defaultdict(list)
    form_count = 0
    for head, defs in grouped.items():
        alts = head.split("|")
        form_count += len(alts)
        text = "\n\n".join(defs)
        initials = []
        for alt in alts:
            ch = ACCENT_RE.sub("", alt)[:1]
            if ch and ch not in initials:
                initials.append(ch)
        for ch in initials:
            shards[ch].append([head, text])

    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("d*.json"):
        old.unlink()

    files = {}
    total_bytes = 0
    for ch in sorted(shards):
        entries = sorted(shards[ch], key=lambda x: x[0])
        filename = "d%04x.json" % ord(ch)
        blob = json.dumps({"char": ch, "entries": entries},
                          ensure_ascii=False, separators=(",", ":"))
        path = OUT / filename
        path.write_text(blob, encoding="utf-8")
        files[ch] = filename
        total_bytes += path.stat().st_size

    manifest = {
        "source": SOURCE,
        "license": LICENSE,
        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        "headwords": len(grouped),
        "forms": form_count,
        "files": files,
    }
    (OUT / "index.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    total_bytes += (OUT / "index.json").stat().st_size

    print("headword fields=%d  forms=%d  shards=%d  skipped=%d"
          % (len(grouped), form_count, len(files), skipped))
    print("dictionary bytes=%d (%.1f MB)" % (total_bytes, total_bytes / 1024 / 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
