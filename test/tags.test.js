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

describe('Tags', () => {
  it('createNote accepts tags', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A', content: '', tags: ['work', 'idea'] });
    assert.deepStrictEqual(note.tags, ['work', 'idea']);
  });

  it('createNote defaults tags to empty array', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    assert.deepStrictEqual(note.tags, []);
  });

  it('updateNote can set tags', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    const updated = s.updateNote(note.id, { tags: ['work', 'project'] });
    assert.deepStrictEqual(updated.tags, ['work', 'project']);
  });

  it('updateNote rejects non-array tags', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    assert.throws(() => s.updateNote(note.id, { tags: 'not-array' }), /tags must be an array/);
  });

  it('tags are capped at 20', () => {
    const s = tmpStore();
    const manyTags = Array.from({ length: 25 }, (_, i) => `tag${i}`);
    const note = s.createNote({ title: 'A', tags: manyTags });
    assert.strictEqual(note.tags.length, 20);
    assert.strictEqual(note.tags[0], 'tag0');
    assert.strictEqual(note.tags[19], 'tag19');
  });

  it('listNotesByTag filters notes', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A', tags: ['work'] });
    const b = s.createNote({ title: 'B', tags: ['idea'] });
    const c = s.createNote({ title: 'C', tags: ['work', 'idea'] });

    const workNotes = s.listNotesByTag('work');
    assert.strictEqual(workNotes.length, 2);
    assert.ok(workNotes.some((n) => n.id === a.id));
    assert.ok(workNotes.some((n) => n.id === c.id));

    const ideaNotes = s.listNotesByTag('idea');
    assert.strictEqual(ideaNotes.length, 2);
    assert.ok(ideaNotes.some((n) => n.id === b.id));
    assert.ok(ideaNotes.some((n) => n.id === c.id));

    const empty = s.listNotesByTag('nonexistent');
    assert.strictEqual(empty.length, 0);
  });

  it('getTags returns tags with counts sorted by count', () => {
    const s = tmpStore();
    s.createNote({ title: 'A', tags: ['work', 'idea'] });
    s.createNote({ title: 'B', tags: ['work', 'project'] });
    s.createNote({ title: 'C', tags: ['idea'] });

    const tagList = s.getTags();
    assert.strictEqual(tagList.length, 3);
    const byTag = Object.fromEntries(tagList.map((t) => [t.tag, t.count]));
    assert.strictEqual(byTag.work, 2);
    assert.strictEqual(byTag.idea, 2);
    assert.strictEqual(byTag.project, 1);
    // Highest count first.
    assert.strictEqual(tagList[0].count, 2);
    assert.strictEqual(tagList[tagList.length - 1].count, 1);
  });

  it('getTags returns empty array when no tags', () => {
    const s = tmpStore();
    s.createNote({ title: 'A' });
    assert.deepStrictEqual(s.getTags(), []);
  });

  it('search includes tags in searchable text', () => {
    const s = tmpStore();
    s.createNote({ title: 'Meeting notes', content: '', tags: ['work', 'quarterly'] });
    s.createNote({ title: 'Shopping list', content: 'Milk, eggs', tags: ['personal'] });

    const results = s.search('quarterly');
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0].title, 'Meeting notes');

    const results2 = s.search('work');
    assert.strictEqual(results2.length, 1);
    assert.strictEqual(results2[0].title, 'Meeting notes');
  });

  it('exportAll includes tags and pinned', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A', tags: ['work'], pinned: true });
    const data = s.exportAll();
    assert.strictEqual(data.notes[0].tags.length, 1);
    assert.strictEqual(data.notes[0].tags[0], 'work');
    assert.strictEqual(data.notes[0].pinned, true);
  });

  it('importAll preserves tags and pinned', () => {
    const s = tmpStore();
    const data = {
      notes: [
        { id: 1, title: 'Imported', tags: ['work', 'urgent'], pinned: true, created_at: Date.now(), updated_at: Date.now() },
      ],
      links: [],
    };
    const result = s.importAll(data);
    assert.strictEqual(result.imported, 1);
    const note = s.getNote(1);
    assert.deepStrictEqual(note.tags, ['work', 'urgent']);
    assert.strictEqual(note.pinned, true);
  });

  it('importAll coerces invalid tags to empty array', () => {
    const s = tmpStore();
    const result = s.importAll({
      notes: [{ id: 1, title: 'A', tags: 'not-array' }],
      links: [],
    });
    assert.strictEqual(result.imported, 1);
    const note = s.getNote(1);
    assert.deepStrictEqual(note.tags, []);
  });

  it('importAll dedupes note IDs with tags', () => {
    const s = tmpStore();
    const existing = s.createNote({ title: 'Existing', tags: ['orig'] });
    const result = s.importAll({
      notes: [{ id: existing.id, title: 'Imported', tags: ['new'] }],
      links: [],
    });
    assert.strictEqual(result.imported, 1);
    const notes = s.listNotes();
    assert.strictEqual(notes.length, 2);
    const imported = notes.find((n) => n.title === 'Imported');
    assert.ok(imported);
    assert.notStrictEqual(imported.id, existing.id);
    assert.deepStrictEqual(imported.tags, ['new']);
  });
});

describe('Pinned notes', () => {
  it('createNote accepts pinned flag', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A', pinned: true });
    assert.strictEqual(note.pinned, true);
  });

  it('createNote defaults pinned to false', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    assert.strictEqual(note.pinned, false);
  });

  it('updateNote can set pinned', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    const updated = s.updateNote(note.id, { pinned: true });
    assert.strictEqual(updated.pinned, true);
    const unpinned = s.updateNote(note.id, { pinned: false });
    assert.strictEqual(unpinned.pinned, false);
  });

  it('updateNote rejects non-boolean pinned', () => {
    const s = tmpStore();
    const note = s.createNote({ title: 'A' });
    assert.throws(() => s.updateNote(note.id, { pinned: 'yes' }), /pinned must be a boolean/);
  });

  it('listNotes with pinned=true returns only pinned', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A', pinned: true });
    const b = s.createNote({ title: 'B' });
    const c = s.createNote({ title: 'C', pinned: true });

    const pinned = s.listNotes({ pinned: true });
    assert.strictEqual(pinned.length, 2);
    assert.ok(pinned.some((n) => n.id === a.id));
    assert.ok(pinned.some((n) => n.id === c.id));

    const unpinned = s.listNotes({ pinned: false });
    assert.strictEqual(unpinned.length, 1);
    assert.strictEqual(unpinned[0].id, b.id);
  });

  it('listNotes puts pinned notes first', () => {
    const s = tmpStore();
    const a = s.createNote({ title: 'A', pinned: false });
    s.updateNote(a.id, { title: 'A-updated' }); // bump updated_at
    const b = s.createNote({ title: 'B', pinned: true });

    const list = s.listNotes();
    assert.strictEqual(list[0].id, b.id); // pinned first
    assert.strictEqual(list[1].id, a.id);
  });
});

describe('Migration of old notes', () => {
  it('constructor adds tags and pinned to notes missing them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
    const nf = path.join(dir, 'notes.json');
    const lf = path.join(dir, 'links.json');
    fs.writeFileSync(nf, JSON.stringify([{ id: 1, title: 'Old', content: 'hello', created_at: Date.now(), updated_at: Date.now() }]));
    fs.writeFileSync(lf, JSON.stringify([]));
    const s = new Store({ notesFile: nf, linksFile: lf });
    const note = s.getNote(1);
    assert.deepStrictEqual(note.tags, []);
    assert.strictEqual(note.pinned, false);
  });

  it('constructor coerces non-array tags to empty array', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
    const nf = path.join(dir, 'notes.json');
    const lf = path.join(dir, 'links.json');
    fs.writeFileSync(nf, JSON.stringify([{ id: 1, title: 'Old', tags: 'not-array', created_at: Date.now(), updated_at: Date.now() }]));
    fs.writeFileSync(lf, JSON.stringify([]));
    const s = new Store({ notesFile: nf, linksFile: lf });
    const note = s.getNote(1);
    assert.deepStrictEqual(note.tags, []);
  });
});
