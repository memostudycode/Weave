# Weave Core Reliability Audit

Repository: `memostudycode/Weave`
Branch: `main`
Audited files: `server.js`, `db.js`, `routes/api.js`, `public/app.js`, `public/graph.js`, `public/style.css`, `public/index.html`

Constraint honored: no architectural migration (kept Express + vanilla JS + JSON storage), no new dependencies, backward-compatible with existing `data/notes.json` / `data/links.json`.

---

## 1. Prioritized list of identified problems

### P0 — Critical (data loss / corruption)

| # | Problem | Location |
|---|---------|----------|
| 1 | **Autosave/write race condition** — a debounced save can write the wrong note's content after the user switches notes, silently losing edits. | `public/app.js` (`saveCurrent`, `debouncedSave`, `selectNote`) |
| 2 | **Non-atomic JSON persistence** — `fs.writeFileSync` overwrites files in place; a crash/power loss mid-write leaves truncated or corrupt JSON that crashes the server on restart. | `db.js` (`writeJSON`, `_persist`) |
| 3 | **Import ID collision** — imported notes keep their `id` and can duplicate an existing note ID; `_ensureIds` never deduplicates, so two notes can share one ID. | `db.js` (`importAll`, `_ensureIds`) |

### P1 — High (data integrity / correctness)

| # | Problem | Location |
|---|---------|----------|
| 4 | **Missing API request validation** — `Number(source_id)`/`Number(target_id)` can be `NaN`, creating garbage links; links to non-existent notes are accepted; note create/update bodies are not validated. | `routes/api.js`, `db.js` (`createLink`) |
| 5 | **Orphaned graph relationships** — links may reference notes that were deleted or never existed; no referential-integrity check on write or import. | `db.js` (`createLink`, `importAll`, `deleteNote`) |
| 6 | **Frontend async request races** — rapid note switching produces out-of-order `selectNote` responses that render stale content; overlapping requests are not deduped/cancelled; async rejections are unhandled and silent. | `public/app.js` (`selectNote`, `saveCurrent`, `deleteCurrent`) |

### P2 — Medium (performance / UX / robustness)

| # | Problem | Location |
|---|---------|----------|
| 7 | **Graph rendering cost** — O(n²) all-pairs repulsion, O(E·N) `nodes.find` per edge every frame, `shadowBlur` every frame, and a full redraw on every `mousemove` even when idle. | `public/graph.js` (`applyForces`, `draw`, `mousemove`) |
| 8 | **No touch interaction on the graph** — pan/zoom/drag are mouse-only; `height: 100vh` can overflow past the mobile URL bar; `prompt()` is blocking/awkward on mobile. | `public/graph.js`, `public/style.css`, `public/index.html` |
| 9 | **Corrupt-JSON crash on startup** — `readJSON` throws on malformed JSON (only `ENOENT` is tolerated), so a single bad write prevents the server from starting. | `db.js` (`readJSON`) |
| 10| **Dead code** — `renderSidebarCounts` calls `window.app.refreshCounts`, which is not defined (guarded by `typeof`, so no crash, but the feature does nothing). | `public/graph.js` |

---

## 2. Root-cause explanations

### 1. Autosave/write race
`selectNote(id)` sets `currentId = id` synchronously, then asynchronously fetches and renders the note. `saveCurrent()` is debounced at 800 ms and reads `els.noteTitle.textContent` / `els.noteContent.value` from the DOM *at fire time*, keyed only by `currentId`.

Trace: user types in Note A → debounced save scheduled → user clicks Note B at 400 ms → `selectNote(B)` sets `currentId = B` and re-renders the DOM with Note B → at 800 ms the pending save fires, writes Note B's (unchanged) DOM state under `currentId === B`. Note A's edits are never persisted. The same class of bug applies when `blur` on the title overlaps a pending input debounce.

### 2. Non-atomic JSON persistence
`writeJSON` calls `fs.writeFileSync(file, JSON.stringify(...))` directly. Node does not guarantee an in-place overwrite is atomic: if the process is killed (crash, `kill -9`, power loss) between truncation and the final write, the file is left partially written / empty. On restart, `readJSON` hits `JSON.parse` on invalid text, the thrown error is not `ENOENT`, so it propagates and crashes the `Store` constructor — the server will not start until the file is manually fixed. Notes and links are written by two separate `writeFileSync` calls, so a crash between them leaves the two files inconsistent.

### 3. Import ID collision
`importAll` does `id: n.id || this._nextId('notes')`. If the imported note carries an `id` that already exists in the local store, the duplicate is appended with no dedup. `_ensureIds` only assigns IDs to records missing them; it never detects or renumbers collisions. `_nextId` computes `max + 1` but `Number(x.id)` on a non-numeric id yields `NaN`, which never exceeds `max`, so ID `1` can be reissued and collide. Links imported with explicit `id`s are not checked against existing link IDs either (`_ensureIds` assigns `this.links.length + 1` to id-less links, which is count-based, not max-based, and can collide).

### 4. Missing API validation
`Number(undefined)` → `NaN`; `Number("abc")` → `NaN`. `store.createLink(NaN, NaN)` passes the self-link check (`NaN === NaN` is `false`), finds no duplicate, and persists a link with `source_id: NaN`, `target_id: NaN`. `createLink` never verifies that `source_id`/`target_id` reference existing notes, so orphan edges are written directly. `POST /notes` and `PUT /notes/:id` accept any JSON shape (including non-strings, arrays, deeply nested objects) with no type or length limits. `POST /import` trusts `req.body.notes` and `req.body.links` are arrays; a non-iterable body crashes the import loop.

### 5. Orphaned relationships
`deleteNote` correctly cascades link removal. But `createLink` and `importAll` write edges without confirming endpoint notes exist. Notes can also be removed by hand-editing `data/notes.json`, leaving dangling links. The graph renderer skips missing endpoints (`if (!a || !b) continue`), so the UI hides the problem while the data stays inconsistent.

### 6. Frontend async races
`selectNote` does not track in-flight requests. Clicking note A then note B quickly: if A's response arrives after B's, `renderEditor(A)` overwrites B's editor with A's content while `currentId` is B. Subsequent saves target the wrong note. Async helpers (`get`, `post`, `put`, `del`) reject on non-ok responses; callers such as `saveCurrent`, `deleteCurrent`, `createNote` do not catch, producing unhandled promise rejections with no user-visible error. `debouncedSave` clears its timer before calling `saveCurrent`, so a failed save has no retry and the change appears lost.

### 7. Graph rendering cost
`applyForces` runs an O(n²) repulsion loop plus, for every edge, two `nodes.find` calls (O(N) each) → O(E·N) per frame. `draw` repeats the same `nodes.find` per edge and invokes `ctx.shadowBlur = 14` on the selected node (shadow blur is one of the more expensive Canvas 2D ops) every frame. The `mousemove` listener recomputes `hoveredId` via `nodeAt` (O(n)) and redraws the full canvas even when the mouse is stationary over empty space. On graphs with several hundred notes this drops below interactive frame rates.

### 8. No touch / mobile issues
Canvas interaction listeners are `mousedown`/`mousemove`/`mouseup`/`wheel` only. Touch devices get no pan, zoom, or node drag. `html, body { height: 100vh }` includes the mobile browser URL bar, so the shell can overflow vertically. `prompt()` for the note title is modal and poorly suited to mobile keyboards.

### 9. Corrupt-JSON startup crash
`readJSON` treats every non-`ENOENT` error as fatal and re-throws. A truncated `notes.json` from issue #2 therefore prevents boot. There is no backup, no last-known-good fallback, and no validation of the parsed shape (it could be a string, number, or object instead of an array).

### 10. Dead code
`window.graph.renderSidebarCounts` invokes `window.app.refreshCounts(nodes.length, edges.length)`, but `window.app` only exposes `selectNote`. The `typeof` guard prevents a throw, so this is latent rather than crashing, but the sidebar count feature is non-functional.

---

## 3. Practical implementation plan

Guiding rules: keep the Express + vanilla-JS + JSON-store architecture; add no npm dependencies (use Node built-ins only: `fs`, `path`, `node:assert`, `node:test`); keep all existing API routes and response shapes; existing JSON files must keep loading unchanged.

### Phase 1 — P0 (data safety), do first

**1a. Fix the autosave race (`public/app.js`)**
- Add a per-edit "generation" token. `debouncedSave` captures `currentId` and a snapshot of the note's current title/content *at call time*; when the timer fires, it aborts if `currentId` changed or if the DOM content no longer matches the snapshot (the user already switched away).
- Track in-flight save promise; if a new save is requested while one is pending for the same note, chain after it rather than issuing overlapping writes.
- Wrap `saveCurrent`/`deleteCurrent`/`createNote` in `try/catch` and surface errors to the user (a small toast/error element, or `alert` as a fallback) instead of unhandled rejections.

**1b. Atomic, crash-safe persistence (`db.js`)**
- Replace `writeJSON` with a write-to-temp-then-rename pattern: write `<file>.tmp.<pid>`, `fs.renameSync` over the target. On POSIX `rename` is atomic; on Windows it is atomic for same-volume files. This prevents torn writes.
- Keep writing both files but order them: write links first, then notes (or vice versa) — pick one consistent order and document it, since full cross-file atomicity isn't possible without a transaction layer (out of scope).
- Add `fs.mkdirSync(DATA_DIR, { recursive: true })` before each write (defensive; already done at load).

**1c. Import ID dedup and renumbering (`db.js`)**
- In `importAll`, maintain a `Map<oldId, newId>`. For each imported note: if `n.id` already exists in `this.notes`, assign a fresh `_nextId('notes')` and record the mapping; otherwise keep `n.id` and update `_nextId` high-water mark.
- Remap imported link `source_id`/`target_id` through the map before inserting, so relationships still point to the right (possibly renumbered) notes. Skip links whose endpoints cannot be resolved after remapping, and report how many were skipped in the return value.
- Call `_nextId`-style high-water maintenance after notes so subsequent creates never collide.

**1d. Startup resilience (`db.js`)**
- `readJSON`: on `JSON.parse` failure, attempt recovery: if a `.bak` sidecar exists, load it; otherwise log a warning and return the default empty array instead of throwing, so the server boots with empty data rather than not at all.
- After load, validate that `notes` and `links` are arrays; if not, reset to `[]` and persist the corrected shape.

### Phase 2 — P1 (correctness)

**2a. API validation layer (`routes/api.js`)**
- Add a small shared validator (no dependency): `isFiniteId(v)` → `Number.isFinite(Number(v)) && String(Number(v)) === String(v)` (accepts numeric strings from query/body, rejects `NaN`, `null`, objects).
- `POST /notes`: require `title` and `content` to be strings (default missing/empty to `'Untitled'` / `''`); cap length (e.g. title 200, content 100_000) and return 400 with `{ error }` on violation.
- `PUT /notes/:id`: same field validation; 404 if note missing.
- `POST /links`: require finite `source_id` and `target_id`; verify both notes exist via `store.getNote`; 400 if either missing, 409 on self-link/duplicate as before.
- `DELETE /links`: validate finite ids; return 404 if the link did not exist.
- `POST /import`: require `notes` and `links` to be arrays; validate each note/link shape before handing to `store.importAll`; 400 on malformed body.
- Keep all existing status codes and response shapes for valid requests (backward compatible).

**2b. Referential integrity (`db.js`)**
- `createLink`: reject (throw `missing_note`) if either endpoint note does not exist.
- `importAll`: skip links whose endpoints don't exist after ID remapping; count them separately.
- Add optional `store.repair()` that removes links referencing non-existent notes; expose a `POST /repair` (or run on startup) to heal hand-edited files.

**2c. Frontend request ordering (`public/app.js`)**
- `selectNote`: cancel/ignore stale responses. Keep a `selectSeq` counter incremented on each call; when a fetch resolves, only render if its seq equals the current `selectSeq`.
- Debounce already handles overlapping saves; add the generation-token check from 1a.
- Add a tiny `setError(msg)` / `clearError()` UI (a small message bar) and call it from catch blocks.

### Phase 3 — P2 (performance / UX)

**3a. Graph rendering (`public/graph.js`)**
- Build a `Map<id, node>` once in `setData` and reuse it in `applyForces` and `draw` instead of `nodes.find` per edge (O(1) lookups → O(N + E) per frame).
- Cap the repulsion loop: skip pairs farther than a threshold (e.g. only repel within ~250 px) or subdivide; simplest safe change: only compute repulsion for node pairs within a distance cutoff.
- Redraw only when state changes: track `dirty` flag; `mousemove` without pan/drag updates `hoveredId` and redraws only if hovered node changed.
- Make `shadowBlur` conditional (only when selected and only on that node's draw call, already mostly the case — keep but confirm no per-frame blur on non-selected nodes).

**3b. Touch & responsive (`public/graph.js`, `public/style.css`, `public/index.html`)**
- Add `touchstart`/`touchmove`/`touchend` handlers mirroring pan/drag (with `e.preventDefault()` to stop scrolling while interacting with the graph).
- Add `touch-action: none` on `#graph-wrap` via CSS.
- Replace `height: 100vh` with `height: 100dvh` where supported, fall back to `100vh` (CSS `dvh` excludes mobile URL bar).
- Keep `prompt()` but note it as a known mobile UX limitation (out of scope to replace with a modal in this phase).

**3c. Remove dead code**
- Delete `renderSidebarCounts` and its call, or implement `window.app.refreshCounts`. Simplest: remove the call from `graph.js`.

### Phase 4 — Verification (tests)

See section 4.

---

## 4. Tests needed to verify the fixes

Use Node built-in `node:test` + `node:assert` (available in Node 18+, no npm install). Create `test/` with these files:

### `test/store.test.js` — persistence & data integrity (P0/P1)
- `createNote` / `updateNote` / `deleteNote` round-trip returns correct fields and timestamps.
- `deleteNote` cascades: links touching the deleted note are removed; `getGraph` edges reflect removal.
- `createLink` rejects self-link and duplicate; accepts valid new links.
- `createLink` rejects links to non-existent note IDs (after validation added).
- **Import ID collision**: seed store with note id `5`; import a note with `id: 5`; assert resulting store has exactly two notes with distinct IDs and the imported one was renumbered.
- **Import relationship remapping**: import notes + a link referencing their original IDs; assert the stored link uses the remapped IDs and endpoints exist.
- **Atomic write**: simulate a crash by writing a truncated `notes.json` then starting Store; assert server boots with empty data (or recovers from `.bak`) rather than throwing.
- **Repair**: insert an orphan link, call `store.repair()`, assert orphan removed.

### `test/api.test.js` — HTTP validation (P1)
Use `supertest`-like approach with the built-in `http` module (no extra dep) by requiring `server.js` after setting `PORT=0`, or export `app` from `server.js` for testing. For simplicity, test `routes/api.js` router directly with `http.createServer(router)`.
- `POST /notes` with missing/invalid body → 400.
- `POST /notes` with valid body → 201 and shape `{id, title, content, created_at, updated_at}`.
- `POST /links` with `NaN` ids → 400.
- `POST /links` to non-existent note → 400.
- `POST /links` duplicate → 409; self-link → 400.
- `GET /notes/:missing` → 404.
- `POST /import` with non-array `notes` → 400.
- `GET /export` returns `{ exported_at, notes, links }`.

### `test/app.test.js` — pure frontend logic (P1)
`escapeHtml` unit tests (special characters). Debounce timing can be tested with fake timers (`sinon` would be a dep; instead test the logic by extracting `debouncedSave`'s decision: same-generation check aborts when `currentId` differs — testable by importing the module? The module is IIFE-wrapped and not exportable without refactor. Recommend a minimal refactor: export `escapeHtml` and the generation-check helper for testability, keeping IIFE for runtime.)

### `test/graph.test.js` — rendering logic (P2)
- `setData` builds the node-id map and `applyForces`/`draw` do not throw with zero nodes, one node, or edges referencing missing nodes (edges skipped).
- `focusNode` with unknown id is a no-op (no throw).

### CI / run command
Add to `package.json`:
```json
"scripts": {
  "start": "node server.js",
  "test": "node --test test/"
}
```
(`node --test` requires Node ≥18; the environment runs Node 24.)

### Manual / regression checklist
- Open two notes, type in one, switch quickly to the other, confirm the first note's edits are persisted (P0 #1).
- Kill the server mid-edit (or manually truncate `data/notes.json`), restart, confirm it boots and does not lose valid data (P0 #2).
- Import an export file twice; confirm no duplicate note IDs and all links resolve (P0 #3).
- POST a link with `source_id=abc`; confirm 400, no garbage row in `data/links.json` (P1 #4).
- Create notes A and B, link A→B, delete B, confirm the edge is gone from `/graph` (P1 #5).
- Graph with 100+ notes remains interactive (frame rate) (P2 #7).
- Open on a mobile viewport / touch device: graph pans and zooms via touch (P2 #8).

---

## Status
Audit complete. No code changes made yet in this pass. Recommended next step: implement Phase 1 (P0) fixes, then run `npm test`, then proceed to Phases 2–3.
