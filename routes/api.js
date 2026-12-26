const express = require('express');
const { store } = require('../db');

const router = express.Router();

// List all notes (with link counts)
router.get('/notes', (_req, res) => {
  res.json(store.listNotes());
});

// Get a single note with its links
router.get('/notes/:id', (req, res) => {
  const note = store.getNote(Number(req.params.id));
  if (!note) return res.status(404).json({ error: 'Note not found' });
  res.json(note);
});

// Create a note
router.post('/notes', (req, res) => {
  const { title, content } = req.body || {};
  const note = store.createNote({ title, content });
  res.status(201).json(note);
});

// Update a note
router.put('/notes/:id', (req, res) => {
  const { title, content } = req.body || {};
  const updated = store.updateNote(Number(req.params.id), { title, content });
  if (!updated) return res.status(404).json({ error: 'Note not found' });
  res.json(updated);
});

// Delete a note (cascades links)
router.delete('/notes/:id', (req, res) => {
  const ok = store.deleteNote(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'Note not found' });
  res.json({ ok: true });
});

// Create a link between two notes
router.post('/links', (req, res) => {
  const { source_id, target_id } = req.body || {};
  try {
    const link = store.createLink(Number(source_id), Number(target_id));
    res.status(201).json(link);
  } catch (err) {
    if (err.message === 'self_link') {
      return res.status(400).json({ error: 'Cannot link a note to itself' });
    }
    if (err.message === 'duplicate') {
      return res.status(409).json({ error: 'Link already exists' });
    }
    throw err;
  }
});

// Delete a link
router.delete('/links', (req, res) => {
  const { source_id, target_id } = req.body || {};
  store.deleteLink(Number(source_id), Number(target_id));
  res.json({ ok: true });
});

// Graph data: nodes + edges
router.get('/graph', (_req, res) => {
  res.json(store.getGraph());
});

// Full-text-ish search
router.get('/search', (req, res) => {
  res.json(store.search(req.query.q || ''));
});

// Export everything as JSON
router.get('/export', (_req, res) => {
  res.json(store.exportAll());
});

// Import JSON
router.post('/import', (req, res) => {
  const result = store.importAll(req.body || {});
  res.json(result);
});

module.exports = router;
