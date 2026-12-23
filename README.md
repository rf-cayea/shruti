# Shruti

Shruti is a progressive web app (PWA) for reading and studying Hindu scriptures. It works offline, keeps notes, bookmarks, and highlights on the device, and has no build step. The app is plain HTML, CSS, and JavaScript.

**Live site:** https://rf-cayea.github.io/shruti/  
**Repository:** https://github.com/rf-cayea/shruti

## What is inside

- **44 scriptures** in 5 shelves, **4,884 sections**, and **140,114 passages**:
  - Bhagavad Gita (Shri Purohit Swami, with Swami Sivananda as an alternate reading) and 12 principal Upanishads (F. Max Müller).
  - Srimad Bhagavatam with translation, synonyms, and purport (A.C. Bhaktivedanta Swami Prabhupada), from `srimad-bhagavatam.github.io`.
  - Valmiki Ramayana (7 kandas) and Ramcharitmanas, from DharmicData.
  - Mahabharata (18 parvas), from DharmicData.
  - Rigveda, Shukla Yajurveda, Samaveda, and Atharvaveda, from DharmicData.
- **Search** across every translation and transliteration of the scriptures, and across the Encyclopedia of Hinduism entries, with exact phrase search in double quotes, scope filter, highlighted excerpts, and links that open the passage or entry.
- **Encyclopedia** with 206 Wikipedia topic articles, and the Encyclopedia of Hinduism (A–Z, loaded on demand).
- **Sanskrit lexicon** with 192 terms, meanings, and links to Gita verses.
- **Monier-Williams dictionary lookup**: tap any Sanskrit word in a passage, or search Devanagari words from the Lexicon page. The dictionary has about 251,000 headword forms in 47 lazy-loaded shards.
- **Verse of the day**: the home page shows one verse each day from the Bhagavad Gita and the twelve Upanishads, chosen from the local date. Click **Read in context** to open it in the reader. It works offline because the text comes from `data/library.json`, which is always cached.
- **Reading progress**: each scripture tracks the sections you open. When you open a section, it is marked read in the contents list, which scrolls to your current section. The reader shows a progress bar with a counter such as "Verse 47 of 701" and how many sections you have read. Library cards show progress for each started scripture.
- **Study tools**: highlights in eight colours, notes, bookmarks, verse and passage selection, share, search and filters on notes and bookmarks, saved reading position, five reading fonts (Lora, Merriweather, Libre Baskerville, Open Sans, and Inter), and a text size control (85% to 145%). Font and text size choices stay on the device.
- **Back up and restore**: click **Export** on the Notes or Bookmarks page to download one JSON file with your highlights, notes, bookmarks, reading progress, settings, and last reading position. Click **Import** to merge a backup file into the current device.
- **Sanskrit where available**: passages show Sanskrit and transliteration for the Bhagavad Gita, Valmiki Ramayana, and all twelve principal Upanishads. Use the **Sanskrit** button in the reader to show or hide Sanskrit, and the **Transliteration** button for IAST. Texts whose main text is already Devanagari, such as Ramcharitmanas, Mahabharata, and the Vedas, show it as the main reading.
- **Offline use**: app shell, encyclopedia, and visited search data are cached by a service worker. The Bhagavad Gita and twelve Upanishads are always available offline. Downloads are optional: use **Download offline** for Valmiki Ramayana, Ramcharitmanas, or the Mahabharata, and **Save offline** for a section of Srimad Bhagavatam or the Vedas.
- **Move between sections**: in the reader, press the Left or Right arrow key on a keyboard, or swipe left or right on a touch screen, to go to the previous or next section. Arrow keys do not move between sections while you type in a field or have text selected.
- **Mobile layout**: the layout fits phone screens, touch controls are larger on small screens, long Sanskrit words wrap, and inputs use 16px text so mobile browsers do not zoom on focus.
- **Update prompt**: when a new service worker is ready, a small bar shows a Reload button.

## Bookmarks, selection, and sharing

- **Bookmark a verse or passage:** click **☆ Bookmark** under any verse or passage. Bookmarked items appear under **Bookmarks** in the top bar, with search and a scripture filter.
- **Select verses or passages:** click **Select** under each verse or passage. The bar at the bottom of the screen can bookmark all selected items, share them, or clear the selection. Press Escape to clear.
- **Share a passage:** click **Share** on a verse or passage, in the selection bar, or in a bookmark. On devices that support the Web Share API, the share sheet opens. Otherwise, Shruti copies the text and link to the clipboard.
- **Share selected text:** select words in a passage and click **Share** in the selection toolbar. The shared text includes the reference and a link to the passage.

## Back up and restore

The **Export** and **Import** buttons are at the top of the Notes page and the Bookmarks page.

- **Export** downloads `shruti-backup-YYYY-MM-DD.json`. The file holds your highlights, notes, bookmarks, read sections, reading settings, and last reading position. The app does not upload it anywhere.
- **Import** merges a backup file into this device. Existing items stay. Duplicate highlights, notes, bookmarks, and read sections are skipped, so you can import the same file more than once. Settings in the file replace the settings on this device. The reading position in the file is used only when this device has none.
- The buttons appear even when the page is empty, so you can import a backup on a new device or after clearing site data.
- An invalid or unrelated file is rejected with a message, and your saved data does not change.

## Run locally

Serve the folder over HTTP from the repository folder:

```sh
cd shruti
python3 -m http.server 3000
```

Open http://localhost:3000 in a browser. Do not open `index.html` directly from the disk; the service worker and data fetches need HTTP. `localhost` and `127.0.0.1` work without HTTPS.

## Project layout

```
app.js                    App logic: routes, reader, search, notes, encyclopedia, lexicon, service worker update prompt
index.html                App shell
styles.css                All styles
manifest.webmanifest      PWA manifest
sw.js                     Service worker (precache, offline cache, update flow)
icons/                    App icons
data/library.json         Gita and Upanishads text and metadata (with Upanishad Sanskrit and IAST)
fonts/                    Five reading fonts (WOFF2) and their licenses
data/library/<textId>.<hash>.json  Optional offline bundles: Valmiki Ramayana, Ramcharitmanas, Mahabharata
data/encyclopedia.json    Wikipedia topic articles
data/lexicon.json         Sanskrit lexicon
data/dict/                Monier-Williams dictionary index and shards (28.7 MB)
data/catalog.json         Metadata, shelves, and section lists for the other catalog texts
data/texts/<textId>/      One JSON file per section, loaded on demand (Srimad Bhagavatam, Vedas)
data/eoh.json             Encyclopedia of Hinduism entries (loaded on demand)
data/eoh-links.json       Lexicon term to Encyclopedia of Hinduism entry
data/search/<textId>.json Full-text search index, one shard per text, plus data/search/eoh.json for the Encyclopedia of Hinduism
scripts/                  Python 3 data and maintenance scripts
.githooks/pre-commit      Stamps sw.js before each commit
```

## Data scripts

All scripts use only the Python 3 standard library. Run them from the repository root.

| Script | What it does | Needs network or other folders |
| --- | --- | --- |
| `python3 scripts/build_library.py` | Builds `data/library.json` (Gita and Upanishads, with Sanskrit/IAST from `scripts/isha_sanskrit.json` and `scripts/upanishad_sanskrit.json`). | Network |
| `python3 scripts/build_reference.py` | Builds `data/encyclopedia.json` and `data/lexicon.json`. | Network |
| `python3 scripts/build_dictionary.py` | Builds `data/dict/` from the Monier-Williams `mw-cologne` dictionary in `indic-dict/stardict-sanskrit`. | Network |
| `python3 scripts/build_unified_library.py` | Builds `data/catalog.json`, `data/texts/`, `data/eoh.json`, `data/eoh-links.json`, and runs `bundle_offline_library.py`. | Sibling clones: `DharmicData`, `srimad-bhagavatam.github.io`, `eoh-mvc`, `hindu-scripture-app` in the parent folder; Node.js if DharmicData web data is missing |
| `python3 scripts/bundle_offline_library.py` | Bundles Valmiki Ramayana (7 kandas), Ramcharitmanas, and Mahabharata (18 parvas) into `data/library/` for optional offline download, and removes their per-section files. | None |
| `python3 scripts/build_search_index.py` | Builds `data/search/` from `library.json`, `data/texts/`, bundles, and `data/eoh.json`. | None |
| `python3 scripts/stamp_sw.py` | Writes the content-hash version into `sw.js`. `--check` exits 1 if it is out of date. | None |
| `python3 scripts/make_icons.py` | Rebuilds the icons. | None |

Typical order when scripture data changes:

```sh
python3 scripts/build_unified_library.py   # or build_library.py / build_reference.py
python3 scripts/build_search_index.py
python3 scripts/stamp_sw.py
```

The search fold rules and stop words in `scripts/build_search_index.py` must stay in sync with `fold()` and `SEARCH_STOP` in `app.js`.

## Service worker versioning

`sw.js` contains `const VERSION = 'shruti-<hash>';`. The version is a hash of the app shell files (`index.html`, `styles.css`, `app.js`, `manifest.webmanifest`), `icons/`, `fonts/`, and every tracked file under `data/`, as listed by git.

Enable the pre-commit hook once per clone:

```sh
git config core.hooksPath .githooks
```

With the hook enabled, every commit runs `scripts/stamp_sw.py` and stages `sw.js` if the hash changed. A new hash makes the browser see a new service worker; the new worker waits, the app shows "A new version of Shruti is ready.", and Reload switches to it.

If you edit files on GitHub's web editor, the hook cannot run. Commit `sw.js` with the new version by hand, or run the script locally and push:

```sh
python3 scripts/stamp_sw.py
git add sw.js
git commit -m "Update service worker version"
git push
```

Builds before v4 had no update prompt. `sw.js` still checks for the old `shruti-v3` cache and takes over once so those users are not stuck on old files.

## CI version check

`.github/workflows/version-check.yml` runs on pushes to `main`, pull requests, and manual runs. It runs:

```sh
python3 scripts/stamp_sw.py --check
```

The check fails when `sw.js` does not match the tracked app files and data. To fix it, run `python3 scripts/stamp_sw.py` and commit the updated `sw.js` with your change.

## Offline library and sections

The Bhagavad Gita and the twelve Upanishads always work offline. They are inside `data/library.json`, along with their Sanskrit and transliteration. The reading fonts are also cached by the service worker.

Valmiki Ramayana, Ramcharitmanas, and the Mahabharata are stored as one bundle per text in `data/library/`. The app does not download them automatically.

- In the reader, click **Download offline** to store the current text on the device. The button changes to **✓ Downloaded**.
- Click **✓ Downloaded** to remove the bundle from the device.
- Downloaded bundles are stored in a separate cache (`shruti-downloads`). The service worker keeps that cache across app updates, so downloads stay offline until you remove them.
- Texts you read online without downloading are not kept for offline use.
- When this version first updates, it removes the old `shruti-library` cache that earlier versions downloaded automatically.

Other scriptures (Srimad Bhagavatam and the Vedas) load one section at a time.

- In the reader, click **Save offline** to store the current section on the device. The button changes to **✓ Saved offline**.
- Click **✓ Saved offline** to remove the copy from the device.
- Saved sections are stored in a separate cache (`shruti-offline`). The service worker keeps that cache across app updates, so saved sections stay offline until you remove them.
- The contents list shows a ✓ next to each saved section.
- Sections you read online without saving are not kept for offline use.

## Deploy to GitHub Pages

Pages is already set up for this repository:

- Source: **Deploy from a branch**
- Branch: `main`, folder: `/ (root)`
- HTTPS: enforced
- URL: https://rf-cayea.github.io/shruti/

One-time setup on a new repository (Settings → Pages):

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch `main` and folder `/ (root)`, then click **Save**.
4. Wait for the "pages build and deployment" run to finish, then open the Pages URL.

Deploy steps for every update:

1. Make and test your changes locally (`python3 -m http.server 3000`).
2. If texts or reference data changed, run `python3 scripts/build_unified_library.py` (as needed) and then `python3 scripts/build_search_index.py`.
3. Check the service worker version (with the hook enabled, the commit updates it):
   ```sh
   python3 scripts/stamp_sw.py --check
   ```
4. Commit your changes:
   ```sh
   git add -A
   git commit -m "Describe the change"
   ```
5. Push to GitHub:
   ```sh
   git push origin main
   ```
   Use a personal access token with `Contents: Read and write` for this repository, or an SSH key. Never store a token in a file in this repository.
6. Open the repository's **Actions** tab and wait for "pages build and deployment" to finish with a green check.
7. Open https://rf-cayea.github.io/shruti/. If an older version was open, the update prompt shows **Reload**. Click it to load the new version.

To confirm a deploy reached the public site:

```sh
curl -s https://rf-cayea.github.io/shruti/sw.js | grep "const VERSION"
curl -s https://rf-cayea.github.io/shruti/app.js | head -3
```

The version should match `git show HEAD:sw.js | grep "const VERSION"`. GitHub Pages can take a minute or two to publish.

## Search notes and limits

- Search covers the translation and transliteration of every non-heading passage, and the word, note, and full text of every Encyclopedia of Hinduism entry. Devanagari is searchable where it is the main text, such as Ramcharitmanas.
- Matching ignores case, accents, and common romanisation variants (`moksha` = `mokṣa`, `Krishna` = `Kṛṣṇa`, `Saraswati` = `Sarasvatī`). Very common words such as "the" and "and" are ignored outside quotes.
- Several words must all appear in the same passage or encyclopedia entry, in any order. Put words in double quotes to search for an exact phrase, for example `"action without attachment"`. You can mix quoted phrases and plain words. Punctuation between words is ignored, so `"self realization"` also matches `self-realization`. An unclosed quote is treated as a phrase up to the end of the search.
- The **Search in** list has **All scriptures and encyclopedia**, **Encyclopedia of Hinduism**, and each scripture. When both sources match, encyclopedia entries come first, and each source gets a share of the shown results. **Show more results** extends both lists.
- The index is about 35.7 MB for the 44 scripture shards, plus a 3.6 MB shard for the Encyclopedia of Hinduism. Searching one scripture loads one shard; searching everything loads all scripture shards on first use. Encyclopedia matches also load the Encyclopedia of Hinduism data once. The service worker caches shards and encyclopedia data as they are fetched, so later searches work offline.
- If some shards were never loaded before going offline, the status line says how many scriptures could not load, and whether the Encyclopedia of Hinduism could not load.

## Sources and licenses

- Bhagavad Gita: Shri Purohit Swami (1935), alternate reading by Swami Sivananda. Public domain.
- Principal Upanishads: F. Max Müller, Sacred Books of the East (1879, 1884). Public domain.
- Principal Upanishads Sanskrit and transliteration (Kena, Katha, Prashna, Mundaka, Svetasvatara, Taittiriya, Aitareya, Chandogya, Brihadaranyaka, Kaushitaki, Maitri, and Isha verse 16/transliteration): from `github.com/vedicscriptures/upanishads`, GPL-3.0.
  - Aitareya: Sanskrit and IAST cover the three Aitareya Upanishad sections (Aranyaka 2, Adhyayas 4-6). The earlier ritual Aranyaka sections and editor introductions remain English only.
  - Kaushitaki: in Adhyaya 4, imported heading fragments and transliteration notes before the translation remain English only.
  - Maitri: the first two English paragraphs of Prapathaka 1 are not present in this Sanskrit edition and remain English only. Prapathaka 4/5 passage placement follows Max Müller's chapter numbering.
  - Chandogya: a few very short English fragments have no matching Sanskrit chunk and remain English only.
- Srimad Bhagavatam: translation, synonyms, and purports by A.C. Bhaktivedanta Swami Prabhupada, from `srimad-bhagavatam.github.io`.
- Valmiki Ramayana, Ramcharitmanas, Mahabharata, Rigveda, Shukla Yajurveda, Samaveda (Griffith, 1895), Atharvaveda, and Isha Upanishad Sanskrit (verses 1-15, 17, 18): from DharmicData, ODbL.
- Reading fonts: Lora, Merriweather, Libre Baskerville, Open Sans, and Inter, SIL Open Font License 1.1 (see `fonts/licenses/`).
- Encyclopedia topics: Wikipedia, CC BY-SA 4.0, intro extracts trimmed for the app.
- Encyclopedia of Hinduism: `eoh-mvc`, University of Mysore, entries trimmed for the app.
- Lexicon and dictionary: Monier-Williams, A Sanskrit-English Dictionary (1899), via Cologne Digital Sanskrit Dictionaries (CC BY-SA 4.0). The full dictionary shards use the `mw-cologne` Babylon file from `indic-dict/stardict-sanskrit` (`sa-head/en-entries/mw-cologne`).

Full source and license notes also appear in the app footer and on each text's reader page.
