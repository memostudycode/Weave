# Weave

A local-first personal knowledge graph — built from scratch.

Capture notes, link them into a growing network, visualize the connections,
tag and pin notes, and export/import your data. Your notes live in plain JSON
files under `data/` — no lock-in, no account, no server required beyond the
tiny Node process that serves them.

## Product Vision

<p align="center">
  <img src="docs/images/weave-product-vision.png" alt="Weave — Product Vision" width="100%">
</p>

*Capture ideas. Connect knowledge. Own your data.*

## Project Overview

Weave is a small, dependency-light space to weave your notes into a graph you
can actually see and walk through — a personal "second brain" that you fully
own. Tools shape thought: when ideas are isolated they fade; when they're
connected they compound.

The application consists of:

- **Sidebar** — search, tag cloud with counts, all notes list, export/import
- **Editor** — note title, content, tags panel, connections (outgoing/incoming)
- **Graph** — force-directed canvas visualization with search, tag filtering,
  zoom-to-fit, and touch interactions

## Features

- Create, edit, delete notes (auto-saved with race-condition protection)
- Link notes bidirectionally; traverse links like a wiki
- **Tags** — multiple tags per note, tag filtering, tag cloud with counts
- **Pinned notes** — pin important notes to keep them at the top of your list
- **Recently updated** — notes are always sorted by most recently updated
- **Improved search** — searches titles, content, and tags together
- Force-directed graph view of your knowledge network
- Graph search with node highlight and non-match dimming
- Tag-based graph filtering
- Relationship highlighting (selected node edges in teal)
- Zoom-to-fit and relayout controls
- Multi-select (Shift+click)
- Touch interactions: pan, drag, pinch-to-zoom
- Export / import everything as JSON (backward compatible with v1 exports)
- Local-first: data stored as `data/notes.json` and `data/links.json`

## Installation and Startup

```bash
# Clone the repository
git clone https://github.com/memostudycode/Weave.git
cd Weave

# Install dependencies
npm install

# Start the server
npm start

# Open in your browser
# http://localhost:3000
```

### Requirements

- Node.js >= 18 (tested on Node 24)
- npm >= 11

No build step, no framework, no native database bindings. The server runs
anywhere Node runs.

## Data Storage

Your data is stored locally as plain JSON files:

- `data/notes.json` — `{ id, title, content, tags, pinned, created_at, updated_at }`
- `data/links.json` — `{ id, source_id, target_id, created_at }`

These files are created automatically on first run. They are gitignored so
your personal notes are never committed to the repository.

Existing v1 exports (without `tags` or `pinned`) are automatically migrated on
load: missing `tags` becomes `[]`, missing `pinned` becomes `false`.

## Import / Export

### Export

Click **Export JSON** in the sidebar to download a snapshot of all your notes
and links as a JSON file. The export includes:

- All notes with titles, content, tags, pinned status, and timestamps
- All links between notes
- An `exported_at` timestamp

### Import

Click **Import JSON** in the sidebar and select a previously exported file.
Import handles:

- ID collisions: imported notes with duplicate IDs are renumbered
- Link remapping: relationships are re-pointed to the correct (possibly renumbered) notes
- Orphan/self links: skipped with a count reported in the import result

## Screenshots

![Weave sidebar — search, tags, and notes list](docs/screenshots/sidebar.png)

![Weave editor — note editing with tags and connections panel](docs/screenshots/editor.png)

![Weave graph — force-directed visualization with search and filtering](docs/screenshots/graph.png)

*Screenshot placeholders. Contributions welcome — see CONTRIBUTING.md.*

## Tech

- Node.js + Express backend
- Pure-JS JSON store (no native database bindings — runs anywhere)
- Vanilla JS frontend, Canvas graph renderer (no build step, no framework)

## Tests

```bash
npm test
```

Runs the Node built-in test suite against the store layer and HTTP API:
82 tests across 10 suites, all passing.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on how to contribute.

---

Build something that shapes how you think, and it might shape the world too.
