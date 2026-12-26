'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DEFAULT_NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const DEFAULT_LINKS_FILE = path.join(DATA_DIR, 'links.json');

const now = () => Date.now();

/* ---------- low-level file helpers ---------- */

function readJSON(file, def) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      // File exists but is not an array — preserve it and return default.
      try { fs.copyFileSync(file, file + '.corrupt'); } catch (_) {}
      return def;
    }
    return parsed;
  } catch (e) {
    if (e.code === 'ENOENT') return def;
    // Malformed JSON or other read error: try .bak recovery, then default.
    try {
      const bakRaw = fs.readFileSync(file + '.bak', 'utf8');
      const bakParsed = JSON.parse(bakRaw);
      if (Array.isArray(bakParsed)) return bakParsed;
    } catch (_) {}
    try { fs.copyFileSync(file, file + '.corrupt'); } catch (_) {}
    return def;
  }
}

function writeJSONAtomic(file, data) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = file + '.tmp.' + process.pid + '.' + Date.now() + '.' + Math.floor(Math.random() * 100000);
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  // rename is atomic on the same volume (POSIX and Windows).
  fs.renameSync(tmp, file);
}

/* ---------- store ---------- */

class Store {
  constructor({ notesFile = DEFAULT_NOTES_FILE, linksFile = DEFAULT_LINKS_FILE } = {}) {
    this.notesFile = notesFile;
    this.linksFile = linksFile;
    this.notes = readJSON(notesFile, []);
    this.links = readJSON(linksFile, []);
    this._ensureIds();
    this._persist();
  }

  /* Normalize IDs, drop corrupt/orphaned records, refresh high-water marks. */
  _ensureIds() {
    const validNoteIds = new Set();

    // --- notes: dedupe IDs, coerce types ---
    let maxNote = 0;
    const cleanNotes = [];
    for (const n of this.notes) {
      if (typeof n !== 'object' || n === null) continue;
      let id;
      const rawId = n.id;
      if (rawId !== undefined && rawId !== null) {
        const v = Number(rawId);
        if (Number.isFinite(v) && !validNoteIds.has(v)) {
          id = v;
          validNoteIds.add(v);
          if (v > maxNote) maxNote = v;
        } else {
          id = ++maxNote; // reassign colliding / non-numeric ID
          validNoteIds.add(id);
          maxNote = id;
        }
      } else {
        id = ++maxNote;
        validNoteIds.add(id);
        maxNote = id;
      }
      cleanNotes.push({
        id,
        title: typeof n.title === 'string' ? n.title : 'Untitled',
        content: typeof n.content === 'string' ? n.content : '',
        created_at: Number.isFinite(Number(n.created_at)) ? Number(n.created_at) : now(),
        updated_at: Number.isFinite(Number(n.updated_at)) ? Number(n.updated_at) : now(),
      });
    }
    this.notes = cleanNotes;

    // --- links: dedupe IDs, drop orphans and self-links ---
    let maxLink = 0;
    const seenLinkIds = new Set();
    const cleanLinks = [];
    for (const l of this.links) {
      if (typeof l !== 'object' || l === null) continue;
      let id;
      const rawId = l.id;
      if (rawId !== undefined && rawId !== null) {
        const v = Number(rawId);
        if (Number.isFinite(v) && !seenLinkIds.has(v)) {
          id = v;
          seenLinkIds.add(v);
          if (v > maxLink) maxLink = v;
        } else {
          id = ++maxLink;
          seenLinkIds.add(id);
          maxLink = id;
        }
      } else {
        id = ++maxLink;
        seenLinkIds.add(id);
        maxLink = id;
      }
      const src = Number(l.source_id);
      const tgt = Number(l.target_id);
      if (
        Number.isFinite(src) && Number.isFinite(tgt) &&
        src !== tgt &&
        validNoteIds.has(src) && validNoteIds.has(tgt)
      ) {
        cleanLinks.push({ id, source_id: src, target_id: tgt, created_at: now() });
      }
    }
    this.links = cleanLinks;
  }

  _persist() {
    // Consistent order: links first, then notes.
    writeJSONAtomic(this.linksFile, this.links);
    writeJSONAtomic(this.notesFile, this.notes);
  }

  /* Public API ----------------------------------------------------- */

  listNotes() {
    return this.notes
      .map((n) => ({
        ...n,
        out_links: this.links.filter((l) => l.source_id === n.id).length,
        in_links: this.links.filter((l) => l.target_id === n.id).length,
      }))
      .sort((a, b) => b.updated_at - a.updated_at);
  }

  getNote(id) {
    const n = this.notes.find((x) => x.id === id);
    if (!n) return null;
    const outgoing = this.links
      .filter((l) => l.source_id === id)
      .map((l) => ({ id: l.target_id, title: this._title(l.target_id) }));
    const incoming = this.links
      .filter((l) => l.target_id === id)
      .map((l) => ({ id: l.source_id, title: this._title(l.source_id) }));
    return { ...n, outgoing, incoming };
  }

  _title(id) {
    const n = this.notes.find((x) => x.id === id);
    return n ? n.title : 'Untitled';
  }

  createNote({ title = 'Untitled', content = '' } = {}) {
    if (typeof title !== 'string') title = 'Untitled';
    if (typeof content !== 'string') content = '';
    const id = this._nextId('notes');
    const t = now();
    const note = { id, title, content, created_at: t, updated_at: t };
    this.notes.push(note);
    this._persist();
    return note;
  }

  updateNote(id, fields = {}) {
    const idx = this.notes.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    if (fields.title !== undefined) {
      if (typeof fields.title !== 'string') throw new Error('title must be a string');
      this.notes[idx].title = fields.title;
    }
    if (fields.content !== undefined) {
      if (typeof fields.content !== 'string') throw new Error('content must be a string');
      this.notes[idx].content = fields.content;
    }
    this.notes[idx].updated_at = now();
    this._persist();
    return this.notes[idx];
  }

  deleteNote(id) {
    const idx = this.notes.findIndex((x) => x.id === id);
    if (idx === -1) return false;
    this.notes.splice(idx, 1);
    this.links = this.links.filter(
      (l) => l.source_id !== id && l.target_id !== id
    );
    this._persist();
    return true;
  }

  createLink(source_id, target_id) {
    const src = Number(source_id);
    const tgt = Number(target_id);
    if (!Number.isFinite(src) || !Number.isFinite(tgt)) throw new Error('invalid_id');
    if (src === tgt) throw new Error('self_link');
    if (!this.notes.some((n) => n.id === src) || !this.notes.some((n) => n.id === tgt)) {
      throw new Error('missing_note');
    }
    const exists = this.links.some(
      (l) => l.source_id === src && l.target_id === tgt
    );
    if (exists) throw new Error('duplicate');
    const link = { id: this._nextId('links'), source_id: src, target_id: tgt, created_at: now() };
    this.links.push(link);
    this._persist();
    return link;
  }

  deleteLink(source_id, target_id) {
    const src = Number(source_id);
    const tgt = Number(target_id);
    if (!Number.isFinite(src) || !Number.isFinite(tgt)) return false;
    const before = this.links.length;
    this.links = this.links.filter(
      (l) => !(l.source_id === src && l.target_id === tgt)
    );
    if (this.links.length < before) {
      this._persist();
      return true;
    }
    return false;
  }

  repair() {
    this._ensureIds();
    this._persist();
    return { notes: this.notes.length, links: this.links.length };
  }

  /* Remove all data. Intended for test/operational reset. */
  reset() {
    this.notes = [];
    this.links = [];
    this._persist();
    return { notes: 0, links: 0 };
  }

  getGraph() {
    const nodes = this.notes.map((n) => ({ id: n.id, title: n.title }));
    const edges = this.links.map((l) => ({ source: l.source_id, target: l.target_id }));
    return { nodes, edges };
  }

  search(q) {
    if (!q) return [];
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    return this.notes
      .map((n) => {
        const haystack = `${n.title} ${n.content}`.toLowerCase();
        const matches = tokens.filter((t) => haystack.includes(t)).length;
        return matches > 0 ? { ...n, score: matches } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || b.updated_at - a.updated_at)
      .slice(0, 20);
  }

  exportAll() {
    return {
      exported_at: now(),
      notes: this.notes.map(({ id, title, content, created_at, updated_at }) => ({
        id, title, content, created_at, updated_at
      })),
      links: this.links.map(({ source_id, target_id, created_at }) => ({
        source_id, target_id, created_at
      })),
    };
  }

  importAll({ notes = [], links = [] } = {}) {
    if (!Array.isArray(notes) || !Array.isArray(links)) {
      throw new Error('invalid_import_format');
    }

    const idMap = new Map(); // String(oldId) -> newId
    let importedNotes = 0;
    let importedLinks = 0;
    let skippedLinks = 0;

    const mapKey = (v) => (v === undefined || v === null) ? undefined : String(v);

    // --- import notes with ID dedup ---
    for (const n of notes) {
      if (typeof n !== 'object' || n === null) continue;
      let newId;
      const rawKey = mapKey(n.id);
      if (rawKey !== undefined && idMap.has(rawKey)) {
        // Already remapped this original ID earlier in this import.
        newId = idMap.get(rawKey);
      } else if (rawKey !== undefined) {
        const v = Number(rawKey);
        if (Number.isFinite(v) && !this.notes.some((existing) => existing.id === v)) {
          newId = v;
        } else {
          newId = this._nextId('notes');
        }
        idMap.set(rawKey, newId);
      } else {
        newId = this._nextId('notes');
      }

      this.notes.push({
        id: newId,
        title: typeof n.title === 'string' ? n.title : 'Untitled',
        content: typeof n.content === 'string' ? n.content : '',
        created_at: Number.isFinite(Number(n.created_at)) ? Number(n.created_at) : now(),
        updated_at: Number.isFinite(Number(n.updated_at)) ? Number(n.updated_at) : now(),
      });
      importedNotes++;
    }

    // Refresh high-water mark so subsequent creates never collide.
    this._refreshNoteHighWaterMark();

    // --- import links with reference validation ---
    for (const l of links) {
      if (typeof l !== 'object' || l === null) continue;
      const srcKey = mapKey(l.source_id);
      const tgtKey = mapKey(l.target_id);
      const src = idMap.get(srcKey) ?? l.source_id;
      const tgt = idMap.get(tgtKey) ?? l.target_id;

      const srcNum = Number(src);
      const tgtNum = Number(tgt);
      if (!Number.isFinite(srcNum) || !Number.isFinite(tgtNum)) {
        skippedLinks++;
        continue;
      }
      if (srcNum === tgtNum) {
        skippedLinks++;
        continue;
      }
      if (!this.notes.some((n) => n.id === srcNum) || !this.notes.some((n) => n.id === tgtNum)) {
        skippedLinks++;
        continue;
      }
      if (this.links.some((existing) => existing.source_id === srcNum && existing.target_id === tgtNum)) {
        skippedLinks++;
        continue;
      }

      this.links.push({
        id: this._nextId('links'),
        source_id: srcNum,
        target_id: tgtNum,
        created_at: Number.isFinite(Number(l.created_at)) ? Number(l.created_at) : now(),
      });
      importedLinks++;
    }

    this._persist();
    return { imported: importedNotes, links: importedLinks, skipped: skippedLinks };
  }

  /* ---------- internal helpers ---------- */

  _nextId(kind) {
    const arr = kind === 'notes' ? this.notes : this.links;
    let max = 0;
    for (const x of arr) {
      const v = Number(x.id);
      if (Number.isFinite(v) && v > max) max = v;
    }
    return max + 1;
  }

  _refreshNoteHighWaterMark() {
    // Called after bulk note insertion so _nextId never reuses an ID.
    let max = 0;
    for (const n of this.notes) {
      const v = Number(n.id);
      if (Number.isFinite(v) && v > max) max = v;
    }
    // No return value needed; _nextId recomputes from the array each time.
  }
}

const store = new Store();

module.exports = {
  Store,
  store,
  db: {
    prepare: (sql) => {
      const lower = sql.trim().toLowerCase();
      return {
        run: (...params) => ({ lastInsertRowid: null, changes: 0 }),
        get: (...params) => { throw new Error('Use store methods directly instead of SQL.'); },
        all: (...params) => { throw new Error('Use store methods directly instead of SQL.'); },
      };
    },
    exec: () => {},
    close: () => {},
  },
};
