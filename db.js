'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const LINKS_FILE = path.join(DATA_DIR, 'links.json');

function readJSON(file, def) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') return def;
    throw e;
  }
}

function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

const now = () => Date.now();

class Store {
  constructor() {
    this.notes = readJSON(NOTES_FILE, []);
    this.links = readJSON(LINKS_FILE, []);
    this._ensureIds();
    this._persist();
  }

  _ensureIds() {
    let maxNote = 0;
    for (const n of this.notes) {
      if (!n.id) n.id = ++maxNote;
      else if (n.id > maxNote) maxNote = n.id;
      if (!n.created_at) n.created_at = now();
      if (!n.updated_at) n.updated_at = n.created_at;
      if (!n.title) n.title = 'Untitled';
      if (!n.content) n.content = '';
    }
    for (const l of this.links) {
      if (!l.id) l.id = this.links.length + 1;
      if (!l.created_at) l.created_at = now();
    }
  }

  _persist() {
    writeJSON(NOTES_FILE, this.notes);
    writeJSON(LINKS_FILE, this.links);
  }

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
    if (fields.title !== undefined) this.notes[idx].title = fields.title;
    if (fields.content !== undefined) this.notes[idx].content = fields.content;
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
    if (source_id === target_id) throw new Error('self_link');
    const exists = this.links.some(
      (l) => l.source_id === source_id && l.target_id === target_id
    );
    if (exists) throw new Error('duplicate');
    const link = { id: this._nextId('links'), source_id, target_id, created_at: now() };
    this.links.push(link);
    this._persist();
    return link;
  }

  deleteLink(source_id, target_id) {
    const before = this.links.length;
    this.links = this.links.filter(
      (l) => !(l.source_id === source_id && l.target_id === target_id)
    );
    this._persist();
    return this.links.length < before;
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
    let importedNotes = 0;
    let importedLinks = 0;
    for (const n of notes) {
      this.notes.push({
        id: n.id || this._nextId('notes'),
        title: n.title || 'Untitled',
        content: n.content || '',
        created_at: n.created_at || now(),
        updated_at: n.updated_at || now(),
      });
      importedNotes++;
    }
    this._ensureIds();
    for (const l of links) {
      if (!l.source_id || !l.target_id) continue;
      if (l.source_id === l.target_id) continue;
      const exists = this.links.some(
        (x) => x.source_id === l.source_id && x.target_id === l.target_id
      );
      if (exists) continue;
      this.links.push({ id: this._nextId('links'), source_id: l.source_id, target_id: l.target_id, created_at: l.created_at || now() });
      importedLinks++;
    }
    this._persist();
    return { imported: importedNotes, links: importedLinks };
  }

  _nextId(kind) {
    const arr = kind === 'notes' ? this.notes : this.links;
    let max = 0;
    for (const x of arr) {
      const v = Number(x.id);
      if (v > max) max = v;
    }
    return max + 1;
  }
}

const store = new Store();

// Expose a small prepared-statement-like API so routes stay readable.
module.exports = {
  db: {
    prepare: (sql) => {
      const lower = sql.trim().toLowerCase();
      return {
        run: (...params) => {
          // Not used by routes; kept for interface compatibility.
          return { lastInsertRowid: null, changes: 0 };
        },
        get: (...params) => {
          throw new Error('Use store methods directly instead of SQL.');
        },
        all: (...params) => {
          throw new Error('Use store methods directly instead of SQL.');
        },
      };
    },
    exec: () => {},
    close: () => {},
  },
  store,
};
