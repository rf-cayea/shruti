#!/usr/bin/env python3
"""Build the unified Shruti library from the sibling cloned repositories.

Sources (all in the parent folder of this repo):
  * ../DharmicData            - Valmiki Ramayana, Ramcharitmanas, Mahabharata,
                                Rigveda, Shukla Yajurveda, Samaveda, Atharvaveda
                                (ODbL dataset). Uses its own web build output
                                in DharmicData/web/data (runs build-data.mjs if
                                that output is missing).
  * ../srimad-bhagavatam.github.io - Srimad Bhagavatam with translation,
                                synonyms and purport (Srila Prabhupada).
  * ../eoh-mvc/md-src/xml/eoh.xml - Encyclopedia of Hinduism (University of Mysore).
  * ../hindu-scripture-app    - short summaries for the Ramayana kandas and
                                Mahabharata parvas (Sanatan Path).

Outputs (all under shruti/data):
  catalog.json                shelves + metadata + section list for new texts
  texts/<textId>/<section>.json  passages for one section (lazy loaded by the app)
  library/<textId>.<hash>.json   optional offline download bundles for Valmiki
                              Ramayana, Ramcharitmanas, and Mahabharata
                              (bundle_offline_library.py)
  eoh.json                    Encyclopedia of Hinduism entries (A-Z, loaded on demand)
  eoh-links.json              lexicon term id -> Encyclopedia of Hinduism entry

Run from the repo root:  python3 scripts/build_unified_library.py
"""
import glob
import html
import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parent
DATA = ROOT / "data"
TEXTS = DATA / "texts"

DD_WEB = WORK / "DharmicData" / "web"
DD_DATA = DD_WEB / "data"
DD_CONTENT = DD_DATA / "content"
SB_DIR = WORK / "srimad-bhagavatam.github.io"
EOH_XML = WORK / "eoh-mvc" / "md-src" / "xml" / "eoh.xml"
EXPO_DATA = WORK / "hindu-scripture-app" / "src" / "data" / "scriptures.ts"

DD_CREDIT = "DharmicData (github.com/bhavykhatri/DharmicData)"
DD_LICENSE = "Open Database License (ODbL); see DharmicData/LICENSE.txt"
DD_URL = "https://github.com/bhavykhatri/DharmicData"

SHELVES = [
    {"id": "gita-upanishads", "title": "Bhagavad Gita & Upanishads",
     "blurb": "The Song of the Lord and the twelve principal Upanishads, with Sanskrit and transliteration."},
    {"id": "bhagavatam", "title": "Srimad Bhagavatam",
     "blurb": "The Bhagavata Purana in nine cantos, with translation, synonyms, and purport."},
    {"id": "ramayana", "title": "Ramayana",
     "blurb": "Valmiki's Sanskrit epic in seven kandas, and Tulsidas's Ramcharitmanas."},
    {"id": "mahabharata", "title": "Mahabharata",
     "blurb": "The eighteen parvas of Vyasa's epic, in Sanskrit."},
    {"id": "vedas", "title": "Vedas",
     "blurb": "Hymns and sacrificial formulas of the Rigveda, Shukla Yajurveda, Samaveda, and Atharvaveda."},
]

CATALOG_TEXTS = []


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def norm(s):
    return re.sub(r"\s+", " ", html.unescape(s or "")).strip()


def fold(s):
    import unicodedata
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    for a, b in (("sh", "s"), ("ch", "c"), ("kh", "k"), ("gh", "g"), ("th", "t"), ("dh", "d"),
                 ("bh", "b"), ("ph", "p"), ("aa", "a"), ("ee", "i"), ("oo", "u")):
        s = s.replace(a, b)
    return s


def dedupe_ids(passages):
    seen = set()
    for p in passages:
        pid = str(p.get("id") or "")
        base, n = pid, 2
        while pid in seen:
            pid = "%s-%d" % (base, n)
            n += 1
        seen.add(pid)
        if "id" in p or pid:
            p["id"] = pid
    return passages


def add_text(meta, section_rows):
    """Write section files and register the text in the catalog.

    section_rows: [(id, title, subtitle, passages)] in reading order.
    """
    tid = meta["id"]
    sections = []
    total = 0
    for sid, title, subtitle, passages in section_rows:
        passages = dedupe_ids(passages)
        rel = "%s/%s.json" % (tid, sid)
        write_json(DATA / "texts" / rel, {"passages": passages})
        n = sum(1 for p in passages if p.get("kind") != "heading")
        total += n
        sections.append({"id": sid, "title": title, "subtitle": subtitle or "", "file": rel, "count": n})
    meta = dict(meta)
    meta["sections"] = sections
    meta["sectionCount"] = len(sections)
    meta["passageCount"] = total
    meta.setdefault("shelf", "gita-upanishads")
    meta.setdefault("hasSanskrit", False)
    meta.setdefault("hasTranslit", False)
    meta.setdefault("lang", "en")
    CATALOG_TEXTS.append(meta)
    print("  %-24s %4d sections, %6d passages" % (tid, len(sections), total))
    return meta


# --------------------------------------------------------------------- summaries

def parse_ts_triples(var):
    src = EXPO_DATA.read_text(encoding="utf-8")
    m = re.search(r"const " + re.escape(var) + r"\s*=\s*\[(.*?)\n\];", src, re.S)
    if not m:
        return []
    return re.findall(r'\["([^"]*)",\s*"([^"]*)",\s*"([^"]*)"\]', m.group(1))


# --------------------------------------------------------------------- Srimad Bhagavatam

SB_CANTO_TITLES = {
    1: "Creation", 2: "The Cosmic Manifestation", 3: "The Status Quo",
    4: "The Creation of the Fourth Order", 5: "The Creative Impetus",
    6: "Prescribed Duties for Mankind", 7: "The Science of God",
    8: "Withdrawal of the Cosmic Creations", 9: "Liberation",
}
SB_VERSE_RE = re.compile(r"^\d+(?:\.\d+)+(-\d+)?$")


def strip_tags(s):
    s = re.sub(r"<br\s*/?>", "\n", s or "")
    s = re.sub(r"<[^>]+>", "", s)
    return norm(s)


def sb_tokens(body):
    out = []
    for m in re.finditer(r"<(h[1-3]|p)>(.*?)</\1>", body, re.S):
        out.append((m.group(1), m.group(2)))
    return out


def parse_sb_chapter(path):
    raw = path.read_text(encoding="utf-8")
    body = raw.split("<article>", 1)[-1] if "<article>" in raw else raw
    tokens = sb_tokens(body)
    title = None
    for tag, content in tokens:
        if tag.startswith("h"):
            title = strip_tags(content)
            break
    verses = []
    pre = []
    cur = None
    state = "translit"
    for tag, content in tokens:
        if tag.startswith("h"):
            continue
        sm = re.fullmatch(r"\s*<strong>(.*?)</strong>\s*", content, re.S)
        if sm:
            label = strip_tags(sm.group(1))
            if SB_VERSE_RE.match(label):
                cur = {"label": label, "translit": [], "syn": [], "trans": [], "purport": []}
                verses.append(cur)
                state = "translit"
                continue
            if label == "SYNONYMS":
                state = "syn"
                continue
            if label == "TRANSLATION":
                state = "trans"
                continue
            if label == "PURPORT":
                state = "purport"
                continue
        txt = strip_tags(content)
        if not txt:
            continue
        if cur is None:
            pre.append(txt)
        else:
            cur[state].append(txt)
    return title, pre, verses


def sb_passages(pre, verses):
    passages = []
    for i, txt in enumerate(pre):
        passages.append({"id": "intro-%d" % (i + 1), "kind": "prose", "text": txt})
    for v in verses:
        label = v["label"]
        trans = "\n\n".join(v["trans"]).strip()
        translit = "\n".join(v["translit"]).strip()
        syn = "\n".join(v["syn"]).strip()
        p = {"id": label, "label": label, "kind": "verse", "text": trans or translit}
        if trans and translit:
            p["transliteration"] = translit
        if syn:
            p["alt"] = syn
        passages.append(p)
        pur = "\n\n".join(v["purport"]).strip()
        if pur:
            passages.append({"id": label + "-purport", "label": label, "kind": "purport", "text": pur})
    return passages


def build_bhagavatam():
    print("Srimad Bhagavatam ...")
    rows = []
    for key, sid, title in (("preface", "preface", "Preface"),
                            ("intro", "introduction", "Introduction"),
                            ("siksastaka", "siksastaka", "Śikṣāṣṭaka")):
        path = SB_DIR / "front" / (key + ".html")
        if not path.exists():
            continue
        _, pre, verses = parse_sb_chapter(path)
        rows.append((sid, title, "", sb_passages(pre, verses)))
    for canto in range(1, 10):
        toc = (SB_DIR / ("canto%d" % canto) / "toc.html").read_text(encoding="utf-8")
        links = re.findall(r'href="(\d+)/index\.html">([^<]+)</a>', toc)
        for num, ch_title in sorted(((int(n), html.unescape(t).strip()) for n, t in links)):
            path = SB_DIR / ("canto%d" % canto) / str(num) / "index.html"
            if not path.exists():
                continue
            parsed_title, pre, verses = parse_sb_chapter(path)
            cname = SB_CANTO_TITLES[canto]
            rows.append((
                "%d-%d" % (canto, num),
                "Canto %d · Ch. %d — %s" % (canto, num, parsed_title or ch_title),
                "%s — %s" % (cname, ch_title),
                sb_passages(pre, verses),
            ))
    add_text({
        "id": "srimad-bhagavatam",
        "title": "Srimad Bhagavatam",
        "nativeTitle": "श्रीमद्भागवतम्",
        "category": "Purana",
        "shelf": "bhagavatam",
        "tradition": "Bhagavata Purana",
        "translator": "A.C. Bhaktivedanta Swami Prabhupada",
        "hasSanskrit": False, "hasTranslit": True, "altLabel": "Synonyms", "lang": "en",
        "sectionWord": "chapters",
        "description": "The Bhagavata Purana in nine cantos: creation, the avatars of Krishna, and the teachings of devotees, with translation, synonyms, and purport.",
        "license": "Translation, synonyms and purports by A.C. Bhaktivedanta Swami Prabhupada; text from the srimad-bhagavatam.github.io repository.",
        "source": "srimad-bhagavatam.github.io",
        "sourceUrl": "https://srimad-bhagavatam.github.io/",
    }, rows)


# --------------------------------------------------------------------- DharmicData

def ensure_dd_data():
    if not (DD_DATA / "catalog.json").exists():
        print("Running DharmicData web build ...")
        subprocess.run(["node", "scripts/build-data.mjs"], cwd=str(DD_WEB), check=True)


def dd_unit(tid, uid):
    return json.loads((DD_CONTENT / tid / (str(uid) + ".json")).read_text(encoding="utf-8"))


def build_ramayana(ram_summaries):
    print("Valmiki Ramayana ...")
    cat = json.loads((DD_DATA / "catalog.json").read_text(encoding="utf-8"))["ramayana"]
    slugs = ["bala", "ayodhya", "aranya", "kishkindha", "sundara", "yuddha", "uttara"]
    for i, part in enumerate(cat["parts"]):
        native, eng, summary = ram_summaries[i] if i < len(ram_summaries) else (part["title"], "Kanda %d" % (i + 1), "")
        rows = []
        for unit in part["units"]:
            content = dd_unit("ramayana", unit["id"])
            num = str(unit["id"]).split("-")[-1]
            passages = []
            for j, v in enumerate(content.get("verses", [])):
                n = str(v.get("n", j + 1))
                tr = (v.get("tr") or "").strip()
                sa = (v.get("text") or "").strip()
                p = {"id": "v%d" % (j + 1), "label": n, "kind": "verse", "text": tr or sa}
                if tr and sa:
                    p["sanskrit"] = sa
                wm = (v.get("wm") or "").strip()
                if wm:
                    p["alt"] = wm
                passages.append(p)
            rows.append((str(unit["id"]), "Sarga " + num, "", passages))
        add_text({
            "id": "ramayana-" + slugs[i],
            "title": eng,
            "nativeTitle": native,
            "category": "Valmiki Ramayana",
            "shelf": "ramayana",
            "tradition": "Ramayana",
            "translator": "Valmiki · English translation and word meanings from the Valmiki Ramayan Dataset",
            "hasSanskrit": True, "altLabel": "Word meanings", "lang": "en",
            "sectionWord": "sargas",
            "description": summary,
            "license": "ODbL (DharmicData); English translation and word meanings from the Valmiki Ramayan Dataset (Ashutosh Vijay, MIT), compiled from IIT Kanpur.",
            "source": DD_CREDIT + " · Valmiki Ramayana (IIT Kanpur; svenkatreddy/Ramayana_Book)",
            "sourceUrl": DD_URL,
        }, rows)


def build_ramcharitmanas():
    print("Ramcharitmanas ...")
    cat = json.loads((DD_DATA / "catalog.json").read_text(encoding="utf-8"))["ramcharitmanas"]["parts"][0]
    names = ["Bala Kanda", "Ayodhya Kanda", "Aranya Kanda", "Kishkindha Kanda", "Sundara Kanda", "Lanka Kanda", "Uttara Kanda"]
    rows = []
    for unit in cat["units"]:
        idx = int(unit["id"])
        name = names[idx - 1] if idx - 1 < len(names) else unit["title"]
        verses = dd_unit("ramcharitmanas", unit["id"]).get("verses", [])
        size = 80
        for start in range(0, len(verses), size):
            chunk = verses[start:start + size]
            sid = "%d-%d" % (idx, start // size + 1)
            title = "%s · %d–%d" % (name, start + 1, start + len(chunk))
            passages = [{"id": "p%d" % (start + j + 1), "kind": "prose", "text": v["text"]}
                        for j, v in enumerate(chunk)]
            rows.append((sid, title, "", passages))
    add_text({
        "id": "ramcharitmanas",
        "title": "Ramcharitmanas",
        "nativeTitle": "रामचरितमानस",
        "category": "Epic",
        "shelf": "ramayana",
        "tradition": "Awadhi",
        "translator": "Tulsidas",
        "hasSanskrit": False, "lang": "hi",
        "sectionWord": "sections",
        "description": "Tulsidas's Awadhi retelling of the Ramayana in seven kandas of chaupais, dohas, and chhands.",
        "license": "ODbL (DharmicData); text from the IIT Kanpur Ramcharitmanas Project.",
        "source": DD_CREDIT + " · Ramcharitmanas (IIT Kanpur)",
        "sourceUrl": DD_URL,
    }, rows)


def build_mahabharata(maha_summaries):
    print("Mahabharata ...")
    cat = json.loads((DD_DATA / "catalog.json").read_text(encoding="utf-8"))["mahabharata"]
    for i, part in enumerate(cat["parts"]):
        if " · " in part["title"]:
            native, eng = [x.strip() for x in part["title"].split(" · ", 1)]
        else:
            native, eng = part["title"], part["title"]
        summary = maha_summaries[i][2] if i < len(maha_summaries) else ""
        rows = []
        for unit in part["units"]:
            sid = str(unit["id"])
            num = sid.split("-")[-1]
            passages = []
            for j, v in enumerate(dd_unit("mahabharata", sid).get("verses", [])):
                n = str(v.get("n", "") or "").strip()
                p = {"id": "v%d" % (j + 1), "label": "" if n in ("", "0") else n, "kind": "verse", "text": v["text"]}
                passages.append(p)
            rows.append((sid, "Chapter " + num, "", passages))
        add_text({
            "id": "mahabharata-%d" % (i + 1),
            "title": eng,
            "nativeTitle": native,
            "category": "Mahabharata",
            "shelf": "mahabharata",
            "tradition": "Mahabharata",
            "translator": "Vyasa (traditional attribution) · Sanskrit text",
            "hasSanskrit": False, "lang": "sa",
            "sectionWord": "chapters",
            "description": summary,
            "license": "ODbL (DharmicData); text from Sacred Texts (sacred-texts.com).",
            "source": DD_CREDIT + " · Mahabharata (Sacred Texts)",
            "sourceUrl": DD_URL,
        }, rows)


def vedic_passages(content):
    passages = []
    header = [h for h in content.get("header", []) if str(h).strip()]
    if header:
        passages.append({"kind": "heading", "text": " · ".join(str(h).strip() for h in header)})
    for j, v in enumerate(content.get("verses", [])):
        n = str(v.get("n", "") or "").strip()
        passages.append({"id": "v%d" % (j + 1), "label": n or str(j + 1), "kind": "verse", "text": v["text"]})
    return passages


def build_vedas():
    print("Vedas ...")
    cat = json.loads((DD_DATA / "catalog.json").read_text(encoding="utf-8"))
    # Rigveda
    rows = []
    for part in cat["rigveda"]["parts"]:
        m = str(part["id"])
        for unit in part["units"]:
            s = str(unit["id"]).split("-")[-1]
            rows.append((str(unit["id"]), "Mandala %s · Sukta %s" % (m, s), "", vedic_passages(dd_unit("rigveda", unit["id"]))))
    add_text({
        "id": "rigveda", "title": "Rigveda", "nativeTitle": "ऋग्वेद", "category": "Veda",
        "shelf": "vedas", "tradition": "Rigveda",
        "translator": "Vedic Heritage Portal (accented Sanskrit)", "hasSanskrit": False, "lang": "sa",
        "sectionWord": "suktas",
        "description": "Ten mandalas of hymns to Agni, Indra, Soma and the Ashvins, with the seer, deity and metre noted for each hymn.",
        "license": "ODbL (DharmicData); text from the Vedic Heritage Portal (vedicheritage.gov.in).",
        "source": DD_CREDIT + " · Rigveda (Vedic Heritage Portal)", "sourceUrl": DD_URL,
    }, rows)
    # Atharvaveda
    rows = []
    for part in cat["atharvaveda"]["parts"]:
        k = str(part["id"])
        for unit in part["units"]:
            s = str(unit["id"]).split("-")[-1]
            rows.append((str(unit["id"]), "Kanda %s · Sukta %s" % (k, s), "", vedic_passages(dd_unit("atharvaveda", unit["id"]))))
    add_text({
        "id": "atharvaveda", "title": "Atharvaveda", "nativeTitle": "अथर्ववेद", "category": "Veda",
        "shelf": "vedas", "tradition": "Atharvaveda",
        "translator": "Vedic Heritage Portal (accented Sanskrit)", "hasSanskrit": False, "lang": "sa",
        "sectionWord": "suktas",
        "description": "Hymns for healing, home, and protection, in twenty kandas.",
        "license": "ODbL (DharmicData); text from the Vedic Heritage Portal (vedicheritage.gov.in).",
        "source": DD_CREDIT + " · Atharvaveda (Vedic Heritage Portal)", "sourceUrl": DD_URL,
    }, rows)
    # Shukla Yajurveda: Madhyandina + Kanva
    rows = []
    for tid, label, prefix in (("yajurveda-madhyandina", "Madhyandina", "madhyandina"),
                               ("yajurveda-kanva", "Kanva", "kanva")):
        for unit in cat[tid]["parts"][0]["units"]:
            num = str(unit["id"])
            passages = []
            for j, v in enumerate(dd_unit(tid, unit["id"]).get("verses", [])):
                n = str(v.get("n", "") or "").strip()
                passages.append({"id": "v%d" % (j + 1), "label": n or str(j + 1), "kind": "verse", "text": v["text"]})
            rows.append(("%s-%s" % (prefix, num), "%s · Adhyaya %s" % (label, num), "", passages))
    add_text({
        "id": "yajurveda", "title": "Shukla Yajurveda", "nativeTitle": "शुक्लयजुर्वेद", "category": "Veda",
        "shelf": "vedas", "tradition": "Shukla Yajurveda",
        "translator": "Vedic Heritage Portal (accented Sanskrit)", "hasSanskrit": False, "lang": "sa",
        "sectionWord": "adhyayas",
        "description": "The Vajasaneyi Madhyandina and Kanva Samhitas of the Shukla Yajurveda, the formulas of the Vedic sacrifice. Its 40th adhyaya is the Isha Upanishad.",
        "license": "ODbL (DharmicData); text from the Vedic Heritage Portal (vedicheritage.gov.in).",
        "source": DD_CREDIT + " · Shukla Yajurveda (Vedic Heritage Portal)", "sourceUrl": DD_URL,
    }, rows)
    # Samaveda (Griffith English)
    rows = []
    for part in cat["samaveda"]["parts"]:
        pslug = "first" if part["id"] == "FIRST PART" else "second"
        for unit in part["units"]:
            content = dd_unit("samaveda", unit["id"])
            passages = []
            last_label = None
            for j, v in enumerate(content.get("verses", [])):
                lab = str(v.get("label", "") or "").strip()
                if lab and lab != last_label:
                    passages.append({"kind": "heading", "text": lab})
                    last_label = lab
                n = str(v.get("n", "") or "").strip()
                passages.append({"id": "v%d" % (j + 1), "label": n or str(j + 1), "kind": "verse", "text": v["text"]})
            rows.append((("%s-%s" % (pslug, unit["id"])), "%s · %s" % (part["title"], unit["title"]), "", passages))
    add_text({
        "id": "samaveda", "title": "Samaveda", "nativeTitle": "सामवेद", "category": "Veda",
        "shelf": "vedas", "tradition": "Samaveda",
        "translator": "Ralph T. H. Griffith (1895)", "hasSanskrit": False, "lang": "en",
        "sectionWord": "chapters",
        "description": "The chanted Veda in Ralph T. H. Griffith's English verse translation (1895), in two parts and nine books.",
        "license": "ODbL (DharmicData); Griffith translation public domain (Wikisource).",
        "source": DD_CREDIT + " · Samaveda (The Hymns of the Sama-Veda, 1895)", "sourceUrl": DD_URL,
    }, rows)


# --------------------------------------------------------------------- Encyclopedia of Hinduism

EOH_INLINE = {"em", "i", "strong", "b", "ref", "alias", "sup", "u", "br", "span", "a"}


def eoh_flat(el):
    parts = [el.text or ""]
    for ch in el:
        if ch.tag in ("figure", "img"):
            pass
        else:
            parts.append(eoh_flat(ch))
        parts.append(ch.tail or "")
    return "".join(parts)


def eoh_blocks(el, out):
    if el.text and norm(el.text):
        out.append(norm(el.text))
    for ch in el:
        t = ch.tag
        if t in ("h1", "h2", "h3", "h4"):
            txt = norm(eoh_flat(ch))
            if txt:
                out.append("## " + txt)
        elif t == "p":
            txt = norm(eoh_flat(ch))
            if txt:
                out.append(txt)
        elif t in ("ol", "ul"):
            for li in ch.findall(".//li"):
                txt = norm(eoh_flat(li))
                if txt:
                    out.append("• " + txt)
        elif t == "table":
            for tr in ch.iter("tr"):
                cells = [norm(eoh_flat(c)) for c in tr if c.tag in ("td", "th")]
                cells = [c for c in cells if c]
                if cells:
                    out.append(" · ".join(cells))
        elif t == "figure":
            for cap in ch.iter("figcaption"):
                txt = norm(eoh_flat(cap))
                if txt:
                    out.append(txt)
        elif t == "dl":
            for item in ch:
                txt = norm(eoh_flat(item))
                if txt:
                    out.append(("## " if item.tag == "dt" else "") + txt)
        elif t == "aside":
            sub = []
            eoh_blocks(ch, sub)
            if sub:
                out.extend(sub)
            else:
                txt = norm(eoh_flat(ch))
                if txt:
                    out.append(txt)
        elif t in ("caption",):
            txt = norm(eoh_flat(ch))
            if txt:
                out.append(txt)
        elif t in EOH_INLINE:
            txt = norm(eoh_flat(ch))
            if txt:
                out.append(txt)
        else:
            sub = []
            eoh_blocks(ch, sub)
            if sub:
                out.extend(sub)
            else:
                txt = norm(eoh_flat(ch))
                if txt:
                    out.append(txt)
        if ch.tail and norm(ch.tail):
            out.append(norm(ch.tail))
    return out


def build_eoh():
    print("Encyclopedia of Hinduism ...")
    root = ET.parse(EOH_XML).getroot()
    entries = []
    for e in root.findall(".//entry"):
        word = norm(e.findtext("head/word"))
        if not word:
            continue
        note = norm(e.findtext("head/note"))
        desc = e.find("description")
        text = "\n\n".join(eoh_blocks(desc, [])) if desc is not None else ""
        entries.append({"w": word, "n": note, "t": text})
    write_json(DATA / "eoh.json", {
        "source": "Encyclopedia of Hinduism (eoh-mvc repository, University of Mysore)",
        "entries": entries,
    })
    print("  %d entries, %.1f MB" % (len(entries), (DATA / "eoh.json").stat().st_size / 1048576))

    # Cross links: lexicon term -> matching Encyclopedia of Hinduism entry
    lex = json.loads((DATA / "lexicon.json").read_text(encoding="utf-8"))
    by_fold = {}
    for i, e in enumerate(entries):
        by_fold.setdefault(fold(e["w"]), (i, e["w"]))
    links = {}
    for t in lex.get("terms", []):
        hit = by_fold.get(fold(t["term"]))
        if hit:
            links[t["id"]] = {"i": hit[0], "w": hit[1]}
    write_json(DATA / "eoh-links.json", links)
    print("  %d lexicon terms link to an entry" % len(links))


# --------------------------------------------------------------------- main

def main():
    if TEXTS.exists():
        shutil.rmtree(TEXTS)
    ensure_dd_data()
    ram_summaries = parse_ts_triples("ramayanaNames")
    maha_summaries = parse_ts_triples("mahabharataNames")

    print("Building catalog texts ...")
    build_bhagavatam()
    build_ramayana(ram_summaries)
    build_ramcharitmanas()
    build_mahabharata(maha_summaries)
    build_vedas()

    catalog = {"shelves": SHELVES, "texts": CATALOG_TEXTS}
    write_json(DATA / "catalog.json", catalog)
    # Valmiki Ramayana, Ramcharitmanas, and Mahabharata are bundled for optional
    # offline download: store each text in data/library/ and drop its per-section files.
    import bundle_offline_library
    bundle_offline_library.main()
    build_eoh()

    total_sections = sum(t["sectionCount"] for t in CATALOG_TEXTS)
    total_passages = sum(t["passageCount"] for t in CATALOG_TEXTS)
    files = sum(1 for _ in TEXTS.rglob("*.json"))
    size = sum(f.stat().st_size for f in TEXTS.rglob("*.json"))
    print("catalog: %d texts, %d sections, %d passages, %d files (%.1f MB)"
          % (len(CATALOG_TEXTS), total_sections, total_passages, files, size / 1048576))
    print("catalog.json: %.0f KB" % ((DATA / "catalog.json").stat().st_size / 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
