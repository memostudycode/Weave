/* ---------- Weave app ---------- */
(function () {
  const API = '/api';

  // DOM
  const els = {
    search: document.getElementById('search'),
    searchClear: document.getElementById('search-clear'),
    searchResults: document.getElementById('search-results'),
    notesList: document.getElementById('notes-list'),
    newNote: document.getElementById('new-note'),
    noteTitle: document.getElementById('note-title'),
    noteContent: document.getElementById('note-content'),
    noteMeta: document.getElementById('note-meta'),
    btnSave: document.getElementById('btn-save-note'),
    btnDelete: document.getElementById('btn-delete-note'),
    saveStatus: document.getElementById('save-status'),
    outgoing: document.getElementById('outgoing-links'),
    incoming: document.getElementById('incoming-links'),
    btnAddLink: document.getElementById('btn-add-link'),
    graphEmpty: document.getElementById('graph-empty'),
    btnExport: document.getElementById('btn-export'),
    btnImport: document.getElementById('btn-import'),
    fileImport: document.getElementById('file-import'),
  };

  let notes = [];
  let currentId = null;

  // Autosave state
  let saveTimer = null;
  let saveGeneration = 0;
  let saveInFlight = null;      // promise of the current in-flight save
  let pendingSnapshot = null;   // { id, title, content, generation }
  let searchTimer = null;

  // ---------- API helpers ----------
  async function get(path) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error(`GET ${path} failed`);
    return res.json();
  }
  async function post(path, body) {
    const res = await fetch(API + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `POST ${path} failed`);
    }
    return res.json();
  }
  async function put(path, body) {
    const res = await fetch(API + path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `PUT ${path} failed`);
    }
    return res.json();
  }
  async function del(path, body) {
    const res = await fetch(API + path, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `DELETE ${path} failed`);
    }
    return res.json();
  }

  // ---------- save-status UI ----------
  function setSavingState() {
    if (els.saveStatus) {
      els.saveStatus.textContent = 'Saving…';
      els.saveStatus.className = 'save-status saving';
    }
    if (els.btnSave) els.btnSave.disabled = true;
  }
  function setSavedState() {
    if (els.saveStatus) {
      els.saveStatus.textContent = 'Saved';
      els.saveStatus.className = 'save-status saved';
    }
    if (els.btnSave) els.btnSave.disabled = false;
    setTimeout(() => {
      if (els.saveStatus && els.saveStatus.className === 'save-status saved') {
        els.saveStatus.textContent = '';
        els.saveStatus.className = 'save-status';
      }
    }, 1500);
  }
  function setFailedState(msg) {
    if (els.saveStatus) {
      els.saveStatus.textContent = 'Save failed: ' + escapeHtml(String(msg || ''));
      els.saveStatus.className = 'save-status failed';
    }
    if (els.btnSave) els.btnSave.disabled = false;
  }
  function clearStatus() {
    if (els.saveStatus) {
      els.saveStatus.textContent = '';
      els.saveStatus.className = 'save-status';
    }
    if (els.btnSave) els.btnSave.disabled = false;
  }

  // ---------- init ----------
  async function init() {
    try {
      notes = await get('/notes');
    } catch (e) {
      console.error(e);
      notes = [];
    }
    renderNotesList();
    renderSearch();
    try {
      window.graph.setData(await get('/graph'));
    } catch (e) {
      console.error(e);
    }
    if (notes.length) selectNote(notes[0].id);
    bindEvents();
    window.addEventListener('beforeunload', () => {
      try { window.graph && window.graph.stop && window.graph.stop(); } catch (_) {}
    });
  }

  // ---------- rendering ----------
  function formatDate(ts) {
    if (!ts) return '';
    const d = new Date(Number(ts));
    return d.toLocaleString(undefined, { date: 'short', time: 'short' });
  }

  function renderNotesList() {
    const list = els.notesList;
    list.innerHTML = '';
    const tpl = document.getElementById('note-item-tpl');
    for (const n of notes) {
      const item = tpl.content.cloneNode(true).firstElementChild;
      item.dataset.id = n.id;
      item.querySelector('.note-item-title').textContent = n.title;
      item.querySelector('.note-item-preview').textContent = n.content.slice(0, 90);
      if (currentId === n.id) item.classList.add('selected');
      item.addEventListener('click', () => selectNote(n.id));
      list.appendChild(item);
    }
  }

  function setSelectedItem(id) {
    for (const item of els.notesList.querySelectorAll('.note-item')) {
      item.classList.toggle('selected', Number(item.dataset.id) === id);
    }
  }

  // Flush any pending save for the current note before switching away.
  async function flushPendingSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (pendingSnapshot && pendingSnapshot.id === currentId && pendingSnapshot.generation === saveGeneration) {
      await doSave(pendingSnapshot);
      pendingSnapshot = null;
    }
    if (saveInFlight) {
      await saveInFlight;
    }
  }

  async function selectNote(id) {
    await flushPendingSave();

    currentId = id;
    saveGeneration = 0;
    pendingSnapshot = null;
    setSelectedItem(id);
    clearStatus();

    try {
      const note = await get(`/notes/${id}`);
      renderEditor(note);
      window.graph.select(id);
      window.graph.focusNode(id);
    } catch (e) {
      setFailedState(e.message);
      console.error(e);
    }
  }

  function renderEditor(note) {
    els.noteTitle.textContent = note.title || 'Untitled';
    els.noteContent.value = note.content || '';
    els.noteMeta.innerHTML = `
      <span>Created ${formatDate(note.created_at)}</span>
      <span>&middot; Updated ${formatDate(note.updated_at)}</span>
      <span>&middot; ${note.out_links || 0} out &middot; ${note.in_links || 0} in</span>
    `;
    renderLinks(note.outgoing || [], note.incoming || []);
    if (els.graphEmpty) els.graphEmpty.style.display = 'none';
  }

  function renderLinks(outgoing, incoming) {
    els.outgoing.innerHTML = '';
    els.incoming.innerHTML = '';
    if (outgoing.length) {
      for (const l of outgoing) {
        els.outgoing.appendChild(linkRow('&rarr;', l));
      }
    } else {
      els.outgoing.innerHTML = '<div class="link-empty">No outgoing links</div>';
    }
    if (incoming.length) {
      for (const l of incoming) {
        els.incoming.appendChild(linkRow('&larr;', l));
      }
    } else {
      els.incoming.innerHTML = '<div class="link-empty">No incoming links</div>';
    }
  }

  function linkRow(dir, link) {
    const div = document.createElement('div');
    div.className = 'link-row';
    div.innerHTML = `<span class="dir">${dir}</span>${escapeHtml(link.title)}`;
    div.addEventListener('click', (e) => {
      e.stopPropagation();
      selectNote(link.id);
    });
    return div;
  }

  function escapeHtml(t) {
    return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- autosave core ----------
  // Captures a snapshot of the current editor state at call time so a late
  // firing timer cannot overwrite a different note's content.
  function captureSnapshot() {
    if (currentId === null) return null;
    return {
      id: currentId,
      title: els.noteTitle.textContent.trim() || 'Untitled',
      content: els.noteContent.value,
      generation: saveGeneration,
    };
  }

  async function doSave(snapshot) {
    if (!snapshot) return;
    // Abort if the user has since switched notes or triggered a newer edit.
    if (snapshot.id !== currentId || snapshot.generation !== saveGeneration) return;

    // Serialize writes: wait for any in-flight save for the same note.
    if (saveInFlight) {
      try { await saveInFlight; } catch (_) {}
      // Re-check validity after waiting.
      if (snapshot.id !== currentId || snapshot.generation !== saveGeneration) return;
    }

    setSavingState();
    try {
      saveInFlight = put(`/notes/${snapshot.id}`, {
        title: snapshot.title,
        content: snapshot.content,
      });
      const updated = await saveInFlight;
      saveInFlight = null;

      // Sync local list.
      const idx = notes.findIndex((n) => n.id === currentId);
      if (idx !== -1) {
        notes[idx] = { ...notes[idx], title: updated.title, content: updated.content, updated_at: updated.updated_at };
      }
      renderNotesList();
      renderEditor(updated);
      setSavedState();
    } catch (e) {
      saveInFlight = null;
      setFailedState(e.message);
      console.error(e);
    } finally {
      if (saveInFlight === null) {
        setSavingState = setSavingState; // no-op guard
      }
    }
  }

  function debouncedSave() {
    if (currentId === null) return;
    const snapshot = captureSnapshot();
    if (!snapshot) return;
    saveGeneration = snapshot.generation;
    pendingSnapshot = snapshot;

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      doSave(pendingSnapshot);
    }, 800);
  }

  async function saveCurrent() {
    if (currentId === null) return;
    clearTimeout(saveTimer);
    const snapshot = captureSnapshot();
    if (!snapshot) return;
    saveGeneration = snapshot.generation;
    pendingSnapshot = null;
    await doSave(snapshot);
  }

  // ---------- actions ----------
  async function createNote() {
    const title = prompt('Note title:', 'Untitled') || 'Untitled';
    try {
      const note = await post('/notes', { title, content: '' });
      notes.push(note);
      renderNotesList();
      selectNote(note.id);
    } catch (e) {
      setFailedState(e.message);
      console.error(e);
    }
  }

  async function deleteCurrent() {
    if (currentId === null) return;
    if (!confirm('Delete this note and its connections?')) return;
    try {
      await flushPendingSave();
      await del(`/notes/${currentId}`);
      notes = notes.filter((n) => n.id !== currentId);
      renderNotesList();
      currentId = null;
      saveGeneration = 0;
      pendingSnapshot = null;
      els.noteTitle.textContent = 'Untitled';
      els.noteContent.value = '';
      els.noteMeta.innerHTML = '';
      els.outgoing.innerHTML = '<div class="link-empty">No outgoing links</div>';
      els.incoming.innerHTML = '<div class="link-empty">No incoming links</div>';
      clearStatus();
      window.graph.deselect();
      if (notes.length) selectNote(notes[0].id);
    } catch (e) {
      setFailedState(e.message);
      console.error(e);
    }
  }

  // link creation UI (inline under "+ Link")
  let linkUi = null;
  function toggleLinkUi() {
    if (linkUi) { linkUi.remove(); linkUi = null; return; }
    const candidates = notes.filter((n) => n.id !== currentId);

    linkUi = document.createElement('div');
    linkUi.style.cssText = 'margin-top:8px;padding:8px;border-radius:6px;background:#232b39;border:1px solid var(--border);display:flex;flex-direction:column;gap:8px;';
    linkUi.innerHTML = `
      <label style="font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;">Link to note</label>
      <select style="width:100%;padding:6px;border-radius:6px;border:1px solid var(--border);background:var(--panel);color:var(--text);">
        ${candidates.map((n) => `<option value="${n.id}">${escapeHtml(n.title)}</option>`).join('')}
      </select>
      <div style="display:flex;gap:6px;">
        <button class="btn small" id="link-add">Link</button>
        <button class="btn ghost small" id="link-cancel">Cancel</button>
      </div>
    `;
    els.btnAddLink.parentNode.insertBefore(linkUi, els.btnAddLink.nextSibling);
    linkUi.querySelector('#link-add').addEventListener('click', async () => {
      const target = Number(linkUi.querySelector('select').value);
      try {
        await post('/links', { source_id: currentId, target_id: target });
      } catch (e) { /* duplicate etc - ignore */ }
      toggleLinkUi();
      try {
        const note = await get(`/notes/${currentId}`);
        renderLinks(note.outgoing || [], note.incoming || []);
        renderNotesList();
        window.graph.setData(await get('/graph'));
      } catch (e) { console.error(e); }
    });
    linkUi.querySelector('#link-cancel').addEventListener('click', toggleLinkUi);
  }

  async function doSearch(q) {
    if (!q) { els.searchResults.innerHTML = ''; return; }
    try {
      const results = await get('/search?q=' + encodeURIComponent(q));
      els.searchResults.innerHTML = '';
      for (const r of results) {
        const div = document.createElement('div');
        div.className = 'result-item';
        div.innerHTML = `<div class="result-item-title">${escapeHtml(r.title)}</div><div class="result-item-preview">${escapeHtml((r.content || '').slice(0, 120))}</div>`;
        div.addEventListener('click', () => { els.search.value = ''; els.searchResults.innerHTML = ''; selectNote(r.id); });
        els.searchResults.appendChild(div);
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function exportData() {
    try {
      const data = await get('/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `weave-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      setFailedState(e.message);
      console.error(e);
    }
  }

  async function importData(file) {
    const text = await file.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { alert('Invalid JSON file.'); return; }
    try {
      const result = await post('/import', data);
      notes = await get('/notes');
      renderNotesList();
      window.graph.setData(await get('/graph'));
      alert(`Imported ${result.imported} notes and ${result.links} links (${result.skipped || 0} links skipped).`);
      if (notes.length && currentId === null) selectNote(notes[0].id);
    } catch (e) {
      setFailedState(e.message);
      console.error(e);
    }
  }

  // ---------- events ----------
  function bindEvents() {
    els.newNote.addEventListener('click', createNote);

    els.noteTitle.addEventListener('input', () => {
      if (currentId !== null) debouncedSave();
    });
    els.noteTitle.addEventListener('blur', () => {
      if (currentId !== null) saveCurrent();
    });

    els.noteContent.addEventListener('input', debouncedSave);

    els.btnSave.addEventListener('click', saveCurrent);
    els.btnDelete.addEventListener('click', deleteCurrent);

    els.btnAddLink.addEventListener('click', (e) => { e.stopPropagation(); toggleLinkUi(); });

    els.search.addEventListener('input', (e) => {
      const q = e.target.value.trim();
      if (!q) { els.searchClear.style.display = 'none'; els.searchResults.innerHTML = ''; return; }
      els.searchClear.style.display = 'block';
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => doSearch(q), 150);
    });
    els.searchClear.addEventListener('click', () => {
      els.search.value = '';
      els.searchClear.style.display = 'none';
      els.searchResults.innerHTML = '';
    });

    els.btnExport.addEventListener('click', exportData);
    els.btnImport.addEventListener('click', () => els.fileImport.click());
    els.fileImport.addEventListener('change', (e) => {
      if (e.target.files[0]) importData(e.target.files[0]);
      e.target.value = '';
    });
  }

  // expose to graph
  window.app = { selectNote: selectNote };

  init();
})();
