const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../db.js');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
  return new Store({
    notesFile: path.join(dir, 'notes.json'),
    linksFile: path.join(dir, 'links.json'),
  });
}

describe('Store CRUD', () => {
  it('creates a note with correct fields', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'Hello', content: 'World' });
    assert.strictEqual(note.title, 'Hello');
    assert.strictEqual(note.content, 'World');
    assert.strictEqual(typeof note.id, 'number');
    assert.strictEqual(Number.isInteger(note.created_at), true);
    assert.strictEqual(note.created_at, note.updated_at);
  });

  it('updates a note', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A', content: 'B' });
    const updated = s.updateNote(note.id, { title: 'C', content: 'D' });
    assert.strictEqual(updated.title, 'C');
    assert.strictEqual(updated.content, 'D');
    assert.ok(updated.updated_at >= note.created_at);
  });

  it('updateNote returns null for missing note', () => {
    const s = tmpStore();
    assert.strictEqual(s.updateNote(99999, { title: 'X' }), null);
  });

  it('deletes a note and cascades links', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    s.createLink(a.id, b.id);
    assert.strictEqual(s.deleteNote(a.id), true);
    assert.strictEqual(s.getNote(a.id), null);
    assert.strictEqual(s.getGraph().edges.length, 0);
  });

  it('deleteNote returns false for missing note', () => {
    const s = tmpStore();
    assert.strictEqual(s.deleteNote(99999), false);
  });

  it('listNotes sorts by updated_at desc', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    s.updateNote(a.id, { title: 'A2' });
    const list = s.listNotes();
    assert.strictEqual(list[0].id, a.id);
    assert.strictEqual(list[1].id, b.id);
  });

  it('getNote returns outgoing and incoming links', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    const c = s.createNote({ title: 'C' });
    s.createLink(a.id, b.id);
    s.createLink(c.id, a.id);
    const note = s.getNote(a.id);
    assert.strictEqual(note.outgoing.length, 1);
    assert.strictEqual(note.outgoing[0].id, b.id);
    assert.strictEqual(note.incoming.length, 1);
    assert.strictEqual(note.incoming[0].id, c.id);
  });
});

describe('Links', () => {
  it('creates a valid link', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    const link = s.createLink(a.id, b.id);
    assert.strictEqual(link.source_id, a.id);
    assert.strictEqual(link.target_id, b.id);
    assert.strictEqual(typeof link.id, 'number');
  });

  it('rejects self-links', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    assert.throws(() => s.createLink(a.id, a.id), /self_link/);
  });

  it('rejects duplicate links', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    s.createLink(a.id, b.id);
    assert.throws(() => s.createLink(a.id, b.id), /duplicate/);
  });

  it('rejects links to non-existent notes', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    assert.throws(() => s.createLink(a.id, 99999), /missing_note/);
    assert.throws(() => s.createLink(99999, a.id), /missing_note/);
  });

  it('deleteLink removes an existing link', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    s.createLink(a.id, b.id);
    assert.strictEqual(s.deleteLink(a.id, b.id), true);
    assert.strictEqual(s.getGraph().edges.length, 0);
  });

  it('deleteLink returns false for missing link', () => {
    const s = tmpStore();
    assert.strictEqual(s.deleteLink(1, 2), false);
  });
});

describe('Import / Export', () => {
  it('exportAll returns correct shape', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A', content: 'content-a' });
    const b = s.createNote({ title: 'B' });
    s.createLink(a.id, b.id);
    const data = s.exportAll();
    assert.strictEqual(Array.isArray(data.notes), true);
    assert.strictEqual(Array.isArray(data.links), true);
    assert.strictEqual(data.notes.length, 2);
    assert.strictEqual(data.links.length, 1);
    assert.strictEqual(data.notes[0].title, 'A');
    assert.strictEqual(data.notes[0].content, 'content-a');
    assert.strictEqual(data.links[0].source_id, a.id);
    assert.strictEqual(data.links[0].target_id, b.id);
  });

  it('importAll assigns fresh IDs on collision', () => {
    const s = tmpStore();
    const existing = s.createNote({ title: 'Existing' });
    const result = s.importAll({
      notes: [{ id: existing.id, title: 'Imported', content: 'hi' }],
      links: [],
    });
    assert.strictEqual(result.imported, 1);
    const notes = s.listNotes();
    const ids = new Set(notes.map((n) => n.id));
    assert.strictEqual(ids.size, 2);
    const imported = notes.find((n) => n.title === 'Imported');
    assert.ok(imported);
    assert.notStrictEqual(imported.id, existing.id);
  });

  it('importAll remaps link references after note renumbering', () => {
    const s = tmpStore();
    const existing = s.createNote({ title: 'Existing' });
    const a = s.createNote({ title: 'A' });
    const b = s.createNote({ title: 'B' });
    const result = s.importAll({
      notes: [
        { id: 100, title: 'A-prime', content: '' },
        { id: 200, title: 'B-prime', content: '' },
      ],
      links: [
        { source_id: 100, target_id: 200 },
        { source_id: 100, target_id: existing.id },
      ],
    });
    assert.strictEqual(result.imported, 2);
    assert.strictEqual(result.links, 2);
    const edges = s.getGraph().edges;
    const importedEdge = edges.find(
      (e) => e.source !== existing.id && e.target !== existing.id
    );
    assert.ok(importedEdge, 'edge between imported notes should exist');
    const aPrime = s.notes.find((n) => n.title === 'A-prime');
    assert.strictEqual(importedEdge.source, aPrime.id);
  });

  it('importAll skips orphan and self links', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    const result = s.importAll({
      notes: [{ id: 10, title: 'N' }],
      links: [
        { source_id: 10, target_id: 10 },
        { source_id: 10, target_id: 99999 },
        { source_id: 99999, target_id: a.id },
        { source_id: 'abc', target_id: a.id },
      ],
    });
    assert.strictEqual(result.imported, 1);
    assert.strictEqual(result.skipped, 4);
    assert.strictEqual(s.getGraph().edges.length, 0);
  });

  it('importAll rejects non-array body', () => {
    const s = tmpStore();
    assert.throws(() => s.importAll({ notes: 'not array', links: [] }), /invalid_import_format/);
    assert.throws(() => s.importAll({ notes: [], links: 'not array' }), /invalid_import_format/);
  });

  it('round-trip export then import preserves data', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'Alpha', content: 'first' });
    const b = s.createNote({ title: 'Beta', content: 'second' });
    s.createLink(a.id, b.id);
    const exported = s.exportAll();
    const s2 = tmpStore();
    const result = s2.importAll(exported);
    assert.strictEqual(result.imported, 2);
    assert.strictEqual(result.links, 1);
    assert.strictEqual(s2.listNotes().length, 2);
    assert.strictEqual(s2.getGraph().edges.length, 1);
  });
});

describe('Malformed data handling', () => {
  it('constructor coerces non-string title/content', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
    const nf = path.join(dir, 'notes.json');
    const lf = path.join(dir, 'links.json');
    fs.writeFileSync(nf, JSON.stringify([{ id: 1, title: 123, content: null }]));
    fs.writeFileSync(lf, JSON.stringify([]));
    const s = new Store({ notesFile: nf, linksFile: lf });
    const note = s.getNote(1);
    assert.strictEqual(note.title, 'Untitled');
    assert.strictEqual(note.content, '');
  });

  it('constructor drops orphaned links', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
    const nf = path.join(dir, 'notes.json');
    const lf = path.join(dir, 'links.json');
    fs.writeFileSync(nf, JSON.stringify([{ id: 1, title: 'A', content: '' }]));
    fs.writeFileSync(
      lf,
      JSON.stringify([
        { id: 1, source_id: 1, target_id: 999 },
        { id: 2, source_id: 999, target_id: 1 },
        { id: 3, source_id: 1, target_id: 1 },
      ])
    );
    const s = new Store({ notesFile: nf, linksFile: lf });
    assert.strictEqual(s.getGraph().edges.length, 0);
  });

  it('constructor dedupes colliding note IDs', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
    const nf = path.join(dir, 'notes.json');
    const lf = path.join(dir, 'links.json');
    fs.writeFileSync(
      nf,
      JSON.stringify([
        { id: 5, title: 'First', content: '' },
        { id: 5, title: 'Second', content: '' },
      ])
    );
    fs.writeFileSync(lf, JSON.stringify([]));
    const s = new Store({ notesFile: nf, linksFile: lf });
    const ids = s.notes.map((n) => n.id);
    assert.strictEqual(new Set(ids).size, 2);
  });

  it('repair removes orphans and dedupes', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A' });
    s.links.push({ id: 999, source_id: a.id, target_id: 99999 });
    const result = s.repair();
    assert.strictEqual(result.links, 0);
  });
});
