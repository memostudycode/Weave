# Changelog

All notable changes to Weave are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-26

### Added

- Local-first personal knowledge graph with plain JSON storage
- Create, edit, delete notes with auto-save (race-condition protected)
- Bidirectional links with cascade delete on note removal
- Force-directed graph view of your knowledge network
- Full-text search across titles, content, and tags
- Export / import everything as JSON (backward compatible with v1 exports)

### Knowledge Management (2.0)

- Multiple tags per note with tag cloud and counts
- Tag filtering in sidebar and graph view
- Pinned notes (sort to top, toggle filter)
- Notes sorted by most recently updated

### Graph Engine (2.0)

- Graph search with node highlight and non-match dimming
- Tag-based graph filtering
- Relationship highlighting (selected node edges in teal)
- Zoom-to-fit and relayout controls
- Multi-select (Shift+click)
- Touch interactions: pan, drag, pinch-to-zoom
- Spatial-grid repulsion (O(n) instead of O(n²))
- Viewport culling and dirty-flag redraw throttling

### Reliability

- Atomic write-to-temp-then-rename persistence (no torn writes)
- Corrupt-JSON recovery with .bak fallback and .corrupt sidecar
- Import ID deduplication and link reference remapping
- Referential integrity: orphan links rejected, `/repair` endpoint
- API input validation with consistent 400/404/409 JSON errors
- Centralized error handler and async handler wrapper

### Tech

- Node.js + Express, pure-JS JSON store (no native bindings)
- Vanilla JS frontend, Canvas renderer (no build step, no framework)
- 82 tests across 10 suites (Node built-in `node:test`)

### Data Shape

- `data/notes.json`: `{ id, title, content, tags, pinned, created_at, updated_at }`
- `data/links.json`: `{ id, source_id, target_id, created_at }`
- V1 exports (without tags/pinned) auto-migrate on load

## [Unreleased]

### Planned

- LICENSE file (pending owner confirmation)
- Screenshots in README
- Frontend UI tests
- `CONTRIBUTING.md` additions
