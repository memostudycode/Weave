# Weave

A local-first personal knowledge graph — built from scratch.

Capture notes, link them into a growing network, visualize the connections,
search full-text, and export/import your data. Your notes live in plain JSON
files under `data/` — no lock-in, no account, no server required beyond the
tiny Node process that serves them.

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

- Create, edit, delete notes (auto-saved)
- Link notes bidirectionally; traverse links like a wiki
- Force-directed graph view of your knowledge network
- Full-text search across titles and content
- Export / import everything as JSON
- Local-first: data stored as `data/notes.json` and `data/links.json`

## Tech

- Node.js + Express backend
- Pure-JS JSON store (no native database bindings — runs anywhere)
- Vanilla JS frontend, Canvas graph renderer (no build step, no framework)

## Data shape

`data/notes.json` — `{ id, title, content, created_at, updated_at }`
`data/links.json` — `{ id, source_id, target_id, created_at }`

---

Build something that shapes how you think, and it might shape the world too.
