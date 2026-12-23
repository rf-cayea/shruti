#!/usr/bin/env python3
"""Bundle the optional-offline library texts into data/library/.

Valmiki Ramayana (7 kandas), Ramcharitmanas, and the Mahabharata (18 parvas) are
core library texts, like the Bhagavad Gita and the Upanishads. Each text is
stored as one JSON file under data/library/, named with a short content hash. The app loads
one file when the text is opened. The reader stores it in the persistent
shruti-downloads cache only when the user clicks Download offline.

The script removes the per-section files of these texts under data/texts/,
adds "bundle" to their catalog entries, and removes the old "file" fields from
their catalog sections. It is safe to run again: existing up-to-date bundles
are kept.
"""
import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CATALOG_PATH = DATA / "catalog.json"
TEXTS = DATA / "texts"
LIBRARY_DIR = DATA / "library"


def is_library_text(text):
    """True for Valmiki Ramayana, Ramcharitmanas, and Mahabharata texts."""
    tid = text.get("id", "")
    if tid == "ramcharitmanas":
        return True
    if tid.startswith("mahabharata-"):
        return True
    return tid.startswith("ramayana-")


def write_catalog(catalog):
    CATALOG_PATH.write_text(
        json.dumps(catalog, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


def main():
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    built = 0
    total_bytes = 0
    for text in catalog["texts"]:
        if not is_library_text(text):
            continue
        tid = text["id"]
        old_bundle = text.get("bundle")
        if old_bundle and (ROOT / old_bundle).exists():
            total_bytes += (ROOT / old_bundle).stat().st_size
            built += 1
            continue

        sections = []
        for sec in text["sections"]:
            rel = sec.get("file")
            if not rel:
                raise SystemExit("Missing section file for %s/%s" % (tid, sec["id"]))
            data = json.loads((TEXTS / rel).read_text(encoding="utf-8"))
            sections.append({"id": sec["id"], "passages": data.get("passages", [])})

        blob = json.dumps(
            {"id": tid, "sections": sections},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        digest = hashlib.sha256(blob.encode("utf-8")).hexdigest()[:8]
        out = LIBRARY_DIR / ("%s.%s.json" % (tid, digest))
        out.write_text(blob, encoding="utf-8")

        for old in LIBRARY_DIR.glob(tid + ".*.json"):
            if old.name != out.name:
                old.unlink()
        sec_dir = TEXTS / tid
        if sec_dir.exists():
            shutil.rmtree(sec_dir)

        text["bundle"] = "data/library/" + out.name
        for sec in text["sections"]:
            sec.pop("file", None)
        total_bytes += out.stat().st_size
        built += 1
        print("  %-24s %s (%.2f MB)" % (tid, out.name, out.stat().st_size / 1048576))

    # Remove bundle files that no longer belong to a library text.
    wanted = set()
    for text in catalog["texts"]:
        if text.get("bundle"):
            wanted.add(Path(text["bundle"]).name)
    for path in LIBRARY_DIR.glob("*.json"):
        if path.name not in wanted:
            path.unlink()

    write_catalog(catalog)
    print("library bundles: %d texts, %.1f MB" % (built, total_bytes / 1048576))


if __name__ == "__main__":
    main()
