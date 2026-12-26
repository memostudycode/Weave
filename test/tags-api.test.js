const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const api = require('../routes/api.js');
const { store } = require('../db.js');

function request(server, method, url, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url, 'http://localhost');
    const opts = {
      hostname: 'localhost',
      port: server.address().port,
      path: parsed.pathname + parsed.search,
      method,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(JSON.stringify(body)) } : {},
    };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) { json = data; }
        resolve({ status: res.statusCode, body: json, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function withServer(fn) {
  return async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', api);
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, r));
    try {
      await fn(server);
    } finally {
      await new Promise((r) => server.close(r));
    }
  };
}

describe('Tag API routes', () => {
  beforeEach(() => {
    store.reset();
  });

  it('GET /tags returns empty list initially', withServer(async (server) => {
    const res = await request(server, 'GET', '/api/tags');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(Array.isArray(res.body), true);
    assert.strictEqual(res.body.length, 0);
  }));

  it('POST /notes with tags creates tagged note', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/notes', { title: 'A', tags: ['work', 'idea'] });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(res.body.tags, ['work', 'idea']);
  }));

  it('POST /notes validates tags type', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/notes', { title: 'A', tags: 'not-array' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'tags must be an array of strings');
  }));

  it('GET /notes?tag= filters by tag', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', tags: ['work'] });
    await request(server, 'POST', '/api/notes', { title: 'B', tags: ['idea'] });
    await request(server, 'POST', '/api/notes', { title: 'C', tags: ['work', 'idea'] });

    const res = await request(server, 'GET', '/api/notes?tag=work');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    assert.ok(res.body.some((n) => n.title === 'A'));
    assert.ok(res.body.some((n) => n.title === 'C'));
  }));

  it('GET /notes?pinned=true returns only pinned', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', pinned: true });
    await request(server, 'POST', '/api/notes', { title: 'B' });
    await request(server, 'POST', '/api/notes', { title: 'C', pinned: true });

    const res = await request(server, 'GET', '/api/notes?pinned=true');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    assert.ok(res.body.every((n) => n.pinned === true));
  }));

  it('GET /notes?pinned=false returns only unpinned', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', pinned: true });
    await request(server, 'POST', '/api/notes', { title: 'B' });

    const res = await request(server, 'GET', '/api/notes?pinned=false');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].title, 'B');
  }));

  it('PUT /notes/:id updates tags and pinned', withServer(async (server) => {
    const create = await request(server, 'POST', '/api/notes', { title: 'A', tags: ['old'], pinned: false });
    const res = await request(server, 'PUT', '/api/notes/' + create.body.id, { tags: ['new', 'work'], pinned: true });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body.tags, ['new', 'work']);
    assert.strictEqual(res.body.pinned, true);
  }));

  it('PUT /notes/:id validates tags type', withServer(async (server) => {
    const create = await request(server, 'POST', '/api/notes', { title: 'A' });
    const res = await request(server, 'PUT', '/api/notes/' + create.body.id, { tags: 'not-array' });
    assert.strictEqual(res.status, 400);
  }));

  it('PUT /notes/:id validates pinned type', withServer(async (server) => {
    const create = await request(server, 'POST', '/api/notes', { title: 'A' });
    const res = await request(server, 'PUT', '/api/notes/' + create.body.id, { pinned: 'yes' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'pinned must be a boolean');
  }));

  it('GET /tags returns tags with counts after creating notes', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', tags: ['work', 'idea'] });
    await request(server, 'POST', '/api/notes', { title: 'B', tags: ['work'] });
    await request(server, 'POST', '/api/notes', { title: 'C', tags: ['idea'] });

    const res = await request(server, 'GET', '/api/tags');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    const byTag = Object.fromEntries(res.body.map((t) => [t.tag, t.count]));
    assert.strictEqual(byTag.work, 2);
    assert.strictEqual(byTag.idea, 2);
  }));

  it('GET /export includes tags and pinned', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', tags: ['work'], pinned: true });
    const res = await request(server, 'GET', '/api/export');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.notes[0].tags[0], 'work');
    assert.strictEqual(res.body.notes[0].pinned, true);
  }));

  it('POST /import preserves tags and pinned', withServer(async (server) => {
    const data = {
      notes: [
        { id: 1, title: 'Imported', tags: ['work', 'urgent'], pinned: true, created_at: Date.now(), updated_at: Date.now() },
      ],
      links: [],
    };
    const res = await request(server, 'POST', '/api/import', data);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.imported, 1);

    const getRes = await request(server, 'GET', '/api/notes/1');
    assert.strictEqual(getRes.status, 200);
    assert.deepStrictEqual(getRes.body.tags, ['work', 'urgent']);
    assert.strictEqual(getRes.body.pinned, true);
  }));

  it('search finds notes by tag', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'Meeting notes', tags: ['work', 'quarterly'] });
    await request(server, 'POST', '/api/notes', { title: 'Shopping list', tags: ['personal'] });

    const res = await request(server, 'GET', '/api/search?q=quarterly');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].title, 'Meeting notes');
  }));
});
