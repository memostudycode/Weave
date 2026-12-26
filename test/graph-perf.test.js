const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../db.js');

function generateGraph(numNotes, numLinksPerNote) {
  const notes = [];
  const links = [];
  for (let i = 0; i < numNotes; i++) {
    notes.push({
      id: i + 1,
      title: `Note ${i + 1}`,
      tags: i % 3 === 0 ? ['work'] : i % 3 === 1 ? ['idea'] : ['personal'],
    });
  }
  for (let i = 0; i < numNotes; i++) {
    for (let j = 0; j < numLinksPerNote; j++) {
      const target = ((i + 1 + j) % numNotes) + 1;
      if (target !== i + 1) {
        links.push({ source_id: i + 1, target_id: target });
      }
    }
  }
  return { notes, links };
}

function fastStore(notes, links) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-test-'));
  const s = new Store({
    notesFile: path.join(dir, 'notes.json'),
    linksFile: path.join(dir, 'links.json'),
  });
  // Bulk-load without per-record persistence
  s.notes = notes.map((n, i) => ({
    id: n.id,
    title: n.title,
    content: '',
    tags: n.tags || [],
    pinned: false,
    created_at: Date.now(),
    updated_at: Date.now(),
  }));
  s.links = links.map((l, i) => ({
    id: i + 1,
    source_id: l.source_id,
    target_id: l.target_id,
    created_at: Date.now(),
  }));
  s._ensureIds();
  s._persist();
  return s;
}

describe('Graph Engine Performance', () => {
  it('small graph (50 nodes, 100 edges) loads quickly', () => {
    const { notes, links } = generateGraph(50, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const graph = s.getGraph();
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.strictEqual(graph.nodes.length, 50);
    assert.ok(ms < 100, `getGraph took ${ms}ms, expected < 100ms`);
  });

  it('medium graph (500 nodes, 1000 edges) loads quickly', () => {
    const { notes, links } = generateGraph(500, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const graph = s.getGraph();
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.strictEqual(graph.nodes.length, 500);
    assert.ok(ms < 250, `getGraph took ${ms}ms, expected < 250ms`);
  });

  it('large graph (2000 nodes, 4000 edges) loads quickly', () => {
    const { notes, links } = generateGraph(2000, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const graph = s.getGraph();
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.strictEqual(graph.nodes.length, 2000);
    assert.ok(ms < 1000, `getGraph took ${ms}ms, expected < 1000ms`);
  });

  it('search on large graph is fast', () => {
    const { notes, links } = generateGraph(2000, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const results = s.search('Note 1000');
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.ok(results.length > 0);
    assert.ok(ms < 100, `search took ${ms}ms, expected < 100ms`);
  });

  it('getTags on large graph is fast', () => {
    const { notes, links } = generateGraph(2000, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const tags = s.getTags();
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.strictEqual(tags.length, 3);
    assert.ok(ms < 100, `getTags took ${ms}ms, expected < 100ms`);
  });

  it('listNotesByTag on large graph is fast', () => {
    const { notes, links } = generateGraph(2000, 2);
    const s = fastStore(notes, links);
    const start = process.hrtime.bigint();
    const work = s.listNotesByTag('work');
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1_000_000;
    assert.strictEqual(work.length, 667); // ~2000/3
    assert.ok(ms < 500, `listNotesByTag took ${ms}ms, expected < 500ms`);
  });

  it('empty graph handles gracefully', () => {
    const s = fastStore([], []);
    const graph = s.getGraph();
    assert.strictEqual(graph.nodes.length, 0);
    assert.strictEqual(graph.edges.length, 0);
    assert.deepStrictEqual(s.getTags(), []);
    assert.deepStrictEqual(s.search('anything'), []);
    assert.deepStrictEqual(s.listNotes({ tag: 'work' }), []);
  });

  it('disconnected nodes appear in graph', () => {
    const s = fastStore(
      [
        { id: 1, title: 'Isolated A', tags: [] },
        { id: 2, title: 'Isolated B', tags: [] },
      ],
      []
    );
    const graph = s.getGraph();
    assert.strictEqual(graph.nodes.length, 2);
    assert.strictEqual(graph.edges.length, 0);
  });

  it('graph nodes include tags for filtering', () => {
    const s = fastStore(
      [{ id: 1, title: 'Tagged', tags: ['work', 'urgent'] }],
      []
    );
    const graph = s.getGraph();
    assert.strictEqual(graph.nodes[0].tags.length, 2);
    assert.ok(graph.nodes[0].tags.includes('work'));
    assert.ok(graph.nodes[0].tags.includes('urgent'));
  });
});
