#!/usr/bin/env python3
"""Build the full-text search index for Shruti.

Writes one compact shard per text to data/search/<textId>.json. Each shard holds:
  sections: section ids used by the shard's passages
  docs:     [sectionIndex, passageId, label, kind] for every searchable passage
  terms:    folded word -> base64 delta-varint positional postings

Each positional posting holds, for every doc that contains the word: the doc
delta, the number of occurrences, and the position deltas within the doc. Word
positions count every indexed token in order, including stop words and
single-letter words, so quoted exact phrases work. Unquoted queries ignore stop
words in app.js.

Text comes from library.json (Gita, Upanishads), data/library/ bundles (Valmiki
Ramayana, Ramcharitmanas, Mahabharata), and data/texts/ (the other catalog texts).
Only non-heading passages with an id are indexed, using the translation text
plus the transliteration.

The Encyclopedia of Hinduism (data/eoh.json) gets one shard, data/search/eoh.json.
Its docs list holds the entry index for each entry, and its terms index the entry
word, note, and full text. Folding, word splitting, and the token rules must
match app.js.

Usage:
    python3 scripts/build_search_index.py
"""
import base64
import collections
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "search"

WORD_RE = re.compile(r"[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0900-\u097F]+")
TOKEN_RE = re.compile(r"^(?:[a-z0-9]+|[\u0900-\u097f]+)$")

# Keep in sync with STOP_WORDS in app.js.
STOP_WORDS = set(
    """a an the and or of to in is was were be been being that this these those it its
    he she they them his her their you your we our us me my i as at by for from on with
    not but if then than so such do does did done have has had will shall should would
    can could may might must there here when where who whom which what how why all any
    both each few more most other some no nor only own same too very just also into over
    under about up out off again further once during before after above below between
    through against because until while s t o""".split()
)

REPLACEMENTS = [
    ("sh", "s"), ("ch", "c"), ("kh", "k"), ("gh", "g"),
    ("th", "t"), ("dh", "d"), ("bh", "b"), ("ph", "p"),
    ("aa", "a"), ("ee", "i"), ("oo", "u"),
    ("ri", "r"), ("w", "v"),
]


def fold(s):
    out = s.lower()
    out = unicodedata.normalize("NFD", out)
    out = re.sub("[\u0300-\u036f]", "", out)
    for old, new in REPLACEMENTS:
        out = out.replace(old, new)
    return out


def encode_postings(records):
    """Delta-varint encode (doc_idx, positions) records, then base64.

    Each record is doc delta, position count, then position deltas.
    """
    prev_doc = 0
    buf = bytearray()

    def put(v):
        while v >= 0x80:
            buf.append((v & 0x7F) | 0x80)
            v >>= 7
        buf.append(v)

    for doc, positions in records:
        put(doc - prev_doc)
        prev_doc = doc
        put(len(positions))
        prev_pos = 0
        for pos in positions:
            put(pos - prev_pos)
            prev_pos = pos
    return base64.b64encode(bytes(buf)).decode("ascii")


def add_postings(raw, doc_idx, postings):
    """Add every indexed token of raw, with its position, to postings."""
    positions = collections.defaultdict(list)
    pos = 0
    for raw_word in WORD_RE.findall(raw or ""):
        word = fold(raw_word)
        if not word or not TOKEN_RE.match(word):
            continue
        positions[word].append(pos)
        pos += 1
    for word, pos_list in positions.items():
        postings[word].append((doc_idx, pos_list))


def build_shard(text_id, sections):
    """sections: list of (section_id, passages). Returns shard dict and doc count."""
    sec_ids = []
    docs = []
    postings = collections.defaultdict(list)
    for sec_id, passages in sections:
        for p in passages:
            pid = p.get("id")
            kind = p.get("kind") or "prose"
            if kind == "heading" or not pid:
                continue
            if sec_id not in sec_ids:
                sec_ids.append(sec_id)
            si = sec_ids.index(sec_id)
            doc_idx = len(docs)
            docs.append([si, pid, p.get("label") or "", kind])
            raw = (p.get("text") or "") + " " + (p.get("transliteration") or "")
            add_postings(raw, doc_idx, postings)
    terms = {w: encode_postings(recs) for w, recs in sorted(postings.items())}
    return {"v": 2, "sections": sec_ids, "docs": docs, "terms": terms}, len(docs)


def build_eoh_shard(entries):
    """Index the Encyclopedia of Hinduism entries. docs holds entry indexes."""
    docs = []
    postings = collections.defaultdict(list)
    for i, e in enumerate(entries):
        docs.append(i)
        raw = " ".join(x for x in (e.get("w"), e.get("n"), e.get("t")) if x)
        add_postings(raw, i, postings)
    terms = {w: encode_postings(recs) for w, recs in sorted(postings.items())}
    return {"v": 2, "docs": docs, "terms": terms}, len(docs)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
    library = json.loads((ROOT / "data" / "library.json").read_text(encoding="utf-8"))

    texts = []
    for t in catalog["texts"]:
        if t.get("bundle"):
            bundle = json.loads((ROOT / t["bundle"]).read_text(encoding="utf-8"))
            by_id = {s["id"]: s.get("passages", []) for s in bundle.get("sections", [])}
            sections = [(s["id"], by_id.get(s["id"], [])) for s in t["sections"]]
        else:
            sections = []
            for s in t["sections"]:
                data = json.loads((ROOT / "data" / "texts" / s["file"]).read_text(encoding="utf-8"))
                sections.append((s["id"], data.get("passages", [])))
        texts.append((t["id"], sections))
    for t in library["texts"]:
        sections = [(s["id"], s.get("passages", [])) for s in t["sections"]]
        texts.append((t["id"], sections))

    total_bytes = 0
    total_docs = 0
    total_terms = 0
    expected = set()
    for text_id, sections in texts:
        shard, ndocs = build_shard(text_id, sections)
        blob = json.dumps(shard, ensure_ascii=False, separators=(",", ":"))
        (OUT_DIR / (text_id + ".json")).write_text(blob, encoding="utf-8")
        expected.add(text_id + ".json")
        total_bytes += len(blob.encode("utf-8"))
        total_docs += ndocs
        total_terms += len(shard["terms"])

    eoh_entries = json.loads((ROOT / "data" / "eoh.json").read_text(encoding="utf-8")).get("entries", [])
    eoh_shard, eoh_docs = build_eoh_shard(eoh_entries)
    eoh_blob = json.dumps(eoh_shard, ensure_ascii=False, separators=(",", ":"))
    (OUT_DIR / "eoh.json").write_text(eoh_blob, encoding="utf-8")
    expected.add("eoh.json")
    eoh_bytes = len(eoh_blob.encode("utf-8"))

    for old in OUT_DIR.glob("*.json"):
        if old.name not in expected:
            old.unlink()
    print(
        f"search index: {len(texts)} text shards, {total_docs} passages, "
        f"{total_terms} term entries, {total_bytes / 1048576:.1f} MB"
    )
    print(
        f"encyclopedia shard: {eoh_docs} entries, "
        f"{len(eoh_shard['terms'])} term entries, {eoh_bytes / 1048576:.1f} MB"
    )


if __name__ == "__main__":
    main()
