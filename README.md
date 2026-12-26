# Weave

A local-first personal knowledge graph — built from scratch.

Capture notes, link them into a growing network, visualize the connections,
search full-text, tag and pin notes, and export/import your data. Your notes
live in plain JSON files under `data/` — no lock-in, no account, no server
required beyond the tiny Node process that serves them.

## Why

Tools shape thought. When ideas are isolated they fade; when they're connected
they compound. Weave is a small, dependency-light space to weave your notes
into a graph you can actually see and walk through — a personal "second brain"
that you fully own.

## Run

```bash
npm install
npm start
# open http://localhost:3000
```

## Features

- Create, edit, delete notes (auto-saved with race-condition protection)
- Link notes bidirectionally; traverse links like a wiki
- **Tags** — multiple tags per note, tag filtering, tag cloud with counts
- **Pinned notes** — pin important notes to keep them at the top of your list
- **Recently updated** — notes are always sorted by most recently updated
- **Improved search** — searches titles, content, and tags together
- Force-directed graph view of your knowledge network
- Full-text search across titles, content, and tags
- Export / import everything as JSON (backward compatible with v1 exports)
- Local-first: data stored as `data/notes.json` and `data/links.json`

## Tech

- Node.js + Express backend
- Pure-JS JSON store (no native database bindings — runs anywhere)
- Vanilla JS frontend, Canvas graph renderer (no build step, no framework)

## Data shape

`data/notes.json` — `{ id, title, content, tags, pinned, created_at, updated_at }`
`data/links.json` — `{ id, source_id, target_id, created_at }`

Existing v1 exports (without `tags` or `pinned`) are automatically migrated on
load: missing `tags` becomes `[]`, missing `pinned` becomes `false`.

## Tests

```bash
npm test
```

Runs the Node built-in test suite against the store layer and HTTP API.

---

Build something that shapes how you think, and it might shape the world too.
