#!/usr/bin/env python3
"""Build data/library.json for the Shruti study PWA.

Sources:
  * Bhagavad Gita - Shri Purohit Swami (1935), fallback Swami Sivananda,
    via https://chiragmirani.github.io/gita-quotes/data.json
  * The Principal Upanishads - F. Max Muller (SBE 1 & 15, 1879/1884),
    via https://dharmasthan.in/books/principal-upanishads
  * Isha Upanishad Sanskrit - scripts/isha_sanskrit.json
    (DharmicData / IIT Kanpur, ODbL)
  * Upanishad Sanskrit and transliteration (11 Upanishads plus Isha) -
    scripts/upanishad_sanskrit.json, from github.com/vedicscriptures/upanishads
    (GPL-3.0); see metadata notes for coverage limits.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "library.json"
ISHA_SANSKRIT = ROOT / "scripts" / "isha_sanskrit.json"
UPANISHAD_SANSKRIT = ROOT / "scripts" / "upanishad_sanskrit.json"

GITA_URL = "https://chiragmirani.github.io/gita-quotes/data.json"
DHARM_BOOK = "https://dharmasthan.in/api/books/principal-upanishads"
UA = "ShrutiStudyBuilder/1.0 (offline PWA data build)"


def fetch(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


GITA_CHAPTERS = [
    ("Arjuna Visada Yoga", "The Despondency of Arjuna"),
    ("Sankhya Yoga", "The Yoga of Knowledge"),
    ("Karma Yoga", "The Yoga of Action"),
    ("Jnana Karma Sannyasa Yoga", "The Yoga of Knowledge and Action"),
    ("Karma Sannyasa Yoga", "The Yoga of Renunciation"),
    ("Dhyana Yoga", "The Yoga of Meditation"),
    ("Jnana Vijnana Yoga", "The Yoga of Knowledge and Realization"),
    ("Aksara Brahma Yoga", "The Yoga of the Imperishable Brahman"),
    ("Raja Vidya Raja Guhya Yoga", "The Yoga of Royal Knowledge and Royal Secret"),
    ("Vibhuti Yoga", "The Yoga of Divine Glories"),
    ("Visvarupa Darsana Yoga", "The Yoga of the Vision of the Universal Form"),
    ("Bhakti Yoga", "The Yoga of Devotion"),
    ("Ksetra Ksetrajna Vibhaga Yoga", "The Yoga of the Field and the Knower of the Field"),
    ("Gunatraya Vibhaga Yoga", "The Yoga of the Three Gunas"),
    ("Purusottama Yoga", "The Yoga of the Supreme Person"),
    ("Daivasura Sampad Vibhaga Yoga", "The Yoga of the Divine and Demonic Natures"),
    ("Sraddhatraya Vibhaga Yoga", "The Yoga of the Threefold Faith"),
    ("Moksa Sannyasa Yoga", "The Yoga of Liberation through Renunciation"),
]

UPANISHAD_META = {
    "isha-upanishad": ("Shukla Yajurveda", "The Lord pervades all that moves. Enjoy by giving up; do not covet another's wealth."),
    "kena-upanishad": ("Samaveda", "Who sends the mind on its errand? An inquiry into the power behind mind and senses."),
    "katha-upanishad": ("Krishna Yajurveda", "Naciketas questions Death about the Self and what survives death."),
    "prashna-upanishad": ("Atharvaveda", "Six seekers ask the sage Pippalada about creation, breath, sleep, and the Self."),
    "mundaka-upanishad": ("Atharvaveda", "The higher and the lower knowledge, and the two birds on one tree."),
    "taittiriya-upanishad": ("Krishna Yajurveda", "Shiksha, Brahmananda and Bhrigu Valli: conduct, bliss, and the knowledge of Brahman."),
    "aitareya-aranyaka": ("Rigveda", "The Self as the maker of the worlds and the witness of waking, dream, and deep sleep."),
    "chandogya-upanishad": ("Samaveda", "The great teaching 'Tat Tvam Asi' - That thou art - and the journey of the seeker."),
    "brihadaranyaka-upanishad": ("Shukla Yajurveda", "The longest Upanishad: Yajnavalkya's teaching on Brahman, the Self, and liberation."),
    "svetasvatara-upanishad": ("Krishna Yajurveda", "The Lord, the Self, and the one Reality, in six chapters."),
    "kaushitaki-upanishad": ("Rigveda", "Pratardana's journey, Indra's teaching on the Self, and the path of the departed."),
    "maitri-upanishad": ("Krishna Yajurveda", "The Maitrayaniya teaching on the Self, time, and the sacred syllable Om."),
}


def clean_gita(text, label):
    text = (text or "").replace("\u00ef1", "")  # italic markers from the source
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"^\d+\.\d+\.?\s*", "", text)
    text = re.sub(r"^1\s+(?=[a-z])", "", text)  # stray footnote digit
    return text.strip()


def build_gita():
    raw = json.loads(fetch(GITA_URL))
    chapters = {}
    for v in raw["verses"]:
        ch = int(v["chapter"])
        label = f"{ch}.{v['verse']}"
        chapters.setdefault(ch, []).append(
            {
                "id": f"BG{v['id'][2:]}" if v["id"].startswith("BG") else label,
                "label": label,
                "kind": "verse",
                "text": clean_gita(v["english"], label),
                "alt": clean_gita(v.get("english_alt"), label),
                "sanskrit": v.get("sanskrit", "").strip(),
                "transliteration": re.sub(r"[ \t]+", " ", v.get("transliteration", "")).strip(),
            }
        )
    sections = []
    for ch in sorted(chapters):
        name, meaning = GITA_CHAPTERS[ch - 1]
        sections.append(
            {
                "id": str(ch),
                "title": f"Chapter {ch}",
                "subtitle": f"{name} \u2014 {meaning}",
                "passages": chapters[ch],
            }
        )
    return {
        "id": "bhagavad-gita",
        "title": "Bhagavad Gita",
        "nativeTitle": "\u092d\u0917\u0935\u0926\u094d\u0917\u0940\u0924\u093e",
        "category": "Bhagavad Gita",
        "tradition": "Mahabharata (Smriti)",
        "translator": "Shri Purohit Swami (1935)",
        "secondTranslator": "Swami Sivananda",
        "hasSanskrit": True,
        "license": "Public domain",
        "source": "vedicscriptures.github.io, via github.com/ChiragMirani/gita-quotes",
        "description": "The Song of the Lord: Krishna's teaching to Arjuna on duty, devotion, and liberation, in 18 chapters.",
        "sections": sections,
    }


def clean_up(text, kind, unit):
    text = re.sub(r"[\ue000]\d*[\ue001]", "", text)  # footnote markers
    text = re.sub(r"[\ue000-\uf8ff]", "", text)
    text = text.replace("\u00a0", " ")
    if kind == "verse":
        text = re.sub(r"[ \t]+", " ", text)
        text = re.sub(r"\n{2,}", "\n", text).strip()
        return text
    text = re.sub(r"\s+", " ", text).strip()
    if re.fullmatch(r"\d+", unit or ""):
        text = re.sub(r"^" + unit + r"\.\s*", "", text)
    return text.strip()


def build_upanishads():
    book = json.loads(fetch(DHARM_BOOK))
    contents = book["contents"]
    pages = []
    part = 0
    while True:
        url = f"{DHARM_BOOK}/offline?lang=en&v={contents['version']}&part={part}"
        try:
            data = json.loads(fetch(url))
        except Exception:
            break
        pages.extend(data["pages"])
        part += 1
        if part >= data.get("parts", 1):
            break
    pages.sort(key=lambda p: p["n"])

    by_chapter = {}
    for p in pages:
        by_chapter.setdefault(p["chapter"], []).append(p)

    texts = []
    for group in contents["groups"]:
        slug = group["slug"]
        veda, desc = UPANISHAD_META.get(slug, ("", ""))
        sections = []
        for ch in contents["chapters"]:
            if not ch["path"].startswith(slug + "/"):
                continue
            passages = []
            for p in by_chapter.get(ch["path"], []):
                for b in p["blocks"]:
                    if b.get("kind") == "heading":
                        txt = clean_up(b.get("text", ""), "prose", "")
                        if txt:
                            passages.append({"kind": "heading", "text": txt})
                        continue
                    unit = b.get("unit", "")
                    kind = b.get("kind", "prose")
                    txt = clean_up(b.get("text", ""), kind, unit)
                    if not txt:
                        continue
                    item = {"id": unit, "label": unit if re.fullmatch(r"\d+", unit) else "", "kind": kind, "text": txt}
                    passages.append(item)
            sections.append({"id": ch["path"], "title": ch["title"], "subtitle": "", "passages": passages})
        texts.append(
            {
                "id": slug,
                "title": group["title"],
                "nativeTitle": group.get("native", ""),
                "category": "Upanishad",
                "tradition": veda,
                "translator": "F. Max M\u00fcller",
                "hasSanskrit": False,
                "license": "Public domain",
                "source": "dharmasthan.in/books/principal-upanishads (Sacred Books of the East, vols. 1 & 15)",
                "description": desc,
                "sections": sections,
            }
        )
    return texts


def add_isha_sanskrit(texts):
    """Add the available Isha Upanishad Sanskrit verses to the English passages."""
    text = next((t for t in texts if t.get("id") == "isha-upanishad"), None)
    if not text or not ISHA_SANSKRIT.exists():
        return
    raw = json.loads(ISHA_SANSKRIT.read_text(encoding="utf-8")).get("verses", [])
    dev_digits = str.maketrans("\u0966\u0967\u0968\u0969\u096a\u096b\u096c\u096d\u096e\u096f", "0123456789")
    by_num = {}
    for v in raw:
        try:
            num = int(str(v.get("n", "")).translate(dev_digits))
        except ValueError:
            continue
        by_num[num] = (v.get("text") or "").strip()
    v4 = [line.strip() for line in by_num.get(4, "").splitlines() if line.strip()]
    # Max Muller numbers some Isha passages differently from the Sanskrit source.
    source_for_label = {15: 17, 16: None, 17: 15, 18: 16}
    used4 = 0
    added = 0
    for section in text.get("sections", []):
        for p in section.get("passages", []):
            label = p.get("label")
            if not label or not label.isdigit():
                continue
            num = int(label)
            sa = ""
            if num == 4:
                if used4 < len(v4):
                    sa = v4[used4]
                used4 += 1
            else:
                src = source_for_label.get(num, num)
                sa = by_num.get(src, "") if src is not None else ""
            p.pop("sanskrit", None)
            if sa:
                p["sanskrit"] = sa
                added += 1
    if added:
        text["hasSanskrit"] = True
        text["license"] = "English translation: public domain (F. Max Muller, Sacred Books of the East). Sanskrit text: ODbL (DharmicData)."
        text["source"] = "dharmasthan.in/books/principal-upanishads (Sacred Books of the East, vols. 1 & 15) \u00b7 Sanskrit from DharmicData (IIT Kanpur)"


def add_upanishad_sanskrit(texts):
    """Attach Sanskrit and transliteration entries to the Upanishad passages."""
    if not UPANISHAD_SANSKRIT.exists():
        return
    data = json.loads(UPANISHAD_SANSKRIT.read_text(encoding="utf-8"))
    by_id = {t.get("id"): t for t in texts}
    for tid, payload in data.get("texts", {}).items():
        text = by_id.get(tid)
        if not text:
            continue
        sections = {s.get("id"): s for s in text.get("sections", [])}
        added = 0
        for sid, entries in payload.get("sections", {}).items():
            sec = sections.get(sid)
            if not sec:
                continue
            passages = sec.get("passages", [])
            for entry in entries:
                pidx, sa, ia = entry[0], entry[1], entry[2]
                if not sa or not (0 <= pidx < len(passages)):
                    continue
                p = passages[pidx]
                p["sanskrit"] = sa.strip()
                if ia:
                    p["transliteration"] = ia.strip()
                added += 1
        if not added:
            continue
        text["hasSanskrit"] = True
        text["hasTranslit"] = True
        note = payload.get("note")
        if note:
            text["description"] = (text.get("description", "").rstrip() + " " + note).strip()
        if tid == "isha-upanishad":
            text["license"] = ("English translation: public domain (F. Max Müller, Sacred Books of the East). "
                "Sanskrit text: ODbL (DharmicData) and GPL-3.0 (vedicscriptures/upanishads). "
                "Transliteration: GPL-3.0 (vedicscriptures/upanishads).")
            text["source"] = ("English: dharmasthan.in/books/principal-upanishads · Devanagari: DharmicData (IIT Kanpur) · "
                "Sanskrit verse 16 and transliteration: github.com/vedicscriptures/upanishads (GPL-3.0)")
        else:
            text["license"] = ("English translation: public domain (F. Max Müller, Sacred Books of the East). "
                "Sanskrit and transliteration: GPL-3.0 (vedicscriptures/upanishads).")
            text["source"] = ("English: dharmasthan.in/books/principal-upanishads · Sanskrit and transliteration: "
                "github.com/vedicscriptures/upanishads (GPL-3.0)")
        print(f"  {text['title']}: added Sanskrit/IAST to {added} passages")


def main():
    texts = [build_gita()] + build_upanishads()
    add_isha_sanskrit(texts)
    add_upanishad_sanskrit(texts)
    library = {"texts": texts}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(library, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    total_sections = sum(len(t["sections"]) for t in texts)
    total_passages = sum(
        1
        for t in texts
        for s in t["sections"]
        for p in s["passages"]
        if p.get("kind") != "heading"
    )
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")
    print(f"texts={len(texts)} sections={total_sections} passages={total_passages}")
    for t in texts:
        n = sum(1 for s in t["sections"] for p in s["passages"] if p.get("kind") != "heading")
        print(f"  {t['title']}: {len(t['sections'])} sections, {n} passages")


if __name__ == "__main__":
    sys.exit(main())
