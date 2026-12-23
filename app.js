/* Shruti — scripture reading & study PWA (vanilla JS, no build step). */
(function () {
  'use strict';

  var STORE_KEY = 'shruti.v1';
  var COLORS = [
    { id: 'yellow', label: 'Yellow' },
    { id: 'orange', label: 'Orange' },
    { id: 'green', label: 'Green' },
    { id: 'teal', label: 'Teal' },
    { id: 'blue', label: 'Blue' },
    { id: 'purple', label: 'Purple' },
    { id: 'pink', label: 'Pink' },
    { id: 'red', label: 'Red' }
  ];
  var FONTS = [
    { id: 'lora', label: 'Lora' },
    { id: 'merriweather', label: 'Merriweather' },
    { id: 'libre-baskerville', label: 'Libre Baskerville' },
    { id: 'open-sans', label: 'Open Sans' },
    { id: 'inter', label: 'Inter' }
  ];
  var TEXT_SIZES = [85, 100, 115, 130, 145];

  var library = null;
  var encyclopedia = null;
  var lexicon = null;
  var catalog = null;
  var eoh = null;
  var eohPromise = null;
  var eohLinks = {};
  var texts = [];
  var textById = {};
  var passageIndex = new Map();
  var encById = {};
  var lexById = {};
  var lexByEnc = {};
  var lexByFold = {};
  var encByFold = {};
  var encCats = [];
  var lexCats = [];
  var marks = null;
  var renderSeq = 0;
  var sectionLoads = {};
  var searchShards = {};
  var searchTimer = null;
  var dictManifest = null;
  var dictManifestPromise = null;
  var dictShardCache = {};
  var dictSearchTimer = null;
  var dictSearchSeq = 0;
  var dictLookupSeq = 0;

  var SEARCH_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>';

  var ui = {
    sidebarOpen: false,
    composer: null, // { key, quote }
    pendingSel: null, // { key, start, end, text }
    popover: null, // { key, start, end, text }
    notesFilter: { q: '', textId: '', kind: 'all', color: 'all' },
    bookmarkFilter: { q: '', textId: '' },
    selected: {},
    encFilter: { q: '', cat: 'all' },
    lexFilter: { q: '', cat: 'all' },
    eohFilter: { q: '', letter: 'A' },
    search: {
      q: '', scope: 'all', tokens: [], tokenSet: {}, phrases: [], seq: 0,
      byText: {}, meta: {}, total: 0, shown: 60, loading: false,
      failed: 0, scopeIds: [], doneCount: 0,
      eohDocs: null, eohMeta: null, eohFailed: false
    }
  };

  var view = document.getElementById('view');
  var toolbar = document.getElementById('toolbar');
  var popover = document.getElementById('popover');
  var overlay = document.getElementById('overlay');
  var selTimer = null;
  var toastTimer = null;

  /* ---------- small helpers ---------- */

  function $(sel) { return document.querySelector(sel); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function attr(s) { return esc(s); }
  function selEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  function pkey(textId, sectionId, passageId) {
    return textId + '::' + sectionId + '::' + passageId;
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return ''; }
  }

  function getText(id) { return textById[id] || null; }

  function fold(s) {
    var out = String(s == null ? '' : s).toLowerCase();
    try { out = out.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* old browser */ }
    return out
      .replace(/sh/g, 's').replace(/ch/g, 'c').replace(/kh/g, 'k').replace(/gh/g, 'g')
      .replace(/th/g, 't').replace(/dh/g, 'd').replace(/bh/g, 'b').replace(/ph/g, 'p')
      .replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
      .replace(/ri/g, 'r').replace(/w/g, 'v');
  }

  function normDeva(s) {
    var out = String(s == null ? '' : s);
    try { out = out.normalize('NFC'); } catch (e) { /* old browser */ }
    return out.replace(/[\u0951-\u0954\u1cd0-\u1cff\u200c\u200d]/g, '')
      .replace(/[^\u0900-\u0963\u0971-\u097f]/g, '');
  }

  function sanskritWordsHTML(s) {
    var str = String(s == null ? '' : s);
    var re = /[\u0900-\u0963\u0971-\u097f]+/g;
    var out = '', pos = 0, m;
    while ((m = re.exec(str))) {
      if (m.index > pos) out += esc(str.slice(pos, m.index)).replace(/\n/g, '<br>');
      var raw = m[0];
      var n = normDeva(raw);
      if (n) {
        out += '<span class="dict-word" role="button" tabindex="0" data-dict="' + attr(n) + '">' + esc(raw) + '</span>';
      } else {
        out += esc(raw);
      }
      pos = m.index + raw.length;
    }
    if (pos < str.length) out += esc(str.slice(pos)).replace(/\n/g, '<br>');
    return out;
  }

  function teaser(text, n) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= n) return t;
    var cut = t.slice(0, n);
    var dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    if (dot > n * 0.5) return cut.slice(0, dot + 1);
    var sp = cut.lastIndexOf(' ');
    return cut.slice(0, sp > 0 ? sp : n).replace(/[,;:.]$/, '') + '\u2026';
  }

  /* ---------- storage ---------- */

  function defaultMarks() {
    return {
      highlights: {},
      notes: {},
      bookmarks: {},
      read: {},
      prefs: { sanskrit: true, translit: false, alt: false, font: 'lora', textSize: 100 },
      lastRead: null
    };
  }

  function loadMarks() {
    var base = defaultMarks();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        base.highlights = data.highlights && typeof data.highlights === 'object' ? data.highlights : {};
        base.notes = data.notes && typeof data.notes === 'object' ? data.notes : {};
        base.bookmarks = data.bookmarks && typeof data.bookmarks === 'object' ? data.bookmarks : {};
        base.read = {};
        if (data.read && typeof data.read === 'object' && !Array.isArray(data.read)) {
          Object.keys(data.read).forEach(function (textId) {
            var m = data.read[textId];
            if (m && typeof m === 'object' && !Array.isArray(m)) base.read[textId] = m;
          });
        }
        base.prefs = Object.assign(base.prefs, data.prefs || {});
        if (!FONTS.some(function (f) { return f.id === base.prefs.font; })) base.prefs.font = FONTS[0].id;
        var storedSize = Number(base.prefs.textSize);
        base.prefs.textSize = TEXT_SIZES.indexOf(storedSize) !== -1 ? storedSize : 100;
        base.lastRead = data.lastRead || null;
      }
    } catch (e) { /* storage blocked or corrupt: start fresh */ }
    return base;
  }

  function saveMarks() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(marks)); } catch (e) { /* quota or private mode */ }
  }

  function applyReadingFont() {
    var font = marks && marks.prefs && marks.prefs.font;
    if (!FONTS.some(function (f) { return f.id === font; })) font = FONTS[0].id;
    document.documentElement.setAttribute('data-reading-font', font);
  }

  function currentTextSize() {
    var size = Number(marks && marks.prefs && marks.prefs.textSize);
    return TEXT_SIZES.indexOf(size) !== -1 ? size : 100;
  }

  function applyTextSize() {
    var size = currentTextSize();
    document.documentElement.style.setProperty('--text-scale', String(size / 100));
    document.documentElement.setAttribute('data-text-size', String(size));
  }

  function updateTextSizeUI() {
    var size = currentTextSize();
    var idx = TEXT_SIZES.indexOf(size);
    var value = document.getElementById('textSizeValue');
    if (value) value.textContent = size + '%';
    var smaller = view.querySelector('[data-action="text-smaller"]');
    var larger = view.querySelector('[data-action="text-larger"]');
    if (smaller) smaller.disabled = idx <= 0;
    if (larger) larger.disabled = idx >= TEXT_SIZES.length - 1;
  }

  function adjustTextSize(direction) {
    if (!marks || !marks.prefs) return;
    var idx = TEXT_SIZES.indexOf(currentTextSize());
    var next = TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, idx + direction))];
    if (next === currentTextSize()) return;
    marks.prefs.textSize = next;
    saveMarks();
    applyTextSize();
    updateTextSizeUI();
  }

  function totalMarks() {
    var n = 0, k;
    for (k in marks.highlights) if (Object.prototype.hasOwnProperty.call(marks.highlights, k)) n += marks.highlights[k].length;
    for (k in marks.notes) if (Object.prototype.hasOwnProperty.call(marks.notes, k)) n += marks.notes[k].length;
    return n;
  }

  function marksForText(textId) {
    var prefix = textId + '::', n = 0, k;
    for (k in marks.highlights) if (k.indexOf(prefix) === 0) n += marks.highlights[k].length;
    for (k in marks.notes) if (k.indexOf(prefix) === 0) n += marks.notes[k].length;
    return n;
  }

  function totalBookmarks() {
    var n = 0, k;
    for (k in marks.bookmarks) if (Object.prototype.hasOwnProperty.call(marks.bookmarks, k)) n++;
    return n;
  }

  function isBookmarked(key) {
    return !!(marks.bookmarks && marks.bookmarks[key]);
  }

  /* ---------- reading progress ---------- */

  function readMapFor(textId) {
    var m = marks.read && marks.read[textId];
    return m && typeof m === 'object' && !Array.isArray(m) ? m : null;
  }

  function isSectionRead(textId, sectionId) {
    var m = readMapFor(textId);
    return !!(m && m[sectionId]);
  }

  function markSectionRead(textId, sectionId) {
    if (!marks.read || typeof marks.read !== 'object' || Array.isArray(marks.read)) marks.read = {};
    if (!marks.read[textId] || typeof marks.read[textId] !== 'object' || Array.isArray(marks.read[textId])) marks.read[textId] = {};
    if (marks.read[textId][sectionId]) return false;
    marks.read[textId][sectionId] = Date.now();
    return true;
  }

  function sectionPassageCount(section) {
    if (typeof section.count === 'number') return section.count;
    if (Array.isArray(section.passages)) {
      return section.passages.filter(function (p) { return p.kind !== 'heading'; }).length;
    }
    return 0;
  }

  function progressWord(text) {
    return text.id === 'bhagavad-gita' ? 'Verse' : 'Passage';
  }

  function progressLabel(text, prog) {
    return progressWord(text) + ' ' + prog.passagesRead.toLocaleString() + ' of ' + prog.totalPassages.toLocaleString();
  }

  function sectionUnitWord(text, count) {
    var word = text.sectionWord || 'sections';
    return count === 1 ? word.replace(/s$/, '') : word;
  }

  function progressOf(text) {
    var map = readMapFor(text.id) || {};
    var sectionsRead = 0, passagesRead = 0, totalPassages = 0;
    text.sections.forEach(function (s) {
      var c = sectionPassageCount(s);
      totalPassages += c;
      if (map[s.id]) {
        sectionsRead++;
        passagesRead += c;
      }
    });
    if (typeof text.passageCount === 'number' && text.passageCount > 0) totalPassages = text.passageCount;
    var totalSections = text.sections.length;
    var ratio = totalPassages > 0 ? passagesRead / totalPassages : (totalSections ? sectionsRead / totalSections : 0);
    var pct = Math.max(0, Math.min(100, Math.round(ratio * 1000) / 10));
    return {
      sectionsRead: sectionsRead,
      totalSections: totalSections,
      passagesRead: passagesRead,
      totalPassages: totalPassages,
      pct: pct,
      done: totalSections > 0 && sectionsRead >= totalSections
    };
  }

  function showToast(msg, isError) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  /* ---------- backup and restore ---------- */

  var BACKUP_APP = 'shruti';
  var BACKUP_VERSION = 1;

  function backupBarHTML() {
    return '<div class="backup-bar">' +
      '<div class="backup-text"><p class="backup-title">Back up your study data</p>' +
      '<p class="backup-desc">Save your highlights, notes, bookmarks, reading progress, and settings to one file. Import a backup file to merge it into this device.</p></div>' +
      '<div class="backup-actions">' +
      '<button type="button" class="btn btn-ghost" data-action="export-data">Export</button>' +
      '<button type="button" class="btn btn-ghost" data-action="import-data">Import</button>' +
      '<input type="file" id="importFile" class="backup-file" accept=".json,application/json" tabindex="-1" aria-hidden="true" hidden>' +
      '</div></div>';
  }

  function exportData() {
    try {
      var payload = {
        app: BACKUP_APP,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        data: {
          highlights: marks.highlights,
          notes: marks.notes,
          bookmarks: marks.bookmarks,
          read: marks.read,
          prefs: marks.prefs,
          lastRead: marks.lastRead
        }
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'shruti-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('Backup file saved. Check your Downloads folder.');
    } catch (e) {
      showToast('Could not export your data.', true);
    }
  }

  function backupTs(ts) {
    return typeof ts === 'number' && isFinite(ts) && ts > 0 ? ts : Date.now();
  }

  function backupKeyOk(key) {
    if (typeof key !== 'string') return false;
    var parts = key.split('::');
    return parts.length === 3 && !!parts[0] && !!textById[parts[0]];
  }

  // Merge imported data into the saved data. Existing items stay, and duplicates are skipped.
  function mergeBackupData(data) {
    var added = { highlights: 0, notes: 0, bookmarks: 0, read: 0 };
    var hasMap = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };

    var inHighlights = hasMap(data.highlights) ? data.highlights : {};
    Object.keys(inHighlights).forEach(function (key) {
      if (!backupKeyOk(key) || !Array.isArray(inHighlights[key])) return;
      var ranges = (marks.highlights[key] || []).slice();
      inHighlights[key].forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        var start = Math.floor(Number(r.start));
        var end = Math.floor(Number(r.end));
        if (!isFinite(start) || !isFinite(end) || start < 0 || end <= start) return;
        var color = COLORS.some(function (c) { return c.id === r.color; }) ? r.color : null;
        if (!color) return;
        var overlap = ranges.some(function (x) { return x.start < end && x.end > start; });
        if (overlap) return;
        ranges.push({
          start: start,
          end: end,
          color: color,
          text: typeof r.text === 'string' ? r.text : '',
          createdAt: backupTs(r.createdAt)
        });
        added.highlights++;
      });
      if (ranges.length) {
        ranges.sort(function (a, b) { return a.start - b.start; });
        marks.highlights[key] = ranges;
      }
    });

    var inNotes = hasMap(data.notes) ? data.notes : {};
    Object.keys(inNotes).forEach(function (key) {
      if (!backupKeyOk(key) || !Array.isArray(inNotes[key])) return;
      var list = (marks.notes[key] || []).slice();
      var ids = {};
      list.forEach(function (n) { ids[n.id] = 1; });
      inNotes[key].forEach(function (n) {
        if (!n || typeof n !== 'object' || typeof n.text !== 'string' || !n.text.trim()) return;
        var id = typeof n.id === 'string' && n.id ? n.id : 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (ids[id]) return;
        ids[id] = 1;
        list.push({
          id: id,
          text: n.text,
          quote: typeof n.quote === 'string' && n.quote ? n.quote : null,
          createdAt: backupTs(n.createdAt)
        });
        added.notes++;
      });
      if (list.length) marks.notes[key] = list;
    });

    var inBookmarks = hasMap(data.bookmarks) ? data.bookmarks : {};
    Object.keys(inBookmarks).forEach(function (key) {
      if (!backupKeyOk(key) || marks.bookmarks[key]) return;
      marks.bookmarks[key] = { createdAt: backupTs(inBookmarks[key] && inBookmarks[key].createdAt) };
      added.bookmarks++;
    });

    var inRead = hasMap(data.read) ? data.read : {};
    Object.keys(inRead).forEach(function (textId) {
      var t = textById[textId];
      if (!t || !hasMap(inRead[textId])) return;
      if (!hasMap(marks.read[textId])) marks.read[textId] = {};
      var dest = marks.read[textId];
      t.sections.forEach(function (s) {
        if (!inRead[textId][s.id] || dest[s.id]) return;
        dest[s.id] = backupTs(inRead[textId][s.id]);
        added.read++;
      });
    });

    if (hasMap(data.prefs)) {
      ['sanskrit', 'translit', 'alt'].forEach(function (k) {
        if (typeof data.prefs[k] === 'boolean') marks.prefs[k] = data.prefs[k];
      });
      if (FONTS.some(function (f) { return f.id === data.prefs.font; })) marks.prefs.font = data.prefs.font;
      var size = Number(data.prefs.textSize);
      if (TEXT_SIZES.indexOf(size) !== -1) marks.prefs.textSize = size;
    }

    var lr = data.lastRead;
    if (!marks.lastRead && lr && typeof lr === 'object' && typeof lr.textId === 'string' && textById[lr.textId]) {
      marks.lastRead = {
        textId: lr.textId,
        sectionId: typeof lr.sectionId === 'string' ? lr.sectionId : '',
        at: typeof lr.at === 'string' ? lr.at : null
      };
    }

    return added;
  }

  function mergeMessage(added) {
    var parts = [];
    if (added.highlights) parts.push(added.highlights + (added.highlights === 1 ? ' highlight' : ' highlights'));
    if (added.notes) parts.push(added.notes + (added.notes === 1 ? ' note' : ' notes'));
    if (added.bookmarks) parts.push(added.bookmarks + (added.bookmarks === 1 ? ' bookmark' : ' bookmarks'));
    if (added.read) parts.push(added.read + (added.read === 1 ? ' read section' : ' read sections'));
    if (!parts.length) return 'No new items. Your data already has them.';
    if (parts.length > 1) parts[parts.length - 1] = 'and ' + parts[parts.length - 1];
    return 'Imported ' + parts.join(parts.length > 2 ? ', ' : ' ') + '.';
  }

  function importDataFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      showToast('That file is too large to be a Shruti backup.', true);
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var root;
      try { root = JSON.parse(String(reader.result || '')); }
      catch (e) { showToast('This file is not a Shruti backup.', true); return; }
      if (!root || typeof root !== 'object' || root.app !== BACKUP_APP || !root.data || typeof root.data !== 'object') {
        showToast('This file is not a Shruti backup.', true);
        return;
      }
      if (root.version !== BACKUP_VERSION) {
        showToast(typeof root.version === 'number' && root.version > BACKUP_VERSION
          ? 'This backup was made by a newer version of Shruti.'
          : 'This file is not a Shruti backup.', true);
        return;
      }
      var d = root.data;
      if (!d.highlights && !d.notes && !d.bookmarks && !d.read) {
        showToast('This file is not a Shruti backup.', true);
        return;
      }
      var added = mergeBackupData(d);
      saveMarks();
      applyReadingFont();
      applyTextSize();
      renderRoute();
      showToast(mergeMessage(added));
    };
    reader.onerror = function () { showToast('Could not read that file.', true); };
    reader.readAsText(file);
  }

  /* ---------- data index ---------- */

  function indexSection(t, s, si) {
    (s.passages || []).forEach(function (p) {
      if (p.kind === 'heading' || !p.id) return;
      var key = pkey(t.id, s.id, p.id);
      passageIndex.set(key, {
        key: key,
        textId: t.id,
        textTitle: t.title,
        sectionId: s.id,
        sectionTitle: s.title,
        sectionIndex: si,
        passageId: p.id,
        label: p.label || '',
        kind: p.kind,
        text: p.text
      });
    });
  }

  function buildIndex() {
    var libTexts = (library && library.texts) || [];
    var catTexts = (catalog && catalog.texts) || [];
    libTexts.forEach(function (t) { if (!t.shelf) t.shelf = 'gita-upanishads'; });
    catTexts.forEach(function (t) { t.fromCatalog = true; });
    texts = libTexts.concat(catTexts);
    textById = {};
    passageIndex = new Map();
    texts.forEach(function (t) {
      textById[t.id] = t;
      t.sections.forEach(function (s, si) {
        if (Array.isArray(s.passages)) indexSection(t, s, si);
      });
    });
  }

  // Load a bundled library text (Valmiki Ramayana, Ramcharitmanas, Mahabharata), then add all its sections to the index.
  function ensureBundle(text) {
    if (text._bundleLoad) return text._bundleLoad;
    text._bundleLoad = fetch(text.bundle).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      var byId = {};
      (data.sections || []).forEach(function (s) { byId[s.id] = s; });
      text.sections.forEach(function (s, si) {
        var loaded = byId[s.id];
        if (!loaded) return;
        s.passages = loaded.passages || [];
        indexSection(text, s, si);
      });
      return true;
    }).catch(function () {
      delete text._bundleLoad;
      return false;
    });
    return text._bundleLoad;
  }

  // Load one section of a catalog text on demand and add it to the index.
  function ensureSection(text, section) {
    if (Array.isArray(section.passages)) return Promise.resolve(true);
    if (text && text.bundle) {
      return ensureBundle(text).then(function (ok) {
        return ok && Array.isArray(section.passages);
      });
    }
    var url = 'data/texts/' + (section.file || (text.id + '/' + section.id + '.json'));
    if (!sectionLoads[url]) {
      sectionLoads[url] = fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (data) {
        section.passages = data.passages || [];
        indexSection(text, section, text.sections.indexOf(section));
        return true;
      }).catch(function () {
        delete sectionLoads[url];
        return false;
      });
    }
    return sectionLoads[url];
  }

  // Make sure every section that has a highlight or note is loaded.
  function ensureMarkedSections() {
    var keys = {}, k;
    for (k in marks.highlights) if (Object.prototype.hasOwnProperty.call(marks.highlights, k)) keys[k] = 1;
    for (k in marks.notes) if (Object.prototype.hasOwnProperty.call(marks.notes, k)) keys[k] = 1;
    for (k in marks.bookmarks) if (Object.prototype.hasOwnProperty.call(marks.bookmarks, k)) keys[k] = 1;
    var jobs = [];
    Object.keys(keys).forEach(function (key) {
      if (passageIndex.has(key)) return;
      var parts = key.split('::');
      var t = getText(parts[0]);
      if (!t) return;
      var sec = t.sections.find(function (s) { return s.id === parts[1]; });
      if (sec && !Array.isArray(sec.passages)) jobs.push(ensureSection(t, sec));
    });
    return Promise.all(jobs);
  }

  /* ---------- offline sections ---------- */

  var OFFLINE_CACHE = 'shruti-offline';
  var LIBRARY_CACHE = 'shruti-downloads';

  function offlineSupported() {
    return !!window.caches && !!navigator.serviceWorker && window.isSecureContext !== false;
  }

  // Relative file URL of a section. Embedded library texts (Gita, Upanishads) are
  // always offline. Bundled texts (Ramayana, Ramcharitmanas, Mahabharata) use one Download offline
  // button for the whole text, and other texts use Save offline per section.
  function sectionFileRel(text, section) {
    if (!section) return null;
    if (text && text.bundle) return null;
    if (section.file) return 'data/texts/' + section.file;
    if (text && text.fromCatalog) return 'data/texts/' + text.id + '/' + section.id + '.json';
    return null;
  }

  function sectionPath(rel) {
    return new URL(rel, location.href).pathname;
  }

  function savedSectionPaths() {
    if (!offlineSupported()) return Promise.resolve({});
    return caches.has(OFFLINE_CACHE).then(function (has) {
      if (!has) return {};
      return caches.open(OFFLINE_CACHE).then(function (cache) { return cache.keys(); }).then(function (reqs) {
        var out = {};
        reqs.forEach(function (r) { try { out[new URL(r.url).pathname] = 1; } catch (e) { /* skip */ } });
        return out;
      });
    }).catch(function () { return {}; });
  }

  function downloadedBundlePaths() {
    if (!offlineSupported()) return Promise.resolve({});
    return caches.has(LIBRARY_CACHE).then(function (has) {
      if (!has) return {};
      return caches.open(LIBRARY_CACHE).then(function (cache) { return cache.keys(); }).then(function (reqs) {
        var out = {};
        reqs.forEach(function (r) { try { out[new URL(r.url).pathname] = 1; } catch (e) { /* skip */ } });
        return out;
      });
    }).catch(function () { return {}; });
  }

  function setBundleOfflineButton(btn, saved) {
    btn.classList.toggle('is-on', saved);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.innerHTML = saved ? '&#10003; Downloaded' : 'Download offline';
    btn.title = saved ? 'Remove the offline download of this text' : 'Download this text to read without a connection';
    btn.setAttribute('aria-label', saved ? 'Downloaded. Remove the offline download of this text.' : 'Download this text for offline reading.');
  }

  async function toggleBundleOffline(btn) {
    if (!btn || btn.dataset.busy === '1') return;
    var text = getText(btn.dataset.text);
    if (!text || !text.bundle || !offlineSupported()) return;
    var saved = btn.getAttribute('aria-pressed') === 'true';
    var msg = btn.parentNode ? btn.parentNode.querySelector('.offline-msg') : null;
    var abs = new URL(text.bundle, location.href).href;
    btn.dataset.busy = '1';
    btn.disabled = true;
    if (msg) { msg.textContent = ''; msg.classList.remove('is-error'); clearTimeout(msg._t); }
    try {
      if (saved) {
        var cache = await caches.open(LIBRARY_CACHE);
        await cache.delete(abs);
        var left = await cache.match(abs, { ignoreSearch: true });
        if (left) throw new Error('Could not remove the offline download');
        setBundleOfflineButton(btn, false);
        showOfflineMsg(msg, 'Offline download removed.');
      } else {
        btn.innerHTML = 'Downloading&hellip;';
        var res = await fetch(new Request(text.bundle, { cache: 'no-store' }));
        if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
        var cache2 = await caches.open(LIBRARY_CACHE);
        await cache2.put(abs, res);
        var kept = await cache2.match(abs, { ignoreSearch: true });
        if (!kept) throw new Error('Could not store the offline download');
        setBundleOfflineButton(btn, true);
        showOfflineMsg(msg, 'Downloaded for offline reading.');
      }
    } catch (e) {
      setBundleOfflineButton(btn, saved);
      showOfflineMsg(msg, saved ? 'Could not remove the offline download.' : 'Could not download. Check your connection.', true);
    }
    delete btn.dataset.busy;
    btn.disabled = false;
  }

  function setOfflineButton(btn, saved) {
    btn.classList.toggle('is-on', saved);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.innerHTML = saved ? '&#10003; Saved offline' : 'Save offline';
    btn.title = saved ? 'Remove the offline copy of this section' : 'Save this section to read without a connection';
    btn.setAttribute('aria-label', saved ? 'Saved offline. Remove the offline copy of this section.' : 'Save this section for offline reading.');
  }

  function showOfflineMsg(msg, text, isError) {
    if (!msg) return;
    msg.textContent = text;
    msg.classList.toggle('is-error', !!isError);
    clearTimeout(msg._t);
    msg._t = setTimeout(function () {
      msg.textContent = '';
      msg.classList.remove('is-error');
    }, isError ? 6000 : 3500);
  }

  function updateSidebarOffline(sectionId, saved) {
    Array.prototype.forEach.call(view.querySelectorAll('.section-list a[data-section]'), function (a) {
      if (a.dataset.section !== sectionId) return;
      var mark = a.querySelector('.sec-off');
      if (mark) mark.hidden = !saved;
    });
  }

  async function toggleOfflineSection(btn) {
    if (!btn || btn.dataset.busy === '1') return;
    var text = getText(btn.dataset.text);
    var section = text && text.sections.find(function (s) { return s.id === btn.dataset.section; });
    var rel = text && section && sectionFileRel(text, section);
    if (!rel || !offlineSupported()) return;
    var saved = btn.getAttribute('aria-pressed') === 'true';
    var msg = btn.parentNode ? btn.parentNode.querySelector('.offline-msg') : null;
    var abs = new URL(rel, location.href).href;
    btn.dataset.busy = '1';
    btn.disabled = true;
    if (msg) { msg.textContent = ''; msg.classList.remove('is-error'); clearTimeout(msg._t); }
    try {
      if (saved) {
        var cache = await caches.open(OFFLINE_CACHE);
        await cache.delete(abs);
        var left = await cache.match(abs, { ignoreSearch: true });
        if (left) throw new Error('Could not remove the offline copy');
        setOfflineButton(btn, false);
        updateSidebarOffline(section.id, false);
        showOfflineMsg(msg, 'Offline copy removed.');
      } else {
        var res = await fetch(rel);
        if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
        var cache2 = await caches.open(OFFLINE_CACHE);
        await cache2.put(abs, res);
        var kept = await cache2.match(abs, { ignoreSearch: true });
        if (!kept) throw new Error('Could not store the offline copy');
        setOfflineButton(btn, true);
        updateSidebarOffline(section.id, true);
        showOfflineMsg(msg, 'Saved for offline reading.');
      }
    } catch (e) {
      showOfflineMsg(msg, saved ? 'Could not remove the offline copy.' : 'Could not save. Check your connection.', true);
    }
    delete btn.dataset.busy;
    btn.disabled = false;
  }

  function buildRefIndex() {
    encById = {};
    lexById = {};
    lexByEnc = {};
    lexByFold = {};
    encByFold = {};
    encCats = [];
    lexCats = [];
    var arts = (encyclopedia && encyclopedia.articles) || [];
    var terms = (lexicon && lexicon.terms) || [];
    arts.forEach(function (a) {
      encById[a.id] = a;
      a._hay = fold(a.title + ' ' + a.category + ' ' + a.text);
      encByFold[fold(a.title)] = a;
      if (encCats.indexOf(a.category) === -1) encCats.push(a.category);
    });
    terms.forEach(function (t) {
      lexById[t.id] = t;
      t._hay = fold(t.term + ' ' + t.deva + ' ' + t.gloss + ' ' + (t.senses || []).join(' ') + ' ' + t.cat);
      lexByFold[fold(t.term)] = t;
      if (lexCats.indexOf(t.cat) === -1) lexCats.push(t.cat);
      if (t.enc) (lexByEnc[t.enc] = lexByEnc[t.enc] || []).push(t);
    });
  }

  /* ---------- full-text search ---------- */

  // Keep in sync with STOP_WORDS in scripts/build_search_index.py.
  var SEARCH_STOP = {};
  ('a an the and or of to in is was were be been being that this these those it its ' +
    'he she they them his her their you your we our us me my i as at by for from on with ' +
    'not but if then than so such do does did done have has had will shall should would ' +
    'can could may might must there here when where who whom which what how why all any ' +
    'both each few more most other some no nor only own same too very just also into over ' +
    'under about up out off again further once during before after above below between ' +
    'through against because until while s t o').split(' ').forEach(function (w) { SEARCH_STOP[w] = 1; });

  var SEARCH_WORD_RE = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0900-\u097F]+/g;
  var SNIPPET_WORD_RE = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0900-\u097F]+/g;

  var SEARCH_TOKEN_RE = /^(?:[a-z0-9]+|[\u0900-\u097f]+)$/;

  // Keep in sync with add_postings() in scripts/build_search_index.py.
  function phraseTokens(s) {
    var out = [];
    var found = String(s || '').match(SEARCH_WORD_RE) || [];
    found.forEach(function (raw) {
      var w = fold(raw);
      if (!w || !SEARCH_TOKEN_RE.test(w)) return;
      out.push(w);
    });
    return out;
  }

  function parseSearchQuery(q) {
    var terms = [];
    var phrases = [];
    var phraseSeen = {};
    function addTerm(raw) {
      if (SEARCH_STOP[raw.toLowerCase()]) return;
      var w = fold(raw);
      if (w.length < 2 || !SEARCH_TOKEN_RE.test(w)) return;
      if (terms.indexOf(w) === -1) terms.push(w);
    }
    function addPhrase(text) {
      var toks = phraseTokens(text);
      if (!toks.length) return;
      var key = toks.join(' ');
      if (phraseSeen[key]) return;
      phraseSeen[key] = 1;
      phrases.push(toks);
    }
    var text = String(q || '');
    var plain = '';
    var inQuote = false;
    var buf = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '"' || ch === '\u201C' || ch === '\u201D') {
        if (inQuote) {
          addPhrase(buf);
          buf = '';
          inQuote = false;
        } else {
          var found = plain.match(SEARCH_WORD_RE) || [];
          found.forEach(addTerm);
          plain = '';
          inQuote = true;
        }
      } else if (inQuote) {
        buf += ch;
      } else {
        plain += ch;
      }
    }
    if (inQuote) addPhrase(buf);
    else {
      var rest = plain.match(SEARCH_WORD_RE) || [];
      rest.forEach(addTerm);
    }
    return { terms: terms, phrases: phrases };
  }

  function loadSearchShard(textId) {
    if (!searchShards[textId]) {
      searchShards[textId] = fetch('data/search/' + encodeURIComponent(textId) + '.json')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .catch(function () { delete searchShards[textId]; return null; });
    }
    return searchShards[textId];
  }

  // Decode positional postings: doc delta, position count, position deltas.
  // Keep in sync with encode_postings() in scripts/build_search_index.py.
  function decodePostings(b64) {
    var bin = atob(b64);
    var out = [], i = 0, prevDoc = 0;
    function readVar() {
      var v = 0, shift = 0, b;
      do {
        if (i >= bin.length) return null;
        b = bin.charCodeAt(i++);
        v |= (b & 0x7f) << shift;
        shift += 7;
      } while (b & 0x80);
      return v;
    }
    while (i < bin.length) {
      var dd = readVar();
      if (dd === null) break;
      var doc = prevDoc + dd;
      prevDoc = doc;
      var count = readVar();
      if (count === null) break;
      var positions = [], prevPos = 0;
      for (var j = 0; j < count; j++) {
        var pd = readVar();
        if (pd === null) break;
        prevPos += pd;
        positions.push(prevPos);
      }
      out.push({ doc: doc, positions: positions });
    }
    return out;
  }

  function intersectLists(lists) {
    lists.sort(function (a, b) { return a.length - b.length; });
    var res = lists[0];
    for (var i = 1; i < lists.length && res.length; i++) {
      var a = res, b = lists[i], out = [], x = 0, y = 0;
      while (x < a.length && y < b.length) {
        if (a[x] === b[y]) { out.push(a[x]); x++; y++; }
        else if (a[x] < b[y]) x++; else y++;
      }
      res = out;
    }
    return res;
  }

  function sortedHas(list, value) {
    var lo = 0, hi = list.length - 1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var x = list[mid];
      if (x === value) return true;
      if (x < value) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }

  function matchShard(shard, parsed) {
    if (!shard || !shard.terms) return [];
    var cache = {};
    function records(word) {
      if (Object.prototype.hasOwnProperty.call(cache, word)) return cache[word];
      var enc = shard.terms[word];
      cache[word] = enc ? decodePostings(enc) : null;
      return cache[word];
    }
    function docsForPhrase(phrase) {
      var lists = [], counts = [];
      for (var i = 0; i < phrase.length; i++) {
        var recs = records(phrase[i]);
        if (!recs || !recs.length) return [];
        lists.push(recs);
        var occ = 0;
        for (var r = 0; r < recs.length; r++) occ += recs[r].positions.length;
        counts.push(occ);
      }
      if (phrase.length === 1) {
        return lists[0].map(function (rec) { return rec.doc; });
      }
      var docLists = lists.map(function (recs) {
        return recs.map(function (rec) { return rec.doc; });
      });
      var candidates = intersectLists(docLists);
      if (!candidates.length) return [];
      var maps = lists.map(function (recs) {
        var m = Object.create(null);
        for (var i = 0; i < recs.length; i++) m[recs[i].doc] = recs[i].positions;
        return m;
      });
      var anchor = 0;
      for (var a = 1; a < counts.length; a++) if (counts[a] < counts[anchor]) anchor = a;
      var out = [];
      for (var c = 0; c < candidates.length; c++) {
        var doc = candidates[c];
        var poses = maps[anchor][doc];
        if (!poses) continue;
        for (var pi = 0; pi < poses.length; pi++) {
          var startPos = poses[pi] - anchor;
          if (startPos < 0) continue;
          var ok = true;
          for (var j = 0; j < phrase.length; j++) {
            if (j === anchor) continue;
            var other = maps[j][doc];
            if (!other || !sortedHas(other, startPos + j)) { ok = false; break; }
          }
          if (ok) { out.push(doc); break; }
        }
      }
      return out;
    }
    var lists = [];
    for (var t = 0; t < parsed.terms.length; t++) {
      var recs = records(parsed.terms[t]);
      if (!recs || !recs.length) return [];
      var docs = [];
      for (var i = 0; i < recs.length; i++) docs.push(recs[i].doc);
      lists.push(docs);
    }
    for (var p = 0; p < parsed.phrases.length; p++) {
      var phraseDocs = docsForPhrase(parsed.phrases[p]);
      if (!phraseDocs.length) return [];
      lists.push(phraseDocs);
    }
    if (!lists.length) return [];
    return lists.length === 1 ? lists[0] : intersectLists(lists);
  }

  function searchKindWord(kind) {
    return kind === 'verse' ? 'Verse' : (kind === 'purport' ? 'Purport' : 'Passage');
  }

  function searchOptionList() {
    var h = '<option value="all"' + (ui.search.scope === 'all' ? ' selected' : '') + '>All scriptures and encyclopedia</option>' +
      '<option value="eoh"' + (ui.search.scope === 'eoh' ? ' selected' : '') + '>Encyclopedia of Hinduism</option>';
    texts.forEach(function (t) {
      h += '<option value="' + attr(t.id) + '"' + (ui.search.scope === t.id ? ' selected' : '') + '>' + esc(t.title) + '</option>';
    });
    return h;
  }

  function searchHintHTML(q) {
    if (q) {
      return '<div class="search-hint"><p>Type a word, or put a phrase in double quotes like &ldquo;action without attachment&rdquo;. Common words such as &ldquo;the&rdquo; and &ldquo;and&rdquo; are skipped outside quotes.</p></div>';
    }
    return '<div class="search-hint">' +
      '<p>Type a word to search every scripture and the Encyclopedia of Hinduism at once. Each result shows a short excerpt and opens the passage or encyclopedia entry.</p>' +
      '<p class="search-tips">Tips: punctuation and accents are ignored, so <em>moksha</em> finds <em>mokṣa</em>. Several words must all appear in the same passage or entry. Put a phrase in double quotes to find the exact words in order, like <em>&ldquo;action without attachment&rdquo;</em>. Sanskrit words are matched by their transliteration, and Devanagari text like <span lang="hi">राम</span> works too.</p>' +
      '</div>';
  }

  function syncSearchURL() {
    try {
      var q = ui.search.q.trim();
      var hash = '#/search' + (q ? '?q=' + encodeURIComponent(q) + (ui.search.scope !== 'all' ? '&scope=' + encodeURIComponent(ui.search.scope) : '') : '');
      history.replaceState(null, '', hash);
    } catch (e) { /* history blocked */ }
  }

  function renderSearchPage(route) {
    ui.composer = null;
    var q = route.q || '';
    var scope = route.scope || 'all';
    if (scope !== 'all' && scope !== 'eoh' && !textById[scope]) scope = 'all';
    ui.search.q = q;
    ui.search.scope = scope;
    ui.search.seq++;
    ui.search.byText = {};
    ui.search.meta = {};
    ui.search.total = 0;
    ui.search.shown = 60;
    ui.search.loading = false;
    ui.search.failed = 0;
    ui.search.tokens = [];
    ui.search.tokenSet = {};
    ui.search.phrases = [];
    ui.search.eohDocs = null;
    ui.search.eohMeta = null;
    ui.search.eohFailed = false;
    view.innerHTML = '<div class="ref-view search-view">' +
      '<header class="ref-head">' +
      '<p class="crumb">Search</p>' +
      '<h1 class="ref-title">Search scriptures and encyclopedia</h1>' +
      '<p class="ref-sub">Look through the translations and transliterations of all ' + texts.length + ' texts and the Encyclopedia of Hinduism. Open any result to read the passage or entry in place.</p>' +
      '</header>' +
      '<div class="ref-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="textSearch" class="ref-search" placeholder="Search scriptures and encyclopedia&hellip;" value="' + attr(q) + '" aria-label="Search scriptures and encyclopedia" autocomplete="off"></div>' +
      '<div class="search-row"><label class="field search-scope-field"><span>Search in</span>' +
      '<select id="searchScope" aria-label="Choose which scripture to search">' + searchOptionList() + '</select></label>' +
      '<p class="search-status" id="searchStatus" role="status" aria-live="polite"></p></div>' +
      '</div>' +
      '<div id="searchResults" class="search-results"></div>' +
      '</div>';
    document.title = 'Search — Shruti';
    window.scrollTo(0, 0);
    if (q.trim()) runSearch();
    else document.getElementById('searchResults').innerHTML = searchHintHTML('');
  }

  async function runSearch() {
    if (parseRoute().name !== 'search') return;
    var resultsEl = document.getElementById('searchResults');
    var statusEl = document.getElementById('searchStatus');
    if (!resultsEl || !statusEl) return;
    var seq = ++ui.search.seq;
    var q = ui.search.q.trim();
    var parsed = parseSearchQuery(q);
    var tokens = parsed.terms;
    var phrases = parsed.phrases;
    var tokenSet = {};
    tokens.forEach(function (t) { tokenSet[t] = 1; });
    ui.search.tokens = tokens;
    ui.search.tokenSet = tokenSet;
    ui.search.phrases = phrases;
    ui.search.byText = {};
    ui.search.meta = {};
    ui.search.total = 0;
    ui.search.shown = 60;
    ui.search.failed = 0;
    ui.search.doneCount = 0;
    ui.search.eohDocs = null;
    ui.search.eohMeta = null;
    ui.search.eohFailed = false;
    syncSearchURL();
    if (!tokens.length && !phrases.length) {
      resultsEl.innerHTML = searchHintHTML(q);
      statusEl.textContent = '';
      return;
    }
    var includeEoh = ui.search.scope === 'all' || ui.search.scope === 'eoh';
    var scopeIds = [];
    if (ui.search.scope !== 'eoh') {
      texts.forEach(function (t, ti) {
        if (ui.search.scope === 'all' || ui.search.scope === t.id) scopeIds.push(ti);
      });
      if (!scopeIds.length) texts.forEach(function (t, ti) { scopeIds.push(ti); });
    }
    ui.search.scopeIds = scopeIds;
    ui.search.loading = true;
    resultsEl.innerHTML = '';
    var byText = ui.search.byText;
    var total = 0;
    var sourceCount = scopeIds.length + (includeEoh ? 1 : 0);
    statusEl.textContent = scopeIds.length
      ? 'Searching ' + sourceCount + (sourceCount === 1 ? ' source…' : ' sources…')
      : 'Searching the Encyclopedia of Hinduism…';
    var renderTimer = null;
    function scheduleRender() {
      if (renderTimer) return;
      renderTimer = setTimeout(function () {
        renderTimer = null;
        if (seq !== ui.search.seq) return;
        ui.search.total = total;
        renderSearchResults(seq);
      }, 180);
    }
    var cursor = 0;
    async function worker() {
      while (cursor < scopeIds.length) {
        if (seq !== ui.search.seq) return;
        var ti = scopeIds[cursor++];
        var t = texts[ti];
        var shard = await loadSearchShard(t.id);
        if (seq !== ui.search.seq) return;
        ui.search.doneCount++;
        if (!shard) {
          ui.search.failed++;
        } else {
          ui.search.meta[ti] = shard;
          var docs = matchShard(shard, parsed);
          if (docs.length) { byText[ti] = docs; total += docs.length; }
        }
        ui.search.total = total;
        statusEl.textContent = 'Searching ' + ui.search.doneCount + ' of ' + sourceCount + ' sources…';
        scheduleRender();
      }
    }
    async function runEohSearch() {
      var res;
      try {
        var shard = await loadSearchShard('eoh');
        if (seq !== ui.search.seq) return;
        if (!shard) {
          res = { failed: true };
        } else {
          var docs = matchShard(shard, parsed);
          if (!docs.length) {
            res = { shard: shard, docs: [] };
          } else {
            var data = await loadEoh();
            if (seq !== ui.search.seq) return;
            res = data ? { shard: shard, docs: docs } : { failed: true };
          }
        }
      } catch (e) {
        res = { failed: true };
      }
      if (seq !== ui.search.seq) return;
      ui.search.doneCount++;
      if (res.failed) {
        ui.search.eohFailed = true;
      } else if (res.docs.length) {
        ui.search.eohMeta = res.shard;
        ui.search.eohDocs = res.docs;
        total += res.docs.length;
      }
      ui.search.total = total;
      statusEl.textContent = 'Searching ' + ui.search.doneCount + ' of ' + sourceCount + ' sources…';
      scheduleRender();
    }
    var workers = [];
    var n = Math.min(6, scopeIds.length);
    for (var w = 0; w < n; w++) workers.push(worker());
    if (includeEoh) workers.push(runEohSearch());
    await Promise.all(workers);
    if (seq !== ui.search.seq) return;
    if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
    ui.search.loading = false;
    ui.search.total = total;
    renderSearchResults(seq);
    updateSearchStatus(seq);
  }

  function updateSearchStatus(seq) {
    if (seq !== ui.search.seq) return;
    var statusEl = document.getElementById('searchStatus');
    if (!statusEl) return;
    var q = ui.search.q.trim();
    var total = ui.search.total;
    var scope = ui.search.scope;
    var scoped = scope !== 'all' && scope !== 'eoh' ? getText(scope) : null;
    var eohN = (ui.search.eohDocs || []).length;
    var textN = Math.max(0, total - eohN);
    var failMsg = '';
    if (ui.search.failed) {
      failMsg += ' ' + ui.search.failed + ' of ' + ui.search.scopeIds.length + ' scriptures could not load. Connect once and search again to save search data for offline use.';
    }
    if (ui.search.eohFailed) {
      failMsg += ' The Encyclopedia of Hinduism could not load. Connect once and search again to save it for offline use.';
    }
    var msg;
    if (!total) {
      if (scope === 'eoh' && ui.search.eohFailed) {
        msg = 'The Encyclopedia of Hinduism could not load. Connect once and search again to save it for offline use.';
      } else if (ui.search.failed && ui.search.failed === ui.search.scopeIds.length) {
        msg = 'Search data could not load. Connect once and search again to save search data for offline use.';
        if (ui.search.eohFailed) msg += ' The Encyclopedia of Hinduism could not load.';
      } else {
        msg = 'No results match \u201c' + q + '\u201d' +
          (scope === 'eoh' ? ' in the Encyclopedia of Hinduism' : (scoped ? ' in ' + scoped.title : '')) +
          (ui.search.phrases.length
            ? '. Try fewer words, remove the quotes, or check the spelling.'
            : '. Try fewer words or check the spelling.') + failMsg;
      }
    } else {
      if (scope === 'eoh') {
        msg = total + (total === 1 ? ' encyclopedia entry' : ' encyclopedia entries');
      } else if (scoped) {
        msg = total + (total === 1 ? ' passage' : ' passages') + ' in ' + scoped.title;
      } else if (eohN && textN) {
        msg = total + ' results: ' + textN + ' scripture ' + (textN === 1 ? 'passage' : 'passages') +
          ' and ' + eohN + ' encyclopedia ' + (eohN === 1 ? 'entry' : 'entries');
      } else if (eohN) {
        msg = eohN + ' encyclopedia ' + (eohN === 1 ? 'entry' : 'entries');
      } else {
        msg = textN + (textN === 1 ? ' passage' : ' passages') + ' across all scriptures';
      }
      msg += failMsg;
    }
    statusEl.textContent = msg;
  }

  function snippetHTML(original, query) {
    original = String(original || '').replace(/\s+/g, ' ').trim();
    if (!original) return null;
    var words = [], m;
    var re = new RegExp(SNIPPET_WORD_RE.source, 'g');
    while ((m = re.exec(original))) {
      words.push({ start: m.index, end: m.index + m[0].length, fold: fold(m[0]) });
    }
    if (!words.length) return null;
    var tokenSet = query.tokenSet || {};
    var phrases = query.phrases || [];
    var active = new Array(words.length);
    for (var i = 0; i < words.length; i++) {
      if (Object.prototype.hasOwnProperty.call(tokenSet, words[i].fold)) active[i] = true;
    }
    for (var pi = 0; pi < phrases.length; pi++) {
      var phrase = phrases[pi];
      if (!phrase.length || phrase.length > words.length) continue;
      for (var wi = 0; wi + phrase.length <= words.length; wi++) {
        var ok = true;
        for (var pj = 0; pj < phrase.length; pj++) {
          if (words[wi + pj].fold !== phrase[pj]) { ok = false; break; }
        }
        if (ok) {
          for (var pk = 0; pk < phrase.length; pk++) active[wi + pk] = true;
        }
      }
    }
    var first = -1, last = -1;
    for (var ai = 0; ai < words.length; ai++) {
      if (active[ai]) {
        if (first < 0) first = words[ai].start;
        last = words[ai].end;
      }
    }
    if (first < 0) return null;
    var start = 0, end = original.length;
    if (end - start > 300) {
      start = Math.max(0, first - 90);
      end = Math.min(original.length, last + 170);
      if (start > 0) { var sp = original.indexOf(' ', start); if (sp !== -1 && sp < first) start = sp + 1; }
      if (end < original.length) { var sp2 = original.lastIndexOf(' ', end); if (sp2 > last) end = sp2; }
    }
    var out = start > 0 ? '&hellip;' : '';
    var pos = start;
    for (var r = 0; r < words.length; r++) {
      var w = words[r];
      if (w.start < start || w.end > end) continue;
      out += esc(original.slice(pos, w.start));
      out += active[r] ? '<mark>' + esc(original.slice(w.start, w.end)) + '</mark>' : esc(original.slice(w.start, w.end));
      pos = w.end;
    }
    out += esc(original.slice(pos, end));
    if (end < original.length) out += '&hellip;';
    return out;
  }

  function fillResultSnippet(card, seq) {
    if (seq !== ui.search.seq) return;
    var textId = card.getAttribute('data-text');
    var sectionId = card.getAttribute('data-sec');
    var pid = card.getAttribute('data-pid');
    var t = getText(textId);
    if (!t) return;
    var section = t.sections.find(function (s) { return s.id === sectionId; });
    if (!section) return;
    function apply() {
      if (seq !== ui.search.seq || !card.isConnected) return;
      var p = (section.passages || []).find(function (x) { return x.id === pid; });
      if (!p) return;
      var html = snippetHTML(p.text, ui.search);
      if (html === null) html = snippetHTML(p.transliteration, ui.search);
      if (html === null) html = esc(teaser(p.text || '', 170));
      var snip = card.querySelector('.result-snippet');
      if (snip) snip.innerHTML = html;
    }
    if (Array.isArray(section.passages)) apply();
    else ensureSection(t, section).then(apply);
  }

  function fillEohResultSnippet(card, seq) {
    if (seq !== ui.search.seq) return;
    var idx = Number(card.getAttribute('data-eoh'));
    var entry = eoh && eoh.entries[idx];
    if (!entry) return;
    var html = snippetHTML((entry.n ? entry.n + ' ' : '') + (entry.t || ''), ui.search);
    if (html === null) html = snippetHTML(entry.w, ui.search);
    if (html === null) html = esc(teaser(entry.t || entry.n || '', 170));
    var snip = card.querySelector('.result-snippet');
    if (snip) snip.innerHTML = html;
  }

  function renderSearchResults(seq) {
    if (seq !== ui.search.seq) return;
    var el = document.getElementById('searchResults');
    if (!el) return;
    var total = ui.search.total;
    var limit = Math.min(ui.search.shown, 300);
    if (!total) { el.innerHTML = ''; return; }
    var html = '';
    var eohDocs = ui.search.eohDocs || [];
    var eohN = eohDocs.length;
    var textN = Math.max(0, total - eohN);
    // Give the encyclopedia a fair share of the shown results so entries are not
    // hidden behind a long list of scripture matches.
    var eohTarget = 0;
    if (eohN) {
      if (!textN) eohTarget = Math.min(eohN, limit);
      else {
        eohTarget = Math.floor(limit * eohN / total);
        if (eohTarget < 1) eohTarget = 1;
        if (eohTarget > eohN) eohTarget = eohN;
      }
    }
    var textTarget = Math.min(textN, limit - eohTarget);
    eohTarget = Math.min(eohN, limit - textTarget);
    var eohCount = 0;
    if (eohTarget && eoh) {
      for (var ei = 0; ei < eohDocs.length && eohCount < eohTarget; ei++) {
        var idx = eohDocs[ei];
        var entry = eoh.entries[idx];
        if (!entry) continue;
        html += '<a class="result-card result-eoh" href="#/encyclopedia/eoh/' + idx + '" data-eoh="' + idx + '">' +
          '<span class="result-src">Encyclopedia of Hinduism</span>' +
          '<span class="result-top"><span class="result-ref">' + esc(entry.w) + '</span><span class="result-open">Read &rarr;</span></span>' +
          '<p class="result-snippet">&hellip;</p>' +
          '</a>';
        eohCount++;
      }
    }
    var scopeIds = ui.search.scopeIds;
    var textCount = 0;
    for (var s = 0; s < scopeIds.length && textCount < textTarget; s++) {
      var ti = scopeIds[s];
      var docs = ui.search.byText[ti];
      var meta = ui.search.meta[ti];
      if (!docs || !docs.length || !meta) continue;
      var t = texts[ti];
      for (var j = 0; j < docs.length && textCount < textTarget; j++) {
        var row = meta.docs[docs[j]];
        if (!row) continue;
        var secId = meta.sections[row[0]];
        var section = t.sections.find(function (x) { return x.id === secId; });
        var ref = searchKindWord(row[3]) + (row[2] ? ' ' + row[2] : '');
        html += '<a class="result-card" href="' + linkRead(t.id, secId, row[1]) + '" data-text="' + attr(t.id) + '" data-sec="' + attr(secId) + '" data-pid="' + attr(row[1]) + '">' +
          '<span class="result-src">' + esc(t.title) + (section ? ' &middot; ' + esc(section.title) : '') + '</span>' +
          '<span class="result-top"><span class="result-ref">' + esc(ref) + '</span><span class="result-open">Open &rarr;</span></span>' +
          '<p class="result-snippet">&hellip;</p>' +
          '</a>';
        textCount++;
      }
    }
    var count = eohCount + textCount;
    if (total > limit) {
      if (limit < 300) html += '<div class="search-more"><button type="button" class="btn btn-ghost" data-action="search-more">Show more results</button><span class="search-more-note">Showing ' + count + ' of ' + total + '</span></div>';
      else html += '<p class="search-more-note">Showing the first ' + count + ' of ' + total + '. Refine your search to see fewer results.</p>';
    }
    el.innerHTML = html;
    Array.prototype.forEach.call(el.querySelectorAll('.result-card[data-text]'), function (card) { fillResultSnippet(card, seq); });
    Array.prototype.forEach.call(el.querySelectorAll('.result-card[data-eoh]'), function (card) { fillEohResultSnippet(card, seq); });
  }

  /* ---------- routes ---------- */

  function parseRoute() {
    var raw = location.hash.replace(/^#/, '') || '/';
    var qIdx = raw.indexOf('?');
    var path = qIdx === -1 ? raw : raw.slice(0, qIdx);
    var params = new URLSearchParams(qIdx === -1 ? '' : raw.slice(qIdx + 1));
    var seg;
    try {
      seg = path.split('/').filter(Boolean).map(decodeURIComponent);
    } catch (e) { seg = []; }
    if (seg[0] === 'read' && seg[1]) {
      return { name: 'reader', textId: seg[1], sectionId: seg[2] || null, at: params.get('at') || null };
    }
    if (seg[0] === 'bookmarks') {
      return { name: 'bookmarks' };
    }
    if (seg[0] === 'notes') {
      return { name: 'notes', textId: params.get('text') || '' };
    }
    if (seg[0] === 'encyclopedia') {
      if (seg[1] === 'eoh') return { name: 'encyclopedia', eohId: seg[2] != null ? seg[2] : null, id: null, source: 'eoh' };
      return { name: 'encyclopedia', id: seg[1] || null, eohId: null, source: params.get('source') || '' };
    }
    if (seg[0] === 'lexicon') {
      return { name: 'lexicon', id: seg[1] || null };
    }
    if (seg[0] === 'search') {
      return { name: 'search', q: params.get('q') || '', scope: params.get('scope') || 'all' };
    }
    return { name: 'library' };
  }

  function linkRead(textId, sectionId, at) {
    return '#/read/' + encodeURIComponent(textId) + '/' + encodeURIComponent(sectionId) +
      (at ? '?at=' + encodeURIComponent(at) : '');
  }

  function navigate(hash) {
    if (location.hash === hash) renderRoute();
    else location.hash = hash;
  }

  /* ---------- section navigation (arrow keys, swipe) ---------- */

  function readerSectionInfo() {
    var route = parseRoute();
    if (route.name !== 'reader') return null;
    var text = getText(route.textId);
    if (!text || !text.sections || !text.sections.length) return null;
    var section = null;
    if (route.sectionId) section = text.sections.find(function (s) { return s.id === route.sectionId; }) || null;
    if (!section && marks.lastRead && marks.lastRead.textId === text.id) {
      section = text.sections.find(function (s) { return s.id === marks.lastRead.sectionId; }) || null;
    }
    if (!section) section = text.sections[0];
    return { text: text, index: text.sections.indexOf(section) };
  }

  function goToSection(delta) {
    if (ui.sidebarOpen || ui.popover || !toolbar.hidden || ui.composer) return false;
    var info = readerSectionInfo();
    if (!info || info.index < 0) return false;
    var next = info.index + delta;
    if (next < 0 || next >= info.text.sections.length) return false;
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed) return false;
    navigate(linkRead(info.text.id, info.text.sections[next].id));
    return true;
  }

  var swipe = null;

  function onReaderTouchStart(e) {
    swipe = null;
    if (!e.touches || e.touches.length !== 1) return;
    if (parseRoute().name !== 'reader') return;
    if (ui.sidebarOpen || ui.popover || !toolbar.hidden || ui.composer) return;
    var target = e.target;
    if (target && target.closest && target.closest('input, textarea, select, button, a, label, #toolbar, #popover, #sidebar')) return;
    var t = e.touches[0];
    swipe = { x: t.clientX, y: t.clientY, time: Date.now(), id: t.identifier, locked: false };
  }

  function onReaderTouchMove(e) {
    if (!swipe) return;
    var t = e.touches && e.touches[0];
    if (!t || t.identifier !== swipe.id) return;
    var dx = t.clientX - swipe.x;
    var dy = t.clientY - swipe.y;
    if (!swipe.locked) {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      if (Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; }
      swipe.locked = true;
    }
  }

  function onReaderTouchEnd(e) {
    if (!swipe) return;
    var s = swipe;
    swipe = null;
    var t = e.changedTouches && e.changedTouches[0];
    if (!t || t.identifier !== s.id) return;
    var dx = t.clientX - s.x;
    var dy = t.clientY - s.y;
    if (Date.now() - s.time > 900) return;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    goToSection(dx < 0 ? 1 : -1);
  }

  /* ---------- header ---------- */

  function updateHeader(route) {
    var r = route || parseRoute();
    var links = document.querySelectorAll('.topnav a');
    Array.prototype.forEach.call(links, function (a) {
      var nav = a.dataset.nav;
      var active = nav === 'library' ? (r.name === 'library' || r.name === 'reader') : r.name === nav;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var n = totalMarks();
    var badge = document.getElementById('markCount');
    badge.textContent = String(n);
    badge.hidden = n === 0;
    var bn = totalBookmarks();
    var bBadge = document.getElementById('bookmarkCount');
    if (bBadge) {
      bBadge.textContent = String(bn);
      bBadge.hidden = bn === 0;
    }
  }

  /* ---------- restore sidebar / popups ---------- */

  function closePopover() {
    ui.popover = null;
    popover.hidden = true;
    popover.innerHTML = '';
  }

  function hideToolbar() {
    ui.pendingSel = null;
    toolbar.hidden = true;
    toolbar.innerHTML = '';
  }

  function openSidebar() {
    ui.sidebarOpen = true;
    var sb = document.getElementById('sidebar');
    if (sb) sb.classList.add('open');
    overlay.hidden = false;
  }

  function closeSidebar() {
    if (!ui.sidebarOpen) return;
    ui.sidebarOpen = false;
    var sb = document.getElementById('sidebar');
    if (sb) sb.classList.remove('open');
    overlay.hidden = true;
  }

  /* ---------- library view ---------- */

  function sectionUnitText(text, section) {
    var n = section.passages.filter(function (p) { return p.kind !== 'heading'; }).length;
    if (text.id === 'bhagavad-gita') return n + ' verses';
    return n + (n === 1 ? ' passage' : ' passages');
  }

  function cardHTML(t, lr) {
    var targetSection = (lr && lr.textId === t.id && t.sections.some(function (s) { return s.id === lr.sectionId; }))
      ? lr.sectionId : t.sections[0].id;
    var at = (lr && lr.textId === t.id && targetSection === lr.sectionId) ? lr.at : null;
    var count = marksForText(t.id);
    var nSections = t.sectionCount || t.sections.length;
    var word = t.sectionWord || 'sections';
    var unitText = nSections === 1 ? word.replace(/s$/, '') : word;
    var prog = progressOf(t);
    var progHtml = '';
    if (prog.sectionsRead) {
      progHtml = '<div class="card-progress">' +
        '<div class="card-progress-top"><span>' + esc(progressLabel(t, prog)) + '</span>' +
        '<span>' + prog.sectionsRead + ' of ' + prog.totalSections + ' ' + esc(unitText) + ' read</span></div>' +
        '<div class="progress-track" role="progressbar" aria-label="Reading progress in ' + attr(t.title) + '" aria-valuemin="0" aria-valuemax="' + (prog.totalPassages || 1) + '" aria-valuenow="' + prog.passagesRead + '"><span style="width:' + prog.pct + '%"></span></div>' +
        '</div>';
    }
    return '<a class="text-card" href="' + linkRead(t.id, targetSection, at) + '">' +
      (t.nativeTitle ? '<span class="card-native" lang="sa">' + esc(t.nativeTitle) + '</span>' : '') +
      '<span class="card-cat">' + esc(t.category) + '</span>' +
      '<h2>' + esc(t.title) + '</h2>' +
      '<p class="card-desc">' + esc(t.description || '') + '</p>' +
      '<p class="card-meta">' + esc(t.translator) + ' &middot; ' + nSections + ' ' + esc(unitText) + '</p>' +
      progHtml +
      '<span class="card-foot"><span class="card-count">' + (count ? '<span class="pill">' + count + ' in notebook</span>' : (prog.sectionsRead ? (prog.done ? 'Complete' : 'Reading') : 'Not started')) + '</span>' +
      '<span class="card-open">Open &rarr;</span></span></a>';
  }

  var DAILY_MIN = 50;
  var DAILY_MAX = 420;

  function dailyPool() {
    var pool = [];
    texts.forEach(function (t) {
      if ((t.shelf || 'gita-upanishads') !== 'gita-upanishads') return;
      t.sections.forEach(function (s) {
        (s.passages || []).forEach(function (p) {
          if (p.kind === 'heading') return;
          var plain = (p.text || '').trim();
          if (plain.length < DAILY_MIN || plain.length > DAILY_MAX) return;
          pool.push({ text: t, section: s, passage: p, plain: plain });
        });
      });
    });
    return pool;
  }

  function dailySeed(date) {
    var key = date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2);
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return { key: key, index: h >>> 0 };
  }

  function dailyRef(t, s, p) {
    if (t.id === 'bhagavad-gita') return t.title + (p.label ? ' ' + p.label : '');
    var parts = [t.title];
    if (s.title && s.title !== t.title) parts.push(s.title);
    if (p.label) parts.push('verse ' + p.label);
    return parts.join(' · ');
  }

  function verseOfDayHTML() {
    var pool = dailyPool();
    if (!pool.length) return '';
    var date = new Date();
    var seed = dailySeed(date);
    var entry = pool[seed.index % pool.length];
    var t = entry.text, s = entry.section, p = entry.passage;
    var body = entry.plain.replace(/^\d+(?:\.\d+)*\.\s+/, '');
    var dateText = seed.key;
    try {
      dateText = date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { /* keep numeric date */ }
    return '<section class="daily-card" aria-labelledby="dailyTitle">' +
      '<div class="daily-head"><h2 class="daily-kicker" id="dailyTitle">Verse of the day</h2>' +
      '<time class="daily-date" datetime="' + seed.key + '">' + esc(dateText) + '</time></div>' +
      '<blockquote class="daily-text"><p>&ldquo;' + esc(body) + '&rdquo;</p></blockquote>' +
      '<div class="daily-foot"><span class="daily-ref">' + esc(dailyRef(t, s, p)) + '</span>' +
      '<a class="btn btn-primary daily-open" href="' + linkRead(t.id, s.id, p.id) + '">Read in context &rarr;</a></div>' +
      '</section>';
  }

  function renderLibrary() {
    var totalSections = 0, totalPassages = 0;
    texts.forEach(function (t) {
      if (t.passageCount != null) {
        totalSections += t.sectionCount || t.sections.length;
        totalPassages += t.passageCount;
      } else {
        totalSections += t.sections.length;
        t.sections.forEach(function (s) {
          totalPassages += (s.passages || []).filter(function (p) { return p.kind !== 'heading'; }).length;
        });
      }
    });
    var n = totalMarks();
    var encCount = (encyclopedia && encyclopedia.articles) ? encyclopedia.articles.length : 0;
    var lexCount = (lexicon && lexicon.terms) ? lexicon.terms.length : 0;

    var html = '<section class="hero">' +
      '<p class="hero-kicker">Hindu scriptures &middot; offline study</p>' +
      '<h1 class="hero-title">Read slowly. <em>Mark what speaks.</em></h1>' +
      '<p class="hero-sub">The Bhagavad Gita, the Upanishads, the Bhagavatam, the epics, and the Vedas, with an encyclopedia, a Sanskrit lexicon, highlights, and study notes that stay with you on this device.</p>' +
      '<div class="hero-stats">' +
      '<span><strong>' + texts.length + '</strong> scriptures</span>' +
      '<span><strong>' + totalSections + '</strong> sections</span>' +
      '<span><strong>' + totalPassages.toLocaleString() + '</strong> passages</span>' +
      (encCount ? '<span><strong>' + encCount + '</strong> encyclopedia articles</span>' : '') +
      (lexCount ? '<span><strong>' + lexCount + '</strong> lexicon terms</span>' : '') +
      (n ? '<span><strong>' + n + '</strong> notes &amp; highlights saved</span>' : '') +
      '</div></section>';

    html += verseOfDayHTML();

    var lr = marks.lastRead;
    if (lr && textById[lr.textId]) {
      var lt = textById[lr.textId];
      var lsec = lt.sections.find(function (s) { return s.id === lr.sectionId; }) || lt.sections[0];
      html += '<a class="continue-card" href="' + linkRead(lt.id, lsec.id) + '">' +
        '<span class="continue-icon" aria-hidden="true">&#9654;</span>' +
        '<span class="continue-text"><span class="continue-label">Continue reading</span>' +
        '<span class="continue-title">' + esc(lt.title) + (lsec.title !== lt.title ? ' &middot; ' + esc(lsec.title) : '') + '</span></span>' +
        '<span class="continue-arrow" aria-hidden="true">&rarr;</span></a>';
    }

    if (encCount || lexCount) {
      html += '<h2 class="library-label">Study aids</h2><div class="aids-grid">' +
        (encCount ? '<a class="aid-card" href="#/encyclopedia"><span class="card-cat">Encyclopedia</span>' +
          '<h2>Scriptures, concepts &amp; people</h2>' +
          '<p>' + encCount + ' short articles on the texts you read, the ideas they teach, and the figures and deities in them.</p>' +
          '<span class="aid-foot"><span>' + encCount + ' articles</span><span class="card-open">Browse &rarr;</span></span></a>' : '') +
        (lexCount ? '<a class="aid-card" href="#/lexicon"><span class="card-cat">Lexicon</span>' +
          '<h2>Sanskrit words &amp; meanings</h2>' +
          '<p>' + lexCount + ' key terms with short meanings, Monier-Williams senses, and the verses where they appear.</p>' +
          '<span class="aid-foot"><span>' + lexCount + ' terms</span><span class="card-open">Browse &rarr;</span></span></a>' : '') +
        '</div>';
    }

    var shelves = (catalog && catalog.shelves) || [{ id: 'gita-upanishads', title: 'The library', blurb: '' }];
    shelves.forEach(function (sh) {
      var list = texts.filter(function (t) { return (t.shelf || 'gita-upanishads') === sh.id; });
      if (!list.length) return;
      html += '<section class="shelf"><div class="shelf-head"><h2 class="shelf-title">' + esc(sh.title) +
        (list.length > 1 ? ' <span class="shelf-count">' + list.length + ' texts</span>' : '') + '</h2>' +
        (sh.blurb ? '<p class="shelf-blurb">' + esc(sh.blurb) + '</p>' : '') + '</div>' +
        '<div class="card-grid">' + list.map(function (t) { return cardHTML(t, lr); }).join('') + '</div></section>';
    });

    view.innerHTML = html;
    document.title = 'Shruti — Scripture Reading & Study';
  }

  /* ---------- reader view ---------- */

  function notesInnerHTML(key) {
    var list = marks.notes[key] || [];
    if (!list.length) return '';
    return list.map(function (n) {
      return '<div class="note-card">' +
        '<div class="note-top"><span class="note-tag">Note</span><time>' + esc(fmtDate(n.createdAt)) + '</time>' +
        '<button class="iconbtn" data-action="delete-note" data-key="' + attr(key) + '" data-note="' + attr(n.id) + '" aria-label="Delete note" title="Delete note">&#10005;</button></div>' +
        (n.quote ? '<blockquote class="note-quote">&ldquo;' + esc(n.quote) + '&rdquo;</blockquote>' : '') +
        '<p class="note-text">' + esc(n.text).replace(/\n/g, '<br>') + '</p>' +
        '</div>';
    }).join('');
  }

  function composerHTML(quote, key) {
    return '<div class="composer-card">' +
      (quote ? '<blockquote class="note-quote">&ldquo;' + esc(quote) + '&rdquo;</blockquote>' : '') +
      '<textarea class="composer-input" data-composer-input placeholder="Write your note&hellip;" rows="3" aria-label="Note text"></textarea>' +
      '<div class="composer-actions">' +
      '<button class="btn btn-primary" data-action="save-note" data-key="' + attr(key) + '">Save note</button>' +
      '<button class="btn btn-ghost" data-action="cancel-note">Cancel</button>' +
      '<span class="composer-hint">Ctrl+Enter to save</span>' +
      '</div></div>';
  }

  function highlightHTML(plain, ranges) {
    if (!ranges || !ranges.length) return esc(plain);
    var sorted = ranges.slice().sort(function (a, b) { return a.start - b.start; });
    var out = '', pos = 0;
    sorted.forEach(function (r) {
      if (r.start < pos || r.end <= r.start) return;
      if (r.start > pos) out += esc(plain.slice(pos, r.start));
      out += '<mark class="hl hl-' + esc(r.color) + '" data-start="' + r.start + '" data-end="' + r.end + '">' +
        esc(plain.slice(r.start, r.end)) + '</mark>';
      pos = r.end;
    });
    if (pos < plain.length) out += esc(plain.slice(pos));
    return out;
  }

  function hasFullRange(key, len, color) {
    return (marks.highlights[key] || []).some(function (r) { return r.start === 0 && r.end === len && r.color === color; });
  }

  function passageHTML(text, section, p) {
    if (p.kind === 'heading') return '<h3 class="block-heading">' + esc(p.text) + '</h3>';
    var key = pkey(text.id, section.id, p.id);
    var ranges = marks.highlights[key];
    var labelPrefix = p.kind === 'verse' ? 'Verse' : (p.kind === 'purport' ? 'Purport' : 'Passage');
    var composing = ui.composer && ui.composer.key === key;
    var selected = !!ui.selected[key];
    var mainLang = (text.lang && text.lang !== 'en') ? ' lang="' + attr(text.lang) + '"' : '';
    var html = '<article class="passage' + (selected ? ' is-selected' : '') + '" data-key="' + attr(key) + '" data-passage="' + attr(p.id) + '">';
    if (p.label) html += '<div class="passage-label">' + labelPrefix + ' ' + esc(p.label) + '</div>';
    html += '<div class="passage-text"' + mainLang + '>' + highlightHTML(p.text, ranges) + '</div>';
    if (marks.prefs.sanskrit && p.sanskrit) {
      html += '<div class="passage-sanskrit" lang="sa">' + sanskritWordsHTML(p.sanskrit) + '</div>';
    }
    if (marks.prefs.translit && p.transliteration) {
      html += '<div class="passage-translit">' + esc(p.transliteration).replace(/\n/g, '<br>') + '</div>';
    }
    if ((text.altLabel || text.secondTranslator) && marks.prefs.alt && p.alt) {
      html += '<div class="passage-alt"><span class="alt-tag">' + esc(text.altLabel || text.secondTranslator) + '</span>' + esc(p.alt) + '</div>';
    }
    html += '<div class="passage-actions"><span class="swatches">';
    COLORS.forEach(function (c) {
      html += '<button class="dot dot-' + c.id + (hasFullRange(key, p.text.length, c.id) ? ' is-on' : '') +
        '" data-action="mark-passage" data-key="' + attr(key) + '" data-color="' + c.id +
        '" title="Highlight this whole passage in ' + c.label + '" aria-label="Highlight this whole passage in ' + c.label + '"></button>';
    });
    html += '</span><button class="action-btn" data-action="compose-note" data-key="' + attr(key) + '">+ Note</button>' +
      bookmarkButtonHTML(key) + selectButtonHTML(key) +
      '<button class="action-btn" data-action="share-passage" data-key="' + attr(key) + '">Share</button></div>';
    html += '<div class="passage-composer">' + (composing ? composerHTML(ui.composer.quote, key) : '') + '</div>';
    html += '<div class="passage-notes">' + notesInnerHTML(key) + '</div>';
    html += '</article>';
    return html;
  }

  async function renderReader(route, keepScroll, seq) {
    var text = getText(route.textId);
    if (!text) {
      view.innerHTML = '<div class="error-panel"><h1>Scripture not found</h1><p>This text is not in the library. <a href="#/">Go back to the library</a>.</p></div>';
      return;
    }
    var section = null;
    if (route.sectionId) section = text.sections.find(function (s) { return s.id === route.sectionId; }) || null;
    if (!section && marks.lastRead && marks.lastRead.textId === text.id) {
      section = text.sections.find(function (s) { return s.id === marks.lastRead.sectionId; }) || null;
    }
    if (!section) section = text.sections[0];
    if (!Array.isArray(section.passages)) {
      view.innerHTML = '<p class="loading">Loading ' + esc(section.title) + '&hellip;</p>';
      var ok = await ensureSection(text, section);
      if (seq !== renderSeq) return;
      if (!ok) {
        view.innerHTML = '<div class="error-panel"><h1>This section could not load</h1><p>Check your connection, then <a href="' + linkRead(text.id, section.id) + '">try again</a>.</p></div>';
        return;
      }
    }
    var si = text.sections.indexOf(section);
    var savedPaths = await savedSectionPaths();
    var bundlePaths = await downloadedBundlePaths();
    if (seq !== renderSeq) return;
    var currentRel = sectionFileRel(text, section);
    var currentSaved = currentRel ? !!savedPaths[sectionPath(currentRel)] : false;
    var bundleRel = text.bundle || null;
    var bundleSaved = bundleRel ? !!bundlePaths[new URL(bundleRel, location.href).pathname] : false;

    marks.lastRead = { textId: text.id, sectionId: section.id, at: route.at || null };
    markSectionRead(text.id, section.id);
    saveMarks();
    var prog = progressOf(text);

    var html = '<div class="reader">';
    // sidebar
    html += '<aside class="sidebar" id="sidebar" aria-label="Contents">' +
      '<a class="side-back" href="#/">&larr; Library</a>' +
      '<h2 class="side-title">' + esc(text.title) + '</h2>' +
      (text.nativeTitle ? '<p class="side-native" lang="sa">' + esc(text.nativeTitle) + '</p>' : '') +
      '<p class="side-progress-text">' + prog.sectionsRead + ' of ' + prog.totalSections + ' ' + esc(sectionUnitWord(text, prog.totalSections)) + ' read' + (prog.done ? ' &middot; Complete' : '') + '</p>' +
      '<p class="side-label">Contents</p><nav class="section-list">';
    text.sections.forEach(function (s, idx) {
      var srel = sectionFileRel(text, s);
      var sSaved = srel && !!savedPaths[sectionPath(srel)];
      var sRead = isSectionRead(text.id, s.id);
      var sClass = [];
      if (s.id === section.id) sClass.push('current');
      if (sRead) sClass.push('is-read');
      html += '<a href="' + linkRead(text.id, s.id) + '"' + (sClass.length ? ' class="' + sClass.join(' ') + '"' : '') + (s.id === section.id ? ' aria-current="true"' : '') + ' data-section="' + attr(s.id) + '">' +
        '<span class="sec-num">' + String(idx + 1).padStart(2, '0') + '</span><span class="sec-title">' + esc(s.title) + '</span>' +
        (sRead ? '<span class="sec-read" title="Read" aria-label="Read">&#10003;</span>' : '') +
        (srel && offlineSupported() ? '<span class="sec-off" title="Saved offline" aria-label="Saved offline"' + (sSaved ? '' : ' hidden') + '>&#10003;</span>' : '') +
        '</a>';
    });
    html += '</nav><a class="side-notes" href="#/notes?text=' + encodeURIComponent(text.id) + '">Notes &amp; highlights on this text</a></aside>';

    // main
    html += '<div class="reader-main">' +
      '<button class="contents-btn" data-action="toggle-sidebar" aria-label="Show contents">&#9776; Contents</button>' +
      '<header class="section-head"><p class="crumb">' + (section.title === text.title
        ? esc(text.category) + ' &middot; ' + esc(text.translator)
        : esc(text.title) + (text.nativeTitle ? ' &middot; <span lang="sa">' + esc(text.nativeTitle) + '</span>' : '')) + '</p>' +
      '<h1>' + esc(section.title) + '</h1>' +
      (section.subtitle ? '<p class="section-sub">' + esc(section.subtitle) + '</p>' : '') + '</header>' +
      '<div class="read-progress">' +
      '<div class="read-progress-top"><span class="read-progress-title">Reading progress</span>' +
      '<span class="read-progress-label">' + esc(progressLabel(text, prog)) + '</span></div>' +
      '<div class="progress-track" role="progressbar" aria-label="Reading progress in ' + attr(text.title) + '" aria-valuemin="0" aria-valuemax="' + (prog.totalPassages || 1) + '" aria-valuenow="' + prog.passagesRead + '" aria-valuetext="' + attr(prog.passagesRead + ' of ' + prog.totalPassages + ' ' + progressWord(text).toLowerCase() + (prog.totalPassages === 1 ? '' : 's') + ' read, ' + Math.round(prog.pct) + ' percent') + '"><span style="width:' + prog.pct + '%"></span></div>' +
      '<p class="read-progress-sub">' + prog.sectionsRead + ' of ' + prog.totalSections + ' ' + esc(sectionUnitWord(text, prog.totalSections)) + ' read' + (prog.done ? ' &middot; Complete' : '') + '</p>' +
      '</div>';

    var sectionSanskrit = section.passages.some(function (p) { return !!p.sanskrit; });
    var sectionTranslit = section.passages.some(function (p) { return !!p.transliteration; });
    var prefs = [];
    if (text.hasSanskrit || sectionSanskrit) prefs.push({ id: 'sanskrit', label: 'Sanskrit' });
    if (text.hasTranslit || sectionTranslit) prefs.push({ id: 'translit', label: 'Transliteration' });
    if (text.altLabel || text.secondTranslator) prefs.push({ id: 'alt', label: text.altLabel || 'Second translation' });
    var tools = '';
    if (prefs.length) {
      tools += '<div class="prefs" role="group" aria-label="Reading options"><span class="prefs-label">Show</span>';
      prefs.forEach(function (p) {
        tools += '<button class="pref-btn" data-action="toggle-pref" data-pref="' + p.id + '" aria-pressed="' + (marks.prefs[p.id] ? 'true' : 'false') + '">' + esc(p.label) + '</button>';
      });
      tools += '</div>';
    }
    var currentFont = FONTS.some(function (f) { return f.id === marks.prefs.font; }) ? marks.prefs.font : FONTS[0].id;
    var textSize = currentTextSize();
    var sizeIdx = TEXT_SIZES.indexOf(textSize);
    tools += '<div class="reading-controls">' +
      '<label class="font-field"><span class="prefs-label">Font</span>' +
      '<select id="fontSelect" aria-label="Reading font">' +
      FONTS.map(function (f) {
        return '<option value="' + attr(f.id) + '"' + (f.id === currentFont ? ' selected' : '') + '>' + esc(f.label) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="size-field" role="group" aria-label="Text size">' +
      '<button type="button" class="size-btn" data-action="text-smaller" aria-label="Smaller text" title="Smaller text"' + (sizeIdx <= 0 ? ' disabled' : '') + '>A&minus;</button>' +
      '<span class="size-value" id="textSizeValue" aria-live="polite">' + textSize + '%</span>' +
      '<button type="button" class="size-btn" data-action="text-larger" aria-label="Larger text" title="Larger text"' + (sizeIdx >= TEXT_SIZES.length - 1 ? ' disabled' : '') + '>A+</button>' +
      '</div></div>';
    if (offlineSupported()) {
      if (bundleRel) {
        tools += '<div class="offline-ctl">' +
          '<button type="button" class="offline-btn' + (bundleSaved ? ' is-on' : '') + '" data-action="toggle-bundle-offline" data-text="' + attr(text.id) + '" aria-pressed="' + (bundleSaved ? 'true' : 'false') + '"' +
          ' aria-label="' + (bundleSaved ? 'Downloaded. Remove the offline download of this text.' : 'Download this text for offline reading.') + '"' +
          ' title="' + (bundleSaved ? 'Remove the offline download of this text' : 'Download this text to read without a connection') + '">' +
          (bundleSaved ? '&#10003; Downloaded' : 'Download offline') + '</button>' +
          '<span class="offline-msg" role="status" aria-live="polite"></span></div>';
      } else if (currentRel) {
        tools += '<div class="offline-ctl">' +
          '<button type="button" class="offline-btn' + (currentSaved ? ' is-on' : '') + '" data-action="toggle-offline" data-text="' + attr(text.id) + '" data-section="' + attr(section.id) + '" aria-pressed="' + (currentSaved ? 'true' : 'false') + '"' +
          ' aria-label="' + (currentSaved ? 'Saved offline. Remove the offline copy of this section.' : 'Save this section for offline reading.') + '"' +
          ' title="' + (currentSaved ? 'Remove the offline copy of this section' : 'Save this section to read without a connection') + '">' +
          (currentSaved ? '&#10003; Saved offline' : 'Save offline') + '</button>' +
          '<span class="offline-msg" role="status" aria-live="polite"></span></div>';
      } else {
        tools += '<div class="offline-ctl"><span class="offline-chip" title="This text is part of the offline library.">&#10003; Available offline</span></div>';
      }
    }
    if (tools) html += '<div class="section-tools">' + tools + '</div>';

    html += '<div class="passages">';
    section.passages.forEach(function (p) { html += passageHTML(text, section, p); });
    html += '</div>';

    html += '<nav class="section-nav" aria-label="Sections">';
    if (si > 0) {
      html += '<a class="sec-link prev" href="' + linkRead(text.id, text.sections[si - 1].id) + '"><small>&larr; Previous</small><strong>' + esc(text.sections[si - 1].title) + '</strong></a>';
    }
    if (si < text.sections.length - 1) {
      html += '<a class="sec-link next" href="' + linkRead(text.id, text.sections[si + 1].id) + '"><small>Next &rarr;</small><strong>' + esc(text.sections[si + 1].title) + '</strong></a>';
    }
    html += '</nav>';
    if (text.description || text.license || text.source) {
      var aboutMeta = [];
      if (text.translator) aboutMeta.push('Translation: ' + esc(text.translator));
      if (text.license) aboutMeta.push(esc(text.license));
      if (text.source) aboutMeta.push('Source: ' + (text.sourceUrl
        ? '<a href="' + attr(text.sourceUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(text.source) + '</a>'
        : esc(text.source)));
      html += '<footer class="text-about">' +
        (text.description ? '<p class="text-about-desc">' + esc(text.description) + '</p>' : '') +
        (aboutMeta.length ? '<p class="text-about-meta">' + aboutMeta.join(' &middot; ') + '</p>' : '') +
        '</footer>';
    }
    html += '</div></div>';
    html += '<div class="select-bar" id="selectBar" role="region" aria-label="Selected passages" hidden></div>';

    view.innerHTML = html;
    document.title = (section.title === text.title ? text.title : section.title + ' · ' + text.title) + ' — Shruti';
    var sideEl = document.getElementById('sidebar');
    var curLink = view.querySelector('.section-list a.current');
    if (sideEl && curLink) {
      var sideRect = sideEl.getBoundingClientRect();
      var curRect = curLink.getBoundingClientRect();
      var linkOffset = curRect.top - sideRect.top + sideEl.scrollTop;
      sideEl.scrollTop = Math.max(0, linkOffset - Math.round(sideEl.clientHeight / 3));
    }
    updateSelectBar();

    var compInput = view.querySelector('.composer-input');
    if (compInput) {
      compInput.focus();
      try { compInput.setSelectionRange(compInput.value.length, compInput.value.length); } catch (e) { /* noop */ }
    }

    if (route.at) {
      var target = view.querySelector('article.passage[data-passage="' + selEsc(route.at) + '"]');
      if (target) {
        requestAnimationFrame(function () {
          target.scrollIntoView({ block: 'center' });
          target.classList.add('flash');
          setTimeout(function () { target.classList.remove('flash'); }, 1900);
        });
      }
    } else if (!keepScroll) {
      window.scrollTo(0, 0);
    }
  }

  function refreshPassage(key) {
    var info = passageIndex.get(key);
    if (!info) return;
    var text = getText(info.textId);
    var section = text && text.sections[info.sectionIndex];
    var p = section && section.passages.find(function (x) { return x.id === info.passageId && x.kind !== 'heading'; });
    var art = view.querySelector('article.passage[data-key="' + selEsc(key) + '"]');
    if (!p || !art) return;
    var textEl = art.querySelector('.passage-text');
    if (textEl) textEl.innerHTML = highlightHTML(p.text, marks.highlights[key]);
    var swatches = art.querySelectorAll('[data-action="mark-passage"]');
    Array.prototype.forEach.call(swatches, function (b) {
      b.classList.toggle('is-on', hasFullRange(key, p.text.length, b.dataset.color));
    });
  }

  function refreshNotesFor(key) {
    var art = view.querySelector('article.passage[data-key="' + selEsc(key) + '"]');
    if (!art) return;
    var box = art.querySelector('.passage-notes');
    if (box) box.innerHTML = notesInnerHTML(key);
  }

  /* ---------- marks mutations ---------- */

  function addHighlight(key, start, end, color) {
    var info = passageIndex.get(key);
    if (!info || end <= start) return false;
    var next = [];
    (marks.highlights[key] || []).forEach(function (r) {
      if (r.end <= start || r.start >= end) next.push(r);
      else {
        if (r.start < start) next.push({ start: r.start, end: start, color: r.color, text: info.text.slice(r.start, start), createdAt: r.createdAt });
        if (r.end > end) next.push({ start: end, end: r.end, color: r.color, text: info.text.slice(end, r.end), createdAt: r.createdAt });
      }
    });
    next.push({ start: start, end: end, color: color, text: info.text.slice(start, end), createdAt: Date.now() });
    next.sort(function (a, b) { return a.start - b.start; });
    marks.highlights[key] = next;
    saveMarks();
    return true;
  }

  function handleMarkPassage(key, color) {
    var info = passageIndex.get(key);
    if (!info) return;
    var len = info.text.length;
    var ranges = marks.highlights[key] || [];
    var full = ranges.find(function (r) { return r.start === 0 && r.end === len; });
    if (full && full.color === color) {
      var rest = ranges.filter(function (r) { return r !== full; });
      if (rest.length) marks.highlights[key] = rest; else delete marks.highlights[key];
      saveMarks();
    } else if (full) {
      full.color = color;
      saveMarks();
    } else {
      addHighlight(key, 0, len, color);
    }
    refreshPassage(key);
    updateHeader();
  }

  function recolorHighlight(key, start, end, color) {
    var r = (marks.highlights[key] || []).find(function (x) { return x.start === start && x.end === end; });
    if (!r) return;
    r.color = color;
    saveMarks();
    closePopover();
    refreshPassage(key);
    if (parseRoute().name === 'notes') updateNotesResults();
  }

  function removeHighlight(key, start, end) {
    var ranges = (marks.highlights[key] || []).filter(function (r) { return !(r.start === start && r.end === end); });
    if (ranges.length) marks.highlights[key] = ranges; else delete marks.highlights[key];
    saveMarks();
    closePopover();
    refreshPassage(key);
    updateHeader();
    if (parseRoute().name === 'notes') updateNotesResults();
  }

  function openComposer(key, quote) {
    hideToolbar();
    closePopover();
    var art = view.querySelector('article.passage[data-key="' + selEsc(key) + '"]');
    if (!art) return;
    ui.composer = { key: key, quote: quote || null };
    var box = art.querySelector('.passage-composer');
    if (box) {
      box.innerHTML = composerHTML(ui.composer.quote, key);
      var input = box.querySelector('.composer-input');
      if (input) {
        input.focus();
        art.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function closeComposer() {
    ui.composer = null;
    Array.prototype.forEach.call(view.querySelectorAll('.passage-composer'), function (box) { box.innerHTML = ''; });
  }

  function saveComposer(key) {
    var art = view.querySelector('article.passage[data-key="' + selEsc(key) + '"]');
    if (!art) return;
    var input = art.querySelector('.composer-input');
    var text = input ? input.value.trim() : '';
    if (!text) { if (input) input.focus(); return; }
    var quote = ui.composer && ui.composer.key === key ? ui.composer.quote : null;
    var list = marks.notes[key] || [];
    list.push({
      id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: text,
      quote: quote || null,
      createdAt: Date.now()
    });
    marks.notes[key] = list;
    saveMarks();
    ui.composer = null;
    var box = art.querySelector('.passage-composer');
    if (box) box.innerHTML = '';
    var notesBox = art.querySelector('.passage-notes');
    if (notesBox) notesBox.innerHTML = notesInnerHTML(key);
    updateHeader();
  }

  function deleteNote(key, noteId) {
    var rest = (marks.notes[key] || []).filter(function (n) { return n.id !== noteId; });
    if (rest.length) marks.notes[key] = rest; else delete marks.notes[key];
    saveMarks();
    refreshNotesFor(key);
    updateHeader();
    if (parseRoute().name === 'notes') updateNotesResults();
  }

  /* ---------- selection toolbar ---------- */

  function closestPassage(node) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    return el && el.closest ? el.closest('article.passage') : null;
  }

  function textOffset(container, node, offset) {
    var pre = document.createRange();
    pre.selectNodeContents(container);
    pre.setEnd(node, offset);
    return pre.toString().length;
  }

  function getSelectionInfo() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    if (!String(sel).trim()) return null;
    var range = sel.getRangeAt(0);
    var startEl = closestPassage(range.startContainer);
    var endEl = closestPassage(range.endContainer);
    if (!startEl || !endEl || startEl !== endEl) return null;
    var key = startEl.dataset.key;
    var info = passageIndex.get(key);
    if (!info) return null;
    var textEl = startEl.querySelector('.passage-text');
    if (!textEl || !textEl.contains(range.startContainer) || !textEl.contains(range.endContainer)) return null;
    var start = textOffset(textEl, range.startContainer, range.startOffset);
    var end = textOffset(textEl, range.endContainer, range.endOffset);
    if (end <= start) return null;
    var plain = info.text;
    var s = start, e = end;
    while (s < e && /\s/.test(plain[s])) s++;
    while (e > s && /\s/.test(plain[e - 1])) e--;
    if (e <= s) return null;
    return { key: key, start: s, end: e, text: plain.slice(s, e), rect: range.getBoundingClientRect() };
  }

  function showToolbar(info) {
    toolbar.hidden = false;
    var html = '';
    COLORS.forEach(function (c) {
      html += '<button class="dot dot-' + c.id + '" data-sel-color="' + c.id + '" title="Highlight in ' + c.label + '" aria-label="Highlight in ' + c.label + '"></button>';
    });
    html += '<button class="sel-note" data-sel-note="1">+ Note</button>' +
      '<button class="sel-share" data-sel-share="1">Share</button>';
    toolbar.innerHTML = html;
    var w = toolbar.offsetWidth, h = toolbar.offsetHeight;
    var r = info.rect;
    var left = r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    var top = r.top - h - 10;
    if (top < 60) top = Math.min(window.innerHeight - h - 8, r.bottom + 10);
    toolbar.style.left = left + 'px';
    toolbar.style.top = top + 'px';
  }

  function updateSelectionFromDom() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideToolbar(); return; }
    var node = sel.anchorNode;
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (el && el.closest && el.closest('textarea, input')) { hideToolbar(); return; }
    var info = getSelectionInfo();
    if (info) { ui.pendingSel = info; showToolbar(info); }
    else hideToolbar();
  }

  function scheduleSelUpdate(delay) {
    clearTimeout(selTimer);
    selTimer = setTimeout(updateSelectionFromDom, delay == null ? 0 : delay);
  }

  function clearSelection() {
    try { var s = window.getSelection(); if (s) s.removeAllRanges(); } catch (e) { /* noop */ }
  }

  /* ---------- highlight popover ---------- */

  function openHighlightPopover(mark) {
    var art = mark.closest('article.passage');
    if (!art) return;
    var key = art.dataset.key;
    var start = Number(mark.dataset.start), end = Number(mark.dataset.end);
    var hl = (marks.highlights[key] || []).find(function (r) { return r.start === start && r.end === end; });
    if (!hl) return;
    hideToolbar();
    ui.popover = { key: key, start: start, end: end, text: hl.text };
    var html = '<div class="pop-title">Highlight</div><div class="pop-colors">';
    COLORS.forEach(function (c) {
      html += '<button class="dot dot-' + c.id + (c.id === hl.color ? ' is-on' : '') + '" data-action="recolor-highlight" data-color="' + c.id +
        '" title="Change to ' + c.label + '" aria-label="Change highlight to ' + c.label + '"></button>';
    });
    html += '</div><button class="pop-btn" data-action="note-from-highlight">Add note about this</button>' +
      '<button class="pop-btn danger" data-action="remove-highlight">Remove highlight</button>';
    popover.innerHTML = html;
    popover.hidden = false;
    var rect = mark.getBoundingClientRect();
    var w = popover.offsetWidth, h = popover.offsetHeight;
    var left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left));
    var top = rect.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 8);
    popover.style.left = left + 'px';
    popover.style.top = top + 'px';
  }

  /* ---------- bookmarks, selection, and sharing ---------- */

  function bookmarkButtonHTML(key) {
    var on = isBookmarked(key);
    return '<button type="button" class="action-btn bookmark-btn' + (on ? ' is-on' : '') +
      '" data-action="toggle-bookmark" data-key="' + attr(key) + '" aria-pressed="' + (on ? 'true' : 'false') +
      '" title="' + (on ? 'Remove bookmark' : 'Bookmark this passage') + '">' +
      (on ? '&#9733; Bookmarked' : '&#9734; Bookmark') + '</button>';
  }

  function selectButtonHTML(key) {
    var on = !!ui.selected[key];
    return '<button type="button" class="action-btn select-btn' + (on ? ' is-on' : '') +
      '" data-action="toggle-select-passage" data-key="' + attr(key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      (on ? 'Selected' : 'Select') + '</button>';
  }

  function setBookmark(key, on) {
    if (!passageIndex.has(key)) return;
    if (on) marks.bookmarks[key] = { createdAt: Date.now() };
    else delete marks.bookmarks[key];
    saveMarks();
    updateHeader();
  }

  function refreshBookmarkUI(key) {
    var art = view.querySelector('article.passage[data-key="' + selEsc(key) + '"]');
    if (!art) return;
    var btn = art.querySelector('[data-action="toggle-bookmark"]');
    if (!btn) return;
    var on = isBookmarked(key);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? 'Remove bookmark' : 'Bookmark this passage';
    btn.innerHTML = on ? '&#9733; Bookmarked' : '&#9734; Bookmark';
  }

  function toggleBookmark(key) {
    if (!passageIndex.has(key)) return;
    var on = !isBookmarked(key);
    setBookmark(key, on);
    refreshBookmarkUI(key);
    showToast(on ? 'Bookmark added.' : 'Bookmark removed.');
  }

  function passageLink(info) {
    return location.origin + location.pathname + linkRead(info.textId, info.sectionId, info.passageId);
  }

  function passageShareText(info, quote) {
    return (quote || info.text) + '\n\n— ' + refLabel(info) + '\n' + passageLink(info);
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  async function shareOrCopy(title, text) {
    if (navigator.share) {
      try {
        await navigator.share({ title: title, text: text });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    return (await copyText(text)) ? 'copied' : 'failed';
  }

  async function handleShare(title, text) {
    var res = await shareOrCopy(title, text);
    if (res === 'shared') showToast('Shared.');
    else if (res === 'copied') showToast('Copied to clipboard.');
    else if (res === 'failed') showToast('Could not share. Copy the text by hand.', true);
  }

  function sharePassageByKey(key) {
    var info = passageIndex.get(key);
    if (!info) return;
    handleShare(refLabel(info) + ' — Shruti', passageShareText(info));
  }

  function selectedKeys() {
    return Object.keys(ui.selected).filter(function (k) { return ui.selected[k]; });
  }

  function selectedItems() {
    var order = {};
    Array.prototype.forEach.call(view.querySelectorAll('.passages article.passage'), function (art, i) {
      order[art.dataset.key] = i;
    });
    return selectedKeys().map(function (k) { return { key: k, info: passageIndex.get(k) }; })
      .filter(function (x) { return !!x.info; })
      .sort(function (a, b) { return (order[a.key] || 0) - (order[b.key] || 0); });
  }

  function updateSelectBar() {
    var bar = document.getElementById('selectBar');
    if (!bar) return;
    var keys = selectedKeys();
    if (!keys.length) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML = '<span class="select-count">' + keys.length + ' selected</span>' +
      '<button type="button" class="select-action" data-action="bookmark-selected">&#9734; Bookmark</button>' +
      '<button type="button" class="select-action" data-action="share-selected">Share</button>' +
      '<button type="button" class="select-action ghost" data-action="clear-selected">Clear</button>';
  }

  function syncSelectionUI() {
    Array.prototype.forEach.call(view.querySelectorAll('.passages article.passage'), function (art) {
      var on = !!ui.selected[art.dataset.key];
      art.classList.toggle('is-selected', on);
      var btn = art.querySelector('[data-action="toggle-select-passage"]');
      if (btn) {
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.innerHTML = on ? 'Selected' : 'Select';
      }
    });
    updateSelectBar();
  }

  function toggleSelectPassage(key) {
    if (!passageIndex.has(key)) return;
    if (ui.selected[key]) delete ui.selected[key]; else ui.selected[key] = true;
    syncSelectionUI();
  }

  function clearPassageSelection() {
    ui.selected = {};
    syncSelectionUI();
  }

  function bookmarkSelected() {
    var items = selectedItems();
    if (!items.length) return;
    var added = 0;
    items.forEach(function (it) {
      if (!isBookmarked(it.key)) {
        marks.bookmarks[it.key] = { createdAt: Date.now() };
        added++;
        refreshBookmarkUI(it.key);
      }
    });
    if (added) {
      saveMarks();
      updateHeader();
      showToast(added + (added === 1 ? ' bookmark added.' : ' bookmarks added.'));
    } else {
      showToast('Those passages are already bookmarked.');
    }
  }

  function shareSelected() {
    var items = selectedItems();
    if (!items.length) return;
    var first = items[0].info;
    var heading = first.textTitle + (first.sectionTitle && first.sectionTitle !== first.textTitle ? ' · ' + first.sectionTitle : '');
    var lines = [heading, ''];
    items.forEach(function (it) {
      var info = it.info;
      var ref = info.label ? ((info.kind === 'verse' ? 'Verse ' : 'Passage ') + info.label) : '';
      if (ref) lines.push(ref);
      lines.push(info.text, '');
    });
    lines.push(passageLink(first));
    handleShare(heading + ' — Shruti', lines.join('\n').replace(/\n+$/, ''));
  }

  /* ---------- notes view ---------- */

  function refLabel(info) {
    var out = info.textTitle;
    if (info.sectionTitle && info.sectionTitle !== info.textTitle) out += ' · ' + info.sectionTitle;
    if (info.label) out += ' · ' + (info.kind === 'verse' ? 'Verse ' : 'Passage ') + info.label;
    return out;
  }

  function buildEntries() {
    var f = ui.notesFilter;
    var needle = f.q.trim().toLowerCase();
    var out = [];
    var k, i, info;
    if (f.kind !== 'notes') {
      for (k in marks.highlights) {
        if (!Object.prototype.hasOwnProperty.call(marks.highlights, k)) continue;
        info = passageIndex.get(k);
        if (!info) continue;
        var list = marks.highlights[k];
        for (i = 0; i < list.length; i++) {
          var h = list[i];
          out.push({
            type: 'highlight', key: k, info: info, text: h.text, color: h.color,
            start: h.start, end: h.end, createdAt: h.createdAt || 0
          });
        }
      }
    }
    if (f.kind !== 'highlights') {
      for (k in marks.notes) {
        if (!Object.prototype.hasOwnProperty.call(marks.notes, k)) continue;
        info = passageIndex.get(k);
        if (!info) continue;
        var nlist = marks.notes[k];
        for (i = 0; i < nlist.length; i++) {
          var n = nlist[i];
          out.push({
            type: 'note', key: k, info: info, text: n.text, quote: n.quote || '',
            id: n.id, createdAt: n.createdAt || 0
          });
        }
      }
    }
    out = out.filter(function (e) {
      if (f.textId && e.info.textId !== f.textId) return false;
      if (e.type === 'highlight' && f.kind !== 'notes' && f.color !== 'all' && e.color !== f.color) return false;
      if (needle) {
        var hay = [e.text, e.quote || '', e.info.text, refLabel(e.info)].join(' ').toLowerCase();
        if (hay.indexOf(needle) === -1) return false;
      }
      return true;
    });
    out.sort(function (a, b) { return b.createdAt - a.createdAt; });
    return out;
  }

  function entryHTML(e) {
    var info = e.info;
    if (e.type === 'highlight') {
      return '<article class="entry">' +
        '<div class="entry-top"><span class="entry-badge"><span class="dot dot-' + esc(e.color) + '"></span>Highlight</span><time>' + esc(fmtDate(e.createdAt)) + '</time></div>' +
        '<p class="entry-quote-wrap"><span class="entry-quote hl-' + esc(e.color) + '">' + esc(e.text) + '</span></p>' +
        '<div class="entry-foot"><button class="linkbtn" data-action="notes-open" data-key="' + attr(e.key) + '">' + esc(refLabel(info)) + '</button>' +
        '<button class="rm-btn" data-action="delete-highlight" data-key="' + attr(e.key) + '" data-start="' + e.start + '" data-end="' + e.end + '">Remove</button></div></article>';
    }
    return '<article class="entry">' +
      '<div class="entry-top"><span class="entry-badge">Note</span><time>' + esc(fmtDate(e.createdAt)) + '</time></div>' +
      (e.quote ? '<blockquote class="note-quote">&ldquo;' + esc(e.quote) + '&rdquo;</blockquote>' : '') +
      '<p class="entry-note">' + esc(e.text).replace(/\n/g, '<br>') + '</p>' +
      '<div class="entry-foot"><button class="linkbtn" data-action="notes-open" data-key="' + attr(e.key) + '">' + esc(refLabel(info)) + '</button>' +
      '<button class="rm-btn" data-action="delete-note" data-key="' + attr(e.key) + '" data-note="' + attr(e.id) + '">Remove</button></div></article>';
  }

  function emptyNotesHTML() {
    var f = ui.notesFilter;
    var filtered = f.q.trim() || f.textId || f.kind !== 'all' || f.color !== 'all';
    if (filtered) {
      return '<div class="empty"><p class="empty-title">Nothing matches those filters</p><p>Try a different word, or widen the filters above.</p></div>';
    }
    return '<div class="empty"><p class="empty-title">No notes or highlights yet</p>' +
      '<p>Open a passage, select text to highlight it, or press &ldquo;+ Note&rdquo; under any verse. Everything you save shows up here.</p>' +
      '<a class="btn btn-primary" href="#/">Go to the library</a></div>';
  }

  function updateNotesResults() {
    var entriesEl = document.getElementById('entries');
    if (!entriesEl) return;
    var entries = buildEntries();
    var countEl = document.getElementById('resultsCount');
    if (countEl) {
      countEl.textContent = entries.length
        ? entries.length + (entries.length === 1 ? ' entry' : ' entries') + ' shown'
        : '';
    }
    entriesEl.innerHTML = entries.length ? entries.map(entryHTML).join('') : emptyNotesHTML();
  }

  function bookmarkEmptyHTML() {
    var f = ui.bookmarkFilter;
    var filtered = f.q.trim() || f.textId;
    if (filtered) {
      return '<div class="empty"><p class="empty-title">Nothing matches those filters</p><p>Try a different word, or widen the filter above.</p></div>';
    }
    return '<div class="empty"><p class="empty-title">No bookmarks yet</p>' +
      '<p>Open a passage and click &ldquo;&#9734; Bookmark&rdquo;. You can also select verses or passages and bookmark them together.</p>' +
      '<a class="btn btn-primary" href="#/">Go to the library</a></div>';
  }

  function buildBookmarkEntries() {
    var f = ui.bookmarkFilter;
    var needle = f.q.trim().toLowerCase();
    var out = [];
    for (var k in marks.bookmarks) {
      if (!Object.prototype.hasOwnProperty.call(marks.bookmarks, k)) continue;
      var info = passageIndex.get(k);
      if (!info) continue;
      if (f.textId && info.textId !== f.textId) continue;
      if (needle) {
        var hay = [info.text, refLabel(info), info.textTitle].join(' ').toLowerCase();
        if (hay.indexOf(needle) === -1) continue;
      }
      out.push({ key: k, info: info, createdAt: (marks.bookmarks[k] && marks.bookmarks[k].createdAt) || 0 });
    }
    out.sort(function (a, b) { return b.createdAt - a.createdAt; });
    return out;
  }

  function bookmarkEntryHTML(e) {
    var info = e.info;
    return '<article class="entry bookmark-entry">' +
      '<div class="entry-top"><span class="entry-badge">&#9733; Bookmark</span><time>' + esc(fmtDate(e.createdAt)) + '</time></div>' +
      '<p class="entry-note">' + esc(info.text) + '</p>' +
      '<div class="entry-foot"><button class="linkbtn" data-action="notes-open" data-key="' + attr(e.key) + '">' + esc(refLabel(info)) + '</button>' +
      '<span class="entry-actions"><button class="rm-btn" data-action="share-bookmark" data-key="' + attr(e.key) + '">Share</button>' +
      '<button class="rm-btn" data-action="delete-bookmark" data-key="' + attr(e.key) + '">Remove</button></span></div></article>';
  }

  function updateBookmarksResults() {
    var entriesEl = document.getElementById('bookmarkEntries');
    if (!entriesEl) return;
    var entries = buildBookmarkEntries();
    var countEl = document.getElementById('bookmarkResultsCount');
    if (countEl) {
      countEl.textContent = entries.length
        ? entries.length + (entries.length === 1 ? ' bookmark' : ' bookmarks') + ' shown'
        : '';
    }
    entriesEl.innerHTML = entries.length ? entries.map(bookmarkEntryHTML).join('') : bookmarkEmptyHTML();
  }

  async function renderBookmarks(route, seq) {
    ui.bookmarkFilter = { q: '', textId: '' };
    var html = '<section class="notes-view bookmarks-view">' +
      '<header class="notes-head"><h1>Your bookmarks</h1>' +
      '<p class="notes-sub">Verses and passages you saved for later. Open one to read it in context, or share it.</p></header>' +
      backupBarHTML() +
      '<div class="notes-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="bookmarkSearch" placeholder="Search bookmarks&hellip;" value="" aria-label="Search bookmarks" autocomplete="off"></div>' +
      '<div class="filter-row"><label class="field"><span>Scripture</span><select id="filterBookmarkText">' +
      '<option value="">All scriptures</option>' +
      texts.map(function (t) { return '<option value="' + attr(t.id) + '">' + esc(t.title) + '</option>'; }).join('') +
      '</select></label></div></div>' +
      '<div class="results-head"><span id="bookmarkResultsCount"></span></div>' +
      '<div class="entries" id="bookmarkEntries"></div></section>';
    view.innerHTML = html;
    document.title = 'Bookmarks — Shruti';
    window.scrollTo(0, 0);
    updateBookmarksResults();
    await ensureMarkedSections();
    if (seq !== renderSeq) return;
    updateBookmarksResults();
  }

  async function renderNotes(route, seq) {
    ui.notesFilter = {
      q: '',
      textId: route.textId && textById[route.textId] ? route.textId : '',
      kind: 'all',
      color: 'all'
    };
    var f = ui.notesFilter;
    var html = '<section class="notes-view">' +
      '<header class="notes-head"><h1>Your study notebook</h1>' +
      '<p class="notes-sub">Every highlight and note you make is listed here. Search the words you wrote or marked, and filter by scripture or color.</p></header>' +
      backupBarHTML() +
      '<div class="notes-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg></span>' +
      '<input type="search" id="noteSearch" placeholder="Search notes, highlights, and verses&hellip;" value="" aria-label="Search notes and highlights" autocomplete="off"></div>' +
      '<div class="filter-row">' +
      '<label class="field"><span>Scripture</span><select id="filterText"><option value="">All scriptures</option>' +
      texts.map(function (t) {
        return '<option value="' + attr(t.id) + '"' + (t.id === f.textId ? ' selected' : '') + '>' + esc(t.title) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="field"><span>Show</span><select id="filterKind">' +
      '<option value="all">Notes &amp; highlights</option><option value="notes">Notes only</option><option value="highlights">Highlights only</option>' +
      '</select></label></div>' +
      '<div class="color-filter" id="colorFilter"><span class="cf-label">Highlight color</span>' +
      '<button class="chip" data-action="filter-color" data-color="all" aria-pressed="true">All colors</button>' +
      COLORS.map(function (c) {
        return '<button class="chip" data-action="filter-color" data-color="' + c.id + '" aria-pressed="false"><span class="dot dot-' + c.id + '"></span>' + c.label + '</button>';
      }).join('') + '</div></div>' +
      '<div class="results-head"><span id="resultsCount"></span></div>' +
      '<div class="entries" id="entries"></div></section>';
    view.innerHTML = html;
    document.title = 'Notes — Shruti';
    window.scrollTo(0, 0);
    updateNotesResults();
    var missing = 0, mk;
    for (mk in marks.highlights) if (!passageIndex.has(mk)) missing++;
    for (mk in marks.notes) if (!passageIndex.has(mk)) missing++;
    if (missing) {
      var loadingBox = document.getElementById('entries');
      if (loadingBox) loadingBox.innerHTML = '<p class="loading">Loading your notes and highlights&hellip;</p>';
    }
    await ensureMarkedSections();
    if (seq !== renderSeq) return;
    updateNotesResults();
  }

  function openFromNotes(key) {
    var info = passageIndex.get(key);
    if (!info) return;
    ui.composer = null;
    navigate(linkRead(info.textId, info.sectionId, info.passageId));
  }

  /* ---------- reference: encyclopedia & lexicon ---------- */

  // Sort hits: exact name, name prefix, name contains, gloss contains, body only.
  function rankMatch(name, gloss, q) {
    if (name === q) return 0;
    if (name.indexOf(q) === 0) return 1;
    if (name.indexOf(q) !== -1) return 2;
    if (gloss && gloss.indexOf(q) !== -1) return 3;
    return 4;
  }

  function notFoundHTML(kind, backHash, backLabel) {
    return '<div class="error-panel"><h1>' + kind + ' not found</h1>' +
      '<p>This entry is not in the reference. <a href="' + backHash + '">Go back to the ' + backLabel + '</a>.</p></div>';
  }

  function chipsHTML(kind, allLabel, active) {
    var cats = kind === 'enc' ? encCats : lexCats;
    var action = kind === 'enc' ? 'enc-cat' : 'lex-cat';
    var html = '<button class="chip" data-action="' + action + '" data-cat="all" aria-pressed="' + (active === 'all' ? 'true' : 'false') + '">' + esc(allLabel) + '</button>';
    cats.forEach(function (c) {
      html += '<button class="chip" data-action="' + action + '" data-cat="' + attr(c) + '" aria-pressed="' + (active === c ? 'true' : 'false') + '">' + esc(c) + '</button>';
    });
    return html;
  }

  function encCardHTML(a) {
    var n = (lexByEnc[a.id] || []).length;
    return '<a class="enc-card" href="#/encyclopedia/' + encodeURIComponent(a.id) + '">' +
      '<span class="card-cat">' + esc(a.category) + '</span>' +
      '<h2>' + esc(a.title) + '</h2>' +
      '<p class="enc-teaser">' + esc(teaser(a.text, 170)) + '</p>' +
      '<span class="card-foot"><span class="card-count">' + (n ? n + (n === 1 ? ' lexicon term' : ' lexicon terms') : 'Encyclopedia') + '</span>' +
      '<span class="card-open">Read &rarr;</span></span></a>';
  }

  function updateEncResults() {
    var box = document.getElementById('encResults');
    if (!box) return;
    var f = ui.encFilter;
    var q = fold(f.q.trim());
    var list = ((encyclopedia && encyclopedia.articles) || []).filter(function (a) {
      if (f.cat !== 'all' && a.category !== f.cat) return false;
      if (q && a._hay.indexOf(q) === -1) return false;
      return true;
    });
    if (q) list = list.slice().sort(function (a, b) { return rankMatch(fold(a.title), null, q) - rankMatch(fold(b.title), null, q); });
    var countEl = document.getElementById('encCount');
    if (countEl) countEl.textContent = list.length ? list.length + (list.length === 1 ? ' article' : ' articles') + ' shown' : '';
    box.innerHTML = list.length ? list.map(encCardHTML).join('') :
      '<div class="empty ref-empty"><p class="empty-title">No articles match</p><p>Try a different word, or choose another category above.</p></div>';
  }

  function renderEncyclopediaList() {
    ui.encFilter = { q: '', cat: 'all' };
    var html = '<section class="ref-view">' + srcTabsHTML('wiki') +
      '<header class="ref-head"><p class="hero-kicker">Encyclopedia</p>' +
      '<h1 class="ref-title">Scriptures, concepts, and people explained</h1>' +
      '<p class="ref-sub">Short introductions from Wikipedia to the texts you read, the ideas they teach, and the figures and deities in them.</p></header>' +
      '<div class="ref-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="encSearch" class="ref-search" placeholder="Search articles&hellip;" aria-label="Search encyclopedia articles" autocomplete="off"></div>' +
      '<div class="cat-row" id="encCats" role="group" aria-label="Filter articles by category">' + chipsHTML('enc', 'All articles', 'all') + '</div></div>' +
      '<div class="results-head"><span id="encCount"></span></div>' +
      '<div class="enc-grid" id="encResults"></div></section>';
    view.innerHTML = html;
    document.title = 'Encyclopedia — Shruti';
    updateEncResults();
    window.scrollTo(0, 0);
  }

  function renderEncyclopediaArticle(route) {
    var a = encById[route.id];
    if (!a) {
      view.innerHTML = notFoundHTML('Article', '#/encyclopedia', 'encyclopedia');
      document.title = 'Article not found — Shruti';
      return;
    }
    var paras = String(a.text || '').split(/\n{2,}/).map(function (p) {
      return '<p>' + esc(p) + '</p>';
    }).join('');
    var terms = lexByEnc[a.id] || [];
    var related = ((encyclopedia && encyclopedia.articles) || []).filter(function (x) {
      return x.id !== a.id && x.category === a.category;
    }).slice(0, 4);
    var html = '<article class="ref-article">' +
      '<a class="side-back" href="#/encyclopedia">&larr; Encyclopedia</a>' +
      '<header class="ref-head"><p class="crumb">' + esc(a.category) + '</p>' +
      '<h1 class="ref-title">' + esc(a.title) + '</h1></header>' +
      '<div class="enc-body">' + paras + '</div>' +
      '<p class="src-note">From <a href="' + attr(a.url) + '" target="_blank" rel="noopener noreferrer">Wikipedia</a>, the free encyclopedia. Text available under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>, trimmed for this app.</p>' +
      (terms.length ? '<section class="rel-block"><h2 class="rel-title">In the lexicon</h2><div class="rel-chips">' +
        terms.map(function (t) {
          return '<a class="term-chip" href="#/lexicon/' + encodeURIComponent(t.id) + '"><span lang="sa">' + esc(t.deva) + '</span> ' + esc(t.term) + '</a>';
        }).join('') + '</div></section>' : '') +
      (related.length ? '<section class="rel-block"><h2 class="rel-title">Related articles</h2><div class="rel-grid">' +
        related.map(encCardHTML).join('') + '</div></section>' : '') +
      '</article>';
    view.innerHTML = html;
    document.title = a.title + ' — Encyclopedia — Shruti';
    window.scrollTo(0, 0);
  }

  /* ---------- Encyclopedia of Hinduism (eoh-mvc data) ---------- */

  function srcTabsHTML(active) {
    var n = eoh ? eoh.entries.length : 0;
    return '<nav class="src-tabs" aria-label="Encyclopedia source">' +
      '<a class="src-tab' + (active === 'wiki' ? ' active' : '') + '" href="#/encyclopedia"' + (active === 'wiki' ? ' aria-current="page"' : '') + '>Wikipedia topics</a>' +
      '<a class="src-tab' + (active === 'eoh' ? ' active' : '') + '" href="#/encyclopedia?source=eoh"' + (active === 'eoh' ? ' aria-current="page"' : '') + '>Encyclopedia of Hinduism' +
      (n ? ' <span class="src-count">' + n.toLocaleString() + '</span>' : '') + '</a></nav>';
  }

  function eohLetter(w) {
    var s = fold(w || '').replace(/^[^a-z]+/, '');
    return s ? s.charAt(0).toUpperCase() : '#';
  }

  function loadEoh() {
    if (eoh) return Promise.resolve(eoh);
    if (eohPromise) return eohPromise;
    eohPromise = fetch('data/eoh.json').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      var entries = data.entries || [];
      entries.forEach(function (e, i) {
        e._i = i;
        e._l = eohLetter(e.w);
        e._hay = fold(e.w + ' ' + (e.n || '') + ' ' + (e.t || ''));
      });
      eoh = { source: data.source || '', entries: entries };
      return eoh;
    }).catch(function () { eohPromise = null; return null; });
    return eohPromise;
  }

  function eohDefaultLetter() {
    if (!eoh) return 'A';
    if (eoh.entries.some(function (e) { return e._l === 'A'; })) return 'A';
    return eoh.entries[0] ? eoh.entries[0]._l : 'A';
  }

  function eohCardHTML(e) {
    var term = lexByFold[fold(e.w)];
    return '<a class="eoh-card" href="#/encyclopedia/eoh/' + e._i + '">' +
      '<span class="eoh-word">' + esc(e.w) + '</span>' +
      (e.n ? '<span class="eoh-note">' + esc(e.n) + '</span>' : '') +
      '<p class="enc-teaser">' + esc(teaser(e.t || e.n, 170)) + '</p>' +
      '<span class="card-foot"><span class="card-count">' + (term ? 'Lexicon &middot; ' + esc(term.term) : 'Encyclopedia of Hinduism') + '</span>' +
      '<span class="card-open">Read &rarr;</span></span></a>';
  }

  function fillEohLetters() {
    var row = document.getElementById('eohLetters');
    if (!row || !eoh) return;
    var present = {};
    eoh.entries.forEach(function (e) { present[e._l] = true; });
    var html = '';
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').forEach(function (ch) {
      if (!present[ch]) return;
      html += '<button class="alpha-btn" data-action="eoh-letter" data-letter="' + ch + '" aria-pressed="' +
        (ui.eohFilter.letter === ch ? 'true' : 'false') + '">' + ch + '</button>';
    });
    row.innerHTML = html;
  }

  function updateEohResults() {
    var box = document.getElementById('eohResults');
    if (!box || !eoh) return;
    var f = ui.eohFilter;
    var q = fold(f.q.trim());
    var list;
    if (q) {
      list = eoh.entries.filter(function (e) { return e._hay.indexOf(q) !== -1; });
      list.sort(function (a, b) { return rankMatch(fold(a.w), null, q) - rankMatch(fold(b.w), null, q); });
    } else {
      list = eoh.entries.filter(function (e) { return e._l === f.letter; });
    }
    var cap = 120;
    var total = list.length;
    var shown = list.slice(0, cap);
    var countEl = document.getElementById('eohCount');
    if (countEl) {
      if (!total) countEl.textContent = '';
      else if (total > shown.length) countEl.textContent = total.toLocaleString() + ' entries found · showing the first ' + shown.length + ' — type more to narrow the list';
      else countEl.textContent = total.toLocaleString() + (total === 1 ? ' entry' : ' entries') + (q ? ' found' : ' under ' + f.letter);
    }
    box.innerHTML = shown.length ? shown.map(eohCardHTML).join('') :
      '<div class="empty ref-empty"><p class="empty-title">No entries match</p><p>Try a different spelling, or choose another letter above.</p></div>';
  }

  function renderEohList(seq) {
    var html = '<section class="ref-view">' + srcTabsHTML('eoh') +
      '<header class="ref-head"><p class="hero-kicker">Encyclopedia of Hinduism</p>' +
      '<h1 class="ref-title">A&ndash;Z of Hindu thought and tradition</h1>' +
      '<p class="ref-sub">Entries on deities, scriptures, schools, rituals and Sanskrit terms, from the Encyclopedia of Hinduism (University of Mysore). Choose a letter or search all entries.</p></header>' +
      '<div class="ref-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="eohSearch" class="ref-search" placeholder="Search all entries&hellip;" aria-label="Search the Encyclopedia of Hinduism" autocomplete="off"></div>' +
      '<div class="alpha-row" id="eohLetters" role="group" aria-label="Choose a letter"></div></div>' +
      '<div class="results-head"><span id="eohCount"></span></div>' +
      '<div class="eoh-list" id="eohResults"></div></section>';
    view.innerHTML = html;
    document.title = 'Encyclopedia of Hinduism — Shruti';
    window.scrollTo(0, 0);
    if (eoh) {
      ui.eohFilter = { q: '', letter: eohDefaultLetter() };
      fillEohLetters();
      updateEohResults();
      return;
    }
    var box = document.getElementById('eohResults');
    if (box) box.innerHTML = '<p class="loading">Loading the Encyclopedia of Hinduism&hellip;</p>';
    loadEoh().then(function (data) {
      if (seq !== renderSeq) return;
      if (!data) {
        if (box) box.innerHTML = '<div class="empty ref-empty"><p class="empty-title">The encyclopedia could not load</p><p>Check your connection and reload the page.</p></div>';
        return;
      }
      ui.eohFilter = { q: '', letter: eohDefaultLetter() };
      fillEohLetters();
      updateEohResults();
    });
  }

  function eohBodyHTML(text) {
    return String(text || '').split(/\n{2,}/).map(function (b) {
      b = b.trim();
      if (!b) return '';
      if (b.indexOf('## ') === 0) return '<h2 class="eoh-h">' + esc(b.slice(3)) + '</h2>';
      if (b.indexOf('• ') === 0) return '<p class="eoh-li">' + esc(b.slice(2)) + '</p>';
      return '<p>' + esc(b) + '</p>';
    }).join('');
  }

  function renderEohEntry(id, seq) {
    var idx = Number(id);
    function draw() {
      var e = eoh.entries[idx];
      if (!e) {
        view.innerHTML = notFoundHTML('Entry', '#/encyclopedia?source=eoh', 'Encyclopedia of Hinduism');
        document.title = 'Entry not found — Shruti';
        return;
      }
      var term = lexByFold[fold(e.w)];
      var art = encByFold[fold(e.w)];
      var html = '<article class="ref-article">' +
        '<a class="side-back" href="#/encyclopedia?source=eoh">&larr; Encyclopedia of Hinduism</a>' +
        '<header class="ref-head"><p class="crumb">Encyclopedia of Hinduism</p>' +
        '<h1 class="ref-title">' + esc(e.w) + '</h1>' +
        (e.n ? '<p class="eoh-note-lg">' + esc(e.n) + '</p>' : '') + '</header>' +
        '<div class="enc-body eoh-body">' + (e.t ? eohBodyHTML(e.t) : '<p class="eoh-empty">The source gives only a heading for this entry.</p>') + '</div>' +
        '<p class="src-note">From the <em>Encyclopedia of Hinduism</em> (eoh-mvc repository, University of Mysore). Images are not included.</p>' +
        (term ? '<section class="rel-block"><h2 class="rel-title">In the lexicon</h2><div class="rel-chips">' +
          '<a class="term-chip" href="#/lexicon/' + encodeURIComponent(term.id) + '"><span lang="sa">' + esc(term.deva) + '</span> ' + esc(term.term) + '</a></div></section>' : '') +
        (art ? '<section class="rel-block"><h2 class="rel-title">Related article</h2>' + encCardHTML(art) + '</section>' : '') +
        '</article>';
      view.innerHTML = html;
      document.title = e.w + ' — Encyclopedia of Hinduism — Shruti';
      window.scrollTo(0, 0);
    }
    if (eoh) { draw(); return; }
    view.innerHTML = '<p class="loading">Loading the Encyclopedia of Hinduism&hellip;</p>';
    loadEoh().then(function (data) {
      if (seq !== renderSeq) return;
      if (!data) {
        view.innerHTML = '<div class="error-panel"><h1>The encyclopedia could not load</h1><p>Check your connection and reload the page.</p></div>';
        return;
      }
      draw();
    });
  }

  function lexCardHTML(t) {
    var meta = t.cat + (t.occTotal ? ' · ' + t.occTotal + (t.occTotal === 1 ? ' verse' : ' verses') + ' in the Gita' : '');
    return '<a class="lex-card" href="#/lexicon/' + encodeURIComponent(t.id) + '">' +
      '<span class="lex-top"><span class="lex-term">' + esc(t.term) + '</span><span class="lex-deva" lang="sa">' + esc(t.deva) + '</span></span>' +
      '<span class="lex-gloss">' + esc(t.gloss) + '</span>' +
      '<span class="lex-meta">' + esc(meta) + '</span></a>';
  }

  function updateLexResults() {
    var box = document.getElementById('lexResults');
    if (!box) return;
    var f = ui.lexFilter;
    var q = fold(f.q.trim());
    var list = ((lexicon && lexicon.terms) || []).filter(function (t) {
      if (f.cat !== 'all' && t.cat !== f.cat) return false;
      if (q && t._hay.indexOf(q) === -1) return false;
      return true;
    });
    if (q) list = list.slice().sort(function (a, b) { return rankMatch(fold(a.term), fold(a.gloss), q) - rankMatch(fold(b.term), fold(b.gloss), q); });
    var countEl = document.getElementById('lexCount');
    if (countEl) countEl.textContent = list.length ? list.length + (list.length === 1 ? ' term' : ' terms') + ' shown' : '';
    box.innerHTML = list.length ? list.map(lexCardHTML).join('') :
      '<div class="empty ref-empty"><p class="empty-title">No terms match</p><p>Try a different spelling, or choose another category above.</p></div>';
  }

  function renderLexiconList() {
    ui.lexFilter = { q: '', cat: 'all' };
    var html = '<section class="ref-view">' +
      '<header class="ref-head"><p class="hero-kicker">Lexicon</p>' +
      '<h1 class="ref-title">Sanskrit words of the scriptures</h1>' +
      '<p class="ref-sub">Short meanings and Monier-Williams dictionary senses for key terms, with links to the Bhagavad Gita verses where each word appears. Tap any Sanskrit word in a passage, or search the full Monier-Williams dictionary below.</p></header>' +
      '<div class="ref-controls">' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="lexSearch" class="ref-search" placeholder="Search terms or meanings&hellip;" aria-label="Search the lexicon" autocomplete="off"></div>' +
      '<div class="cat-row" id="lexCats" role="group" aria-label="Filter terms by category">' + chipsHTML('lex', 'All terms', 'all') + '</div></div>' +
      '<div class="results-head"><span id="lexCount"></span></div>' +
      '<div class="lex-grid" id="lexResults"></div>' +
      '<section class="dict-panel" aria-labelledby="dictPanelTitle">' +
      '<h2 class="rel-title" id="dictPanelTitle">Monier-Williams dictionary</h2>' +
      '<p class="ref-sub dict-sub">Tap a Sanskrit word in any passage, or type a Devanagari word here. About 251,000 headword forms from the Monier-Williams dictionary.</p>' +
      '<div class="search-wrap"><span class="search-icon" aria-hidden="true">' + SEARCH_ICON + '</span>' +
      '<input type="search" id="dictSearch" class="ref-search" placeholder="Type a Devanagari word, e.g. धर्म" aria-label="Search the Monier-Williams dictionary" autocomplete="off"></div>' +
      '<div id="dictResults" class="dict-results"></div></section></section>';
    view.innerHTML = html;
    document.title = 'Lexicon — Shruti';
    updateLexResults();
    window.scrollTo(0, 0);
  }

  function renderLexiconTerm(route) {
    var t = lexById[route.id];
    if (!t) {
      view.innerHTML = notFoundHTML('Term', '#/lexicon', 'lexicon');
      document.title = 'Term not found — Shruti';
      return;
    }
    var enc = t.enc && encById[t.enc] ? encById[t.enc] : null;
    var senses = t.senses || [];
    var occ = t.occ || [];
    var html = '<article class="ref-article term-article">' +
      '<a class="side-back" href="#/lexicon">&larr; Lexicon</a>' +
      '<header class="term-head"><p class="crumb">' + esc(t.cat) + '</p>' +
      '<div class="term-title-row"><h1 class="ref-title">' + esc(t.term) + '</h1>' +
      '<span class="term-deva" lang="sa">' + esc(t.deva) + '</span></div>' +
      '<p class="term-gloss">' + esc(t.gloss) + '</p></header>' +
      (senses.length ? '<section class="sense-block"><h2 class="rel-title">From the dictionary</h2>' +
        '<ol class="sense-list">' + senses.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
        '<p class="src-note">Monier-Williams, <em>A Sanskrit-English Dictionary</em> (1899), via Cologne Digital Sanskrit Dictionaries (CC BY-SA 4.0). Abridged.</p></section>' : '') +
      (t.occTotal ? '<section class="occ-block"><h2 class="rel-title">In the Bhagavad Gita<span class="occ-count">' + t.occTotal + (t.occTotal === 1 ? ' verse' : ' verses') + '</span></h2>' +
        '<div class="occ-list">' + occ.map(function (o) {
          return '<a class="occ-chip" href="' + linkRead('bhagavad-gita', o[0], o[1]) + '" aria-label="Open Bhagavad Gita verse ' + attr(o[2]) + '">' + esc(o[2]) + '</a>';
        }).join('') + '</div>' +
        (t.occTotal > occ.length ? '<p class="occ-note">Showing the first ' + occ.length + ' of ' + t.occTotal + ' verses.</p>' : '') +
        '</section>' : '') +
      (enc ? '<section class="rel-block"><h2 class="rel-title">Read more</h2>' + encCardHTML(enc) + '</section>' : '') +
      (eohLinks[t.id] ? '<section class="rel-block"><h2 class="rel-title">In the Encyclopedia of Hinduism</h2>' +
        '<a class="enc-card" href="#/encyclopedia/eoh/' + eohLinks[t.id].i + '">' +
        '<span class="card-cat">Encyclopedia of Hinduism</span><h2>' + esc(eohLinks[t.id].w) + '</h2>' +
        '<span class="card-foot"><span class="card-count">A&ndash;Z entry</span><span class="card-open">Read &rarr;</span></span></a></section>' : '') +
      '</article>';
    view.innerHTML = html;
    document.title = t.term + ' — Lexicon — Shruti';
    window.scrollTo(0, 0);
  }

  /* ---------- Monier-Williams dictionary ---------- */

  function loadDictManifest() {
    if (dictManifest) return Promise.resolve(dictManifest);
    if (!dictManifestPromise) {
      dictManifestPromise = fetch('data/dict/index.json').then(function (r) {
        if (!r.ok) throw new Error('dictionary unavailable');
        return r.json();
      }).then(function (m) {
        dictManifest = m;
        return m;
      }).catch(function (e) {
        dictManifestPromise = null;
        throw e;
      });
    }
    return dictManifestPromise;
  }

  function loadDictShard(ch) {
    if (dictShardCache[ch]) return Promise.resolve(dictShardCache[ch]);
    return loadDictManifest().then(function (m) {
      var file = m.files && m.files[ch];
      if (!file) return { map: {}, entries: [] };
      if (dictShardCache[ch]) return dictShardCache[ch];
      return fetch('data/dict/' + file).then(function (r) {
        if (!r.ok) throw new Error('dictionary shard unavailable');
        return r.json();
      }).then(function (j) {
        var map = {};
        (j.entries || []).forEach(function (e) {
          var head = String(e[0] || ''), body = e[1] || '';
          head.split('|').forEach(function (alt) {
            var key = normDeva(alt);
            if (!key) return;
            if (!map[key]) map[key] = [];
            map[key].push({ head: head, alt: alt, text: body });
          });
        });
        var shard = { map: map, entries: j.entries || [] };
        dictShardCache[ch] = shard;
        return shard;
      });
    });
  }

  function dictLookup(word) {
    var norm = normDeva(word);
    if (!norm) return Promise.resolve({ norm: '', exact: [], suggest: [] });
    return loadDictShard(norm.charAt(0)).then(function (shard) {
      var exact = shard.map[norm] || [];
      var suggest = [];
      if (!exact.length) {
        var seen = {};
        shard.entries.forEach(function (e) {
          var head = String(e[0] || '');
          var alts = head.split('|');
          for (var i = 0; i < alts.length; i++) {
            var n = normDeva(alts[i]);
            if (!n) continue;
            var pref = 0;
            while (pref < norm.length && pref < n.length && norm.charAt(pref) === n.charAt(pref)) pref++;
            var nearby = n.indexOf(norm) === 0 || (n.length >= 2 && norm.length >= 3 && norm.indexOf(n) === 0) ||
              (norm.length >= 4 && pref >= Math.max(3, norm.length - 2) && Math.abs(n.length - norm.length) <= 4);
            if (nearby && !seen[head]) {
              seen[head] = true;
              suggest.push({ head: head, alt: alts[i], n: n, pref: pref, diff: Math.abs(n.length - norm.length) });
              break;
            }
          }
        });
        suggest.sort(function (a, b) { return b.pref - a.pref || a.diff - b.diff || a.n.localeCompare(b.n); });
        suggest = suggest.slice(0, 12);
      }
      return { norm: norm, exact: exact, suggest: suggest };
    });
  }

  function closeDictionary() {
    var ov = document.getElementById('dictOverlay');
    if (ov) ov.hidden = true;
  }

  function renderDictResult(word, res) {
    var body = document.getElementById('dictBody');
    if (!body) return;
    var html = '';
    if (res.exact.length) {
      html += res.exact.map(function (e) {
        return '<section class="dict-entry"><div class="dict-entry-head" lang="sa">' + esc(e.head) + '</div>' +
          '<div class="dict-entry-text">' + esc(e.text) + '</div></section>';
      }).join('');
    } else if (res.suggest.length) {
      html += '<p class="dict-note">No exact entry for <span lang="sa">' + esc(word) + '</span>. Nearby headwords:</p>' +
        '<div class="dict-suggest">' + res.suggest.map(function (s) {
          return '<button type="button" class="dict-chip" data-dict="' + attr(normDeva(s.alt)) + '" lang="sa">' + esc(s.head) + '</button>';
        }).join('') + '</div>';
    } else {
      html += '<div class="dict-empty"><p>No entry found for <span lang="sa">' + esc(word) + '</span>.</p>' +
        '<p>Monier-Williams lists root forms. Try a shorter word or a related headword.</p></div>';
    }
    if (dictManifest) {
      html += '<p class="src-note">' + esc(dictManifest.source) + ' ' + esc(dictManifest.license) + '</p>';
    }
    body.innerHTML = html;
  }

  function openDictionary(word) {
    var ov = document.getElementById('dictOverlay');
    if (!ov) return;
    var norm = normDeva(word);
    if (!norm) return;
    ov.hidden = false;
    var title = document.getElementById('dictWord');
    if (title) title.textContent = norm;
    var body = document.getElementById('dictBody');
    if (body) body.innerHTML = '<p class="loading dict-loading">Looking up…</p>';
    var token = ++dictLookupSeq;
    dictLookup(norm).then(function (res) {
      if (token !== dictLookupSeq) return;
      renderDictResult(norm, res);
    }).catch(function () {
      if (token !== dictLookupSeq) return;
      var b = document.getElementById('dictBody');
      if (b) b.innerHTML = '<div class="dict-empty"><p class="empty-title">Dictionary not available</p><p>Check your connection and try again.</p></div>';
    });
  }

  function updateDictResults(q) {
    var box = document.getElementById('dictResults');
    if (!box) return;
    var norm = normDeva(q);
    if (!norm) {
      box.innerHTML = q.trim() ? '<p class="dict-hint">Type a Devanagari word.</p>' : '';
      return;
    }
    var seq = ++dictSearchSeq;
    box.innerHTML = '<p class="dict-hint">Searching…</p>';
    loadDictManifest().then(function (m) {
      if (seq !== dictSearchSeq) return;
      if (!m.files || !m.files[norm.charAt(0)]) {
        box.innerHTML = '<p class="dict-hint">No headwords start with this letter.</p>';
        return;
      }
      return loadDictShard(norm.charAt(0)).then(function (shard) {
        if (seq !== dictSearchSeq) return;
        var res = [], seen = {};
        shard.entries.forEach(function (e) {
          var head = String(e[0] || ''), alts = head.split('|'), hit = null;
          for (var i = 0; i < alts.length; i++) {
            if (normDeva(alts[i]).indexOf(norm) === 0) { hit = alts[i]; break; }
          }
          if (hit && !seen[head]) {
            seen[head] = true;
            res.push({ head: head, alt: hit, text: e[1] || '' });
          }
        });
        res.sort(function (a, b) {
          return normDeva(a.head).length - normDeva(b.head).length || normDeva(a.head).localeCompare(normDeva(b.head));
        });
        var total = res.length;
        res = res.slice(0, 30);
        if (!res.length) {
          box.innerHTML = '<p class="dict-hint">No headwords match.</p>';
          return;
        }
        box.innerHTML = '<p class="dict-count">' + total + (total === 1 ? ' headword' : ' headwords') + ' found' +
          (total > res.length ? ' · showing first ' + res.length : '') + '</p>' +
          '<div class="dict-result-list">' + res.map(function (r) {
            var firstLine = String(r.text || '').split('\n')[0];
            return '<button type="button" class="dict-result" data-dict="' + attr(normDeva(r.alt)) + '">' +
              '<span class="dict-result-head" lang="sa">' + esc(r.head) + '</span>' +
              '<span class="dict-result-line">' + esc(teaser(firstLine, 140)) + '</span></button>';
          }).join('') + '</div>';
      });
    }).catch(function () {
      if (seq === dictSearchSeq) box.innerHTML = '<p class="dict-hint">Dictionary not available.</p>';
    });
  }

  /* ---------- routing ---------- */

  function renderRoute(opts) {
    opts = opts || {};
    closePopover();
    hideToolbar();
    if (!opts.keepScroll) ui.selected = {};
    overlay.hidden = true;
    ui.sidebarOpen = false;
    var route = parseRoute();
    var seq = ++renderSeq;
    updateHeader(route);
    if (route.name === 'reader') {
      renderReader(route, !!opts.keepScroll, seq);
    } else if (route.name === 'bookmarks') {
      ui.composer = null;
      renderBookmarks(route, seq);
    } else if (route.name === 'notes') {
      ui.composer = null;
      renderNotes(route, seq);
    } else if (route.name === 'search') {
      ui.composer = null;
      renderSearchPage(route);
    } else if (route.name === 'encyclopedia') {
      ui.composer = null;
      if (route.eohId != null) renderEohEntry(route.eohId, seq);
      else if (route.id) renderEncyclopediaArticle(route);
      else if (route.source === 'eoh') renderEohList(seq);
      else renderEncyclopediaList();
    } else if (route.name === 'lexicon') {
      ui.composer = null;
      if (route.id) renderLexiconTerm(route); else renderLexiconList();
    } else {
      ui.composer = null;
      renderLibrary();
      window.scrollTo(0, 0);
    }
  }

  /* ---------- events ---------- */

  function onViewClick(e) {
    var sideA = e.target.closest ? e.target.closest('#sidebar a') : null;
    if (sideA) {
      var href = sideA.getAttribute('href');
      closeSidebar();
      if (href === location.hash) { e.preventDefault(); return; }
    }

    var dictEl = e.target.closest ? e.target.closest('[data-dict]') : null;
    if (dictEl && !(e.target.closest && e.target.closest('#dictOverlay'))) {
      var dsel = window.getSelection();
      if (dsel && !dsel.isCollapsed) return;
      e.preventDefault();
      openDictionary(dictEl.dataset.dict);
      return;
    }

    var mark = e.target.closest ? e.target.closest('mark.hl') : null;
    if (mark) {
      var s = window.getSelection();
      if (s && !s.isCollapsed) return;
      openHighlightPopover(mark);
      return;
    }

    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var action = el.dataset.action;
    var key = el.dataset.key;

    if (action === 'toggle-sidebar') {
      if (ui.sidebarOpen) closeSidebar(); else openSidebar();
    } else if (action === 'export-data') {
      exportData();
    } else if (action === 'import-data') {
      var importInput = document.getElementById('importFile');
      if (importInput) importInput.click();
    } else if (action === 'toggle-pref') {
      var pref = el.dataset.pref;
      marks.prefs[pref] = !marks.prefs[pref];
      saveMarks();
      var y = window.scrollY;
      renderRoute({ keepScroll: true });
      requestAnimationFrame(function () { window.scrollTo(0, y); });
    } else if (action === 'text-smaller') {
      adjustTextSize(-1);
    } else if (action === 'text-larger') {
      adjustTextSize(1);
    } else if (action === 'toggle-offline') {
      toggleOfflineSection(el);
    } else if (action === 'toggle-bundle-offline') {
      toggleBundleOffline(el);
    } else if (action === 'mark-passage') {
      handleMarkPassage(key, el.dataset.color);
    } else if (action === 'compose-note') {
      openComposer(key, null);
    } else if (action === 'save-note') {
      saveComposer(key);
    } else if (action === 'cancel-note') {
      closeComposer();
    } else if (action === 'delete-note') {
      deleteNote(key, el.dataset.note);
    } else if (action === 'delete-highlight') {
      removeHighlight(key, Number(el.dataset.start), Number(el.dataset.end));
    } else if (action === 'notes-open') {
      openFromNotes(key);
    } else if (action === 'toggle-bookmark') {
      toggleBookmark(key);
    } else if (action === 'share-passage') {
      sharePassageByKey(key);
    } else if (action === 'toggle-select-passage') {
      toggleSelectPassage(key);
    } else if (action === 'bookmark-selected') {
      bookmarkSelected();
    } else if (action === 'share-selected') {
      shareSelected();
    } else if (action === 'clear-selected') {
      clearPassageSelection();
    } else if (action === 'delete-bookmark') {
      if (isBookmarked(key)) {
        setBookmark(key, false);
        showToast('Bookmark removed.');
      }
      if (parseRoute().name === 'bookmarks') updateBookmarksResults();
    } else if (action === 'share-bookmark') {
      sharePassageByKey(key);
    } else if (action === 'filter-color') {
      ui.notesFilter.color = el.dataset.color;
      Array.prototype.forEach.call(view.querySelectorAll('#colorFilter .chip'), function (b) {
        b.setAttribute('aria-pressed', b.dataset.color === ui.notesFilter.color ? 'true' : 'false');
      });
      updateNotesResults();
    } else if (action === 'search-more') {
      ui.search.shown += 60;
      renderSearchResults(ui.search.seq);
      var moreBtn = view.querySelector('[data-action="search-more"]');
      if (moreBtn && moreBtn.focus) moreBtn.focus();
    } else if (action === 'enc-cat') {
      ui.encFilter.cat = el.dataset.cat;
      var catRow = document.getElementById('encCats');
      if (catRow) Array.prototype.forEach.call(catRow.querySelectorAll('.chip'), function (b) {
        b.setAttribute('aria-pressed', b.dataset.cat === ui.encFilter.cat ? 'true' : 'false');
      });
      updateEncResults();
    } else if (action === 'lex-cat') {
      ui.lexFilter.cat = el.dataset.cat;
      var catRow = document.getElementById('lexCats');
      if (catRow) Array.prototype.forEach.call(catRow.querySelectorAll('.chip'), function (b) {
        b.setAttribute('aria-pressed', b.dataset.cat === ui.lexFilter.cat ? 'true' : 'false');
      });
      updateLexResults();
    } else if (action === 'eoh-letter') {
      ui.eohFilter.letter = el.dataset.letter;
      ui.eohFilter.q = '';
      var eohSearch = document.getElementById('eohSearch');
      if (eohSearch) eohSearch.value = '';
      var row = document.getElementById('eohLetters');
      if (row) Array.prototype.forEach.call(row.querySelectorAll('.alpha-btn'), function (b) {
        b.setAttribute('aria-pressed', b.dataset.letter === ui.eohFilter.letter ? 'true' : 'false');
      });
      updateEohResults();
    }
  }

  function onToolbarClick(e) {
    var noteBtn = e.target.closest('[data-sel-note]');
    var colorBtn = e.target.closest('[data-sel-color]');
    var shareBtn = e.target.closest('[data-sel-share]');
    if (!noteBtn && !colorBtn && !shareBtn) return;
    var sel = ui.pendingSel;
    if (!sel) return;
    e.preventDefault();
    if (noteBtn) {
      hideToolbar();
      clearSelection();
      openComposer(sel.key, sel.text);
    } else if (colorBtn) {
      addHighlight(sel.key, sel.start, sel.end, colorBtn.dataset.selColor);
      hideToolbar();
      clearSelection();
      refreshPassage(sel.key);
      updateHeader();
    } else if (shareBtn) {
      hideToolbar();
      clearSelection();
      var info = passageIndex.get(sel.key);
      if (info) handleShare(refLabel(info) + ' — Shruti', sel.text + '\n\n— ' + refLabel(info) + '\n' + passageLink(info));
    }
  }

  function onPopoverClick(e) {
    var el = e.target.closest('[data-action]');
    if (!el || !ui.popover) return;
    var p = ui.popover;
    var action = el.dataset.action;
    if (action === 'recolor-highlight') {
      recolorHighlight(p.key, p.start, p.end, el.dataset.color);
    } else if (action === 'remove-highlight') {
      removeHighlight(p.key, p.start, p.end);
    } else if (action === 'note-from-highlight') {
      var quote = p.text;
      var key = p.key;
      closePopover();
      openComposer(key, quote);
    }
  }

  function onDocPointerDown(e) {
    if (e.target.closest && e.target.closest('#popover, mark.hl, #toolbar')) return;
    if (ui.popover) closePopover();
  }

  function onDocPointerUp(e) {
    if (e.target.closest && e.target.closest('#toolbar, #popover')) return;
    scheduleSelUpdate(0);
    scheduleSelUpdate(40);
  }

  function onKeyDown(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('dict-word')) {
      e.preventDefault();
      openDictionary(e.target.dataset.dict);
      return;
    }
    if (e.key === 'Escape') {
      var dov = document.getElementById('dictOverlay');
      if (dov && !dov.hidden) { closeDictionary(); return; }
      if (ui.popover) { closePopover(); return; }
      if (!toolbar.hidden) { hideToolbar(); return; }
      if (ui.sidebarOpen) { closeSidebar(); return; }
      if (ui.composer) { closeComposer(); return; }
      if (selectedKeys().length) { clearPassageSelection(); return; }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && ui.composer) {
      var key = ui.composer.key;
      if (view.querySelector('article.passage[data-key="' + selEsc(key) + '"] .composer-input')) {
        e.preventDefault();
        saveComposer(key);
      }
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      var target = e.target;
      if (target && target.closest && target.closest('input, textarea, select, [contenteditable]')) return;
      if (goToSection(e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
    }
  }

  function onViewInput(e) {
    if (!e.target) return;
    if (e.target.id === 'noteSearch') {
      ui.notesFilter.q = e.target.value;
      updateNotesResults();
    } else if (e.target.id === 'bookmarkSearch') {
      ui.bookmarkFilter.q = e.target.value;
      updateBookmarksResults();
    } else if (e.target.id === 'encSearch') {
      ui.encFilter.q = e.target.value;
      updateEncResults();
    } else if (e.target.id === 'lexSearch') {
      ui.lexFilter.q = e.target.value;
      updateLexResults();
    } else if (e.target.id === 'dictSearch') {
      clearTimeout(dictSearchTimer);
      var dq = e.target.value;
      dictSearchTimer = setTimeout(function () { updateDictResults(dq); }, 180);
    } else if (e.target.id === 'eohSearch') {
      ui.eohFilter.q = e.target.value;
      updateEohResults();
    } else if (e.target.id === 'textSearch') {
      ui.search.q = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 260);
    }
  }

  function onViewChange(e) {
    if (!e.target) return;
    if (e.target.id === 'importFile') {
      var file = e.target.files && e.target.files[0];
      if (file) importDataFile(file);
      e.target.value = '';
    } else if (e.target.id === 'filterText') {
      ui.notesFilter.textId = e.target.value;
      updateNotesResults();
    } else if (e.target.id === 'filterBookmarkText') {
      ui.bookmarkFilter.textId = e.target.value;
      updateBookmarksResults();
    } else if (e.target.id === 'filterKind') {
      ui.notesFilter.kind = e.target.value;
      var cf = document.getElementById('colorFilter');
      if (cf) cf.hidden = ui.notesFilter.kind === 'notes';
      updateNotesResults();
    } else if (e.target.id === 'searchScope') {
      ui.search.scope = e.target.value;
      clearTimeout(searchTimer);
      runSearch();
    } else if (e.target.id === 'fontSelect') {
      var font = e.target.value;
      if (FONTS.some(function (f) { return f.id === font; })) {
        marks.prefs.font = font;
        saveMarks();
        applyReadingFont();
      }
    }
  }

  function bindEvents() {
    view.addEventListener('click', onViewClick);
    view.addEventListener('input', onViewInput);
    view.addEventListener('change', onViewChange);

    toolbar.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    toolbar.addEventListener('click', onToolbarClick);
    popover.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    popover.addEventListener('click', onPopoverClick);

    overlay.addEventListener('click', closeSidebar);

    var dictOverlay = document.getElementById('dictOverlay');
    if (dictOverlay) {
      dictOverlay.addEventListener('click', function (e) {
        if (e.target === dictOverlay || (e.target.closest && e.target.closest('#dictClose'))) {
          closeDictionary();
          return;
        }
        var dEl = e.target.closest ? e.target.closest('[data-dict]') : null;
        if (dEl) { e.preventDefault(); openDictionary(dEl.dataset.dict); }
      });
    }
    var dictClose = document.getElementById('dictClose');
    if (dictClose) dictClose.addEventListener('click', closeDictionary);

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('pointerup', onDocPointerUp);
    document.addEventListener('touchstart', function () { scheduleSelUpdate(120); }, { passive: true });
    document.addEventListener('touchstart', onReaderTouchStart, { passive: true });
    document.addEventListener('touchmove', onReaderTouchMove, { passive: true });
    document.addEventListener('touchend', onReaderTouchEnd, { passive: true });
    document.addEventListener('touchcancel', function () { swipe = null; }, { passive: true });
    document.addEventListener('keyup', function (e) {
      if (e.shiftKey || /^(Shift|Arrow|Home|End|Page)/.test(e.key)) scheduleSelUpdate(10);
    });
    document.addEventListener('selectionchange', function () {
      clearTimeout(selTimer);
      selTimer = setTimeout(updateSelectionFromDom, 150);
    });
    document.addEventListener('keydown', onKeyDown);

    window.addEventListener('scroll', function () {
      if (ui.popover) closePopover();
      if (!toolbar.hidden) scheduleSelUpdate(0);
    }, { passive: true });

    window.addEventListener('resize', function () {
      hideToolbar();
      closePopover();
    });

    window.addEventListener('hashchange', function () {
      ui.composer = null;
      renderRoute();
    });

    window.addEventListener('beforeunload', saveMarks);
  }

  /* ---------- boot ---------- */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    var reloading = false;
    var promptShown = false;

    function promptUpdate(worker) {
      if (promptShown) return;
      promptShown = true;
      var bar = document.createElement('div');
      bar.id = 'updateToast';
      bar.className = 'update-toast';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-live', 'polite');
      bar.innerHTML = '<span>A new version of Shruti is ready.</span>' +
        '<button type="button" class="btn btn-primary" id="updateReload">Reload</button>';
      document.body.appendChild(bar);
      bar.querySelector('#updateReload').addEventListener('click', function () {
        reloading = true;
        if (worker) worker.postMessage({ type: 'SKIP_WAITING' });
        else location.reload();
      });
    }

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading) location.reload();
    });

    function doRegister() {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        if (reg.waiting) promptUpdate(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(nw);
          });
        });
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') reg.update().catch(function () {});
        });
      }).catch(function () { /* offline features unavailable */ });
    }
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister);
  }

  function showError() {
    view.innerHTML = '<div class="error-panel"><h1>The library could not load</h1>' +
      '<p>Check your connection and reload the page. If you opened the file directly, serve the folder over HTTP instead.</p></div>';
  }

  async function init() {
    marks = loadMarks();
    applyReadingFont();
    applyTextSize();
    try {
      var res = await Promise.all([
        fetch('data/library.json'),
        fetch('data/encyclopedia.json'),
        fetch('data/lexicon.json'),
        fetch('data/catalog.json'),
        fetch('data/eoh-links.json')
      ]);
      res.forEach(function (r, i) { if (!r.ok && i < 4) throw new Error('HTTP ' + r.status); });
      library = await res[0].json();
      encyclopedia = await res[1].json();
      lexicon = await res[2].json();
      catalog = await res[3].json();
      if (res[4].ok) {
        try { eohLinks = await res[4].json(); } catch (e2) { eohLinks = {}; }
      }
    } catch (e) {
      showError();
      return;
    }
    buildIndex();
    buildRefIndex();
    bindEvents();
    renderRoute();
    registerServiceWorker();
  }

  init();
})();
