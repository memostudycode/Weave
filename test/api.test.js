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

describe('API routes', () => {
  beforeEach(() => {
    store.reset();
  });

  it('GET /notes returns list', withServer(async (server) => {
    const res = await request(server, 'GET', '/api/notes');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(Array.isArray(res.body), true);
    assert.strictEqual(res.body.length, 0);
  }));

  it('POST /notes creates and returns 201', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/notes', { title: 'New', content: 'Body' });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.title, 'New');
    assert.strictEqual(res.body.content, 'Body');
    assert.strictEqual(typeof res.body.id, 'number');
  }));

  it('POST /notes validates field types', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/notes', { title: 123, content: 'Body' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'title must be a string');

    const res2 = await request(server, 'POST', '/api/notes', { title: 'T', content: true });
    assert.strictEqual(res2.status, 400);
    assert.strictEqual(res2.body.error, 'content must be a string');
  }));

  it('GET /notes/:id returns 404 for missing', withServer(async (server) => {
    const res = await request(server, 'GET', '/api/notes/99999');
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error, 'Note not found');
  }));

  it('GET /notes/:id validates id param', withServer(async (server) => {
    const res = await request(server, 'GET', '/api/notes/abc');
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'invalid note id');
  }));

  it('POST /links creates link and returns 201', withServer(async (server) => {
    const aRes = await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const bRes = await request(server, 'POST', '/api/notes', { title: 'B', content: '' });
    const res = await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.source_id, aRes.body.id);
    assert.strictEqual(res.body.target_id, bRes.body.id);
  }));

  it('POST /links rejects invalid ids', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/links', { source_id: 'abc', target_id: 1 });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'source_id and target_id must be valid note ids');
  }));

  it('POST /links rejects self-link and missing note', withServer(async (server) => {
    const aRes = await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const self = await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: aRes.body.id });
    assert.strictEqual(self.status, 400);
    assert.strictEqual(self.body.error, 'Cannot link a note to itself');

    const missing = await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: 99999 });
    assert.strictEqual(missing.status, 400);
    assert.strictEqual(missing.body.error, 'One or both notes do not exist');
  }));

  it('POST /links rejects duplicate', withServer(async (server) => {
    const aRes = await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const bRes = await request(server, 'POST', '/api/notes', { title: 'B', content: '' });
    await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    const res = await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.error, 'Link already exists');
  }));

  it('DELETE /links returns 404 for missing link', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    await request(server, 'POST', '/api/notes', { title: 'B', content: '' });
    const res = await request(server, 'DELETE', '/api/links', { source_id: 1, target_id: 2 });
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error, 'Link not found');
  }));

  it('DELETE /links removes existing link', withServer(async (server) => {
    const aRes = await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const bRes = await request(server, 'POST', '/api/notes', { title: 'B', content: '' });
    await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    const res = await request(server, 'DELETE', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);
  }));

  it('POST /import validates array fields', withServer(async (server) => {
    const res = await request(server, 'POST', '/api/import', { notes: 'not array', links: [] });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error, 'import body must contain notes and links arrays');
  }));

  it('GET /export returns all data', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'X', content: 'Y' });
    const res = await request(server, 'GET', '/api/export');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(Array.isArray(res.body.notes), true);
    assert.strictEqual(Array.isArray(res.body.links), true);
    assert.strictEqual(res.body.notes.length, 1);
  }));

  it('POST /repair returns counts', withServer(async (server) => {
    await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const res = await request(server, 'POST', '/api/repair');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.notes, 1);
    assert.strictEqual(typeof res.body.links, 'number');
  }));

  it('PUT /notes/:id updates and validates', withServer(async (server) => {
    const create = await request(server, 'POST', '/api/notes', { title: 'Old', content: 'Content' });
    const res = await request(server, 'PUT', '/api/notes/' + create.body.id, { title: 'New', content: 'Updated' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.title, 'New');
    assert.strictEqual(res.body.content, 'Updated');

    const bad = await request(server, 'PUT', '/api/notes/' + create.body.id, { title: 42 });
    assert.strictEqual(bad.status, 400);
  }));

  it('DELETE /notes/:id cascades links', withServer(async (server) => {
    const aRes = await request(server, 'POST', '/api/notes', { title: 'A', content: '' });
    const bRes = await request(server, 'POST', '/api/notes', { title: 'B', content: '' });
    await request(server, 'POST', '/api/links', { source_id: aRes.body.id, target_id: bRes.body.id });
    const del = await request(server, 'DELETE', '/api/notes/' + aRes.body.id);
    assert.strictEqual(del.status, 200);
    const graph = await request(server, 'GET', '/api/graph');
    assert.strictEqual(graph.body.edges.length, 0);
    assert.strictEqual(graph.body.nodes.length, 1);
  }));
});
