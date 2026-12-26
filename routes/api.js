const express = require('express');
const { store } = require('../db');

const router = express.Router();

/* ---------- validation helpers ---------- */

function isValidId(v) {
  return v !== undefined && v !== null && Number.isFinite(Number(v)) && String(Number(v)) === String(v);
}

function isString(v) {
  return typeof v === 'string';
}

function isStringArray(v) {
  return Array.isArray(v) && v.every((t) => typeof t === 'string');
}

function isBoolean(v) {
  return typeof v === 'boolean';
}

/* Wrap async route handlers so rejections flow to Express error middleware. */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

/* Centralized error handler -> consistent JSON errors. */
router.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.statusCode || 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

/* ---------- routes ---------- */

router.get('/notes', asyncHandler(async (req, res) => {
  const tag = req.query.tag || undefined;
  const pinned = req.query.pinned === 'true' ? true : req.query.pinned === 'false' ? false : undefined;
  res.json(store.listNotes({ tag, pinned }));
}));

router.get('/notes/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'invalid note id' });
  }
  const note = store.getNote(Number(req.params.id));
  if (!note) return res.status(404).json({ error: 'Note not found' });
  res.json(note);
}));

router.post('/notes', asyncHandler(async (req, res) => {
  const { title, content, tags, pinned } = req.body || {};
  if (title !== undefined && !isString(title)) {
    return res.status(400).json({ error: 'title must be a string' });
  }
  if (content !== undefined && !isString(content)) {
    return res.status(400).json({ error: 'content must be a string' });
  }
  if (tags !== undefined && !isStringArray(tags)) {
    return res.status(400).json({ error: 'tags must be an array of strings' });
  }
  if (pinned !== undefined && !isBoolean(pinned)) {
    return res.status(400).json({ error: 'pinned must be a boolean' });
  }
  const note = store.createNote({
    title: isString(title) ? title : 'Untitled',
    content: isString(content) ? content : '',
    tags: isStringArray(tags) ? tags : [],
    pinned: isBoolean(pinned) ? pinned : false,
  });
  res.status(201).json(note);
}));

router.put('/notes/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'invalid note id' });
  }
  const { title, content, tags, pinned } = req.body || {};
  if (title !== undefined && !isString(title)) {
    return res.status(400).json({ error: 'title must be a string' });
  }
  if (content !== undefined && !isString(content)) {
    return res.status(400).json({ error: 'content must be a string' });
  }
  if (tags !== undefined && !isStringArray(tags)) {
    return res.status(400).json({ error: 'tags must be an array of strings' });
  }
  if (pinned !== undefined && !isBoolean(pinned)) {
    return res.status(400).json({ error: 'pinned must be a boolean' });
  }
  const updated = store.updateNote(Number(req.params.id), { title, content, tags, pinned });
  if (!updated) return res.status(404).json({ error: 'Note not found' });
  res.json(updated);
}));

router.delete('/notes/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'invalid note id' });
  }
  const ok = store.deleteNote(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'Note not found' });
  res.json({ ok: true });
}));

router.post('/links', asyncHandler(async (req, res) => {
  const { source_id, target_id } = req.body || {};
  if (!isValidId(source_id) || !isValidId(target_id)) {
    return res.status(400).json({ error: 'source_id and target_id must be valid note ids' });
  }
  const src = Number(source_id);
  const tgt = Number(target_id);
  try {
    const link = store.createLink(src, tgt);
    res.status(201).json(link);
  } catch (err) {
    if (err.message === 'self_link') return res.status(400).json({ error: 'Cannot link a note to itself' });
    if (err.message === 'duplicate') return res.status(409).json({ error: 'Link already exists' });
    if (err.message === 'invalid_id') return res.status(400).json({ error: 'invalid note id' });
    if (err.message === 'missing_note') return res.status(400).json({ error: 'One or both notes do not exist' });
    throw err;
  }
}));

router.delete('/links', asyncHandler(async (req, res) => {
  const { source_id, target_id } = req.body || {};
  if (!isValidId(source_id) || !isValidId(target_id)) {
    return res.status(400).json({ error: 'source_id and target_id must be valid note ids' });
  }
  const ok = store.deleteLink(Number(source_id), Number(target_id));
  if (!ok) return res.status(404).json({ error: 'Link not found' });
  res.json({ ok: true });
}));

router.get('/graph', (_req, res) => {
  res.json(store.getGraph());
});

router.get('/search', (_req, res) => {
  res.json(store.search(_req.query.q || ''));
});

router.get('/tags', (_req, res) => {
  res.json(store.getTags());
});

router.get('/export', (_req, res) => {
  res.json(store.exportAll());
});

router.post('/import', asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (!Array.isArray(body.notes) || !Array.isArray(body.links)) {
    return res.status(400).json({ error: 'import body must contain notes and links arrays' });
  }
  const result = store.importAll(body);
  res.json(result);
}));

router.post('/repair', asyncHandler(async (_req, res) => {
  const result = store.repair();
  res.json(result);
}));

module.exports = router;
