# Contributing to Weave

Thank you for considering a contribution to Weave! This project is a
local-first personal knowledge graph built with Node.js, Express, and vanilla
JavaScript. No build step, no framework, no native database bindings.

## How to Contribute

### 1. Fork and Clone

```bash
git clone https://github.com/memostudycode/Weave.git
cd Weave
npm install
```

### 2. Run the Application

```bash
npm start
# open http://localhost:3000
```

### 3. Run the Test Suite

```bash
npm test
```

All 82 tests across 10 suites should pass. Add tests for any new feature or
bug fix before submitting a pull request.

### 4. Make Your Changes

- Follow the existing code style (2-space indentation, semicolons, single
  quotes where consistent with the file).
- Do not introduce new runtime dependencies unless absolutely necessary.
- Preserve the local-first JSON storage architecture.
- Keep the frontend as vanilla JavaScript (no React, Vue, or other frameworks).
- Update `README.md` and `CHANGELOG.md` if your change affects user-facing
  behavior.

### 5. Test Your Changes

- Run `npm test` to verify nothing is broken.
- Test manually in the browser: create notes, add tags, link notes, open the
  graph, search, export/import.

### 6. Submit a Pull Request

- Describe what you changed and why.
- Reference any related issues.
- Ensure all tests pass.

## Project Structure

```
server.js           # Express server + SPA fallback
db.js               # Pure-JS JSON store (notes + links)
routes/api.js       # REST API: notes, links, graph, search, tags, export/import
public/
  index.html        # Shell: sidebar + editor + graph canvas
  style.css         # Dark, responsive design
  graph.js          # Force-directed Canvas graph renderer
  app.js            # Frontend logic wiring the API to the UI
test/               # Node built-in test suite (node:test)
data/               # Local JSON data (gitignored)
```

## Design Principles

- **Local-first**: Your data lives in `data/notes.json` and `data/links.json`
  on your machine. No cloud, no account, no lock-in.
- **No build step**: Vanilla JavaScript, HTML, and CSS. Edit and refresh.
- **No native dependencies**: Pure-JS storage so it runs anywhere Node runs.
- **Correctness and stability**: Prefer atomic writes, input validation, and
  graceful error handling over feature velocity.

## License

Licensed under the Apache License, Version 2.0.
