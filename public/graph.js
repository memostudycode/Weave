/* ---------- Weave graph: force-directed canvas renderer (v2) ---------- */
(function () {
  const canvas = document.getElementById('graph');
  const ctx = canvas.getContext('2d');
  const empty = document.getElementById('graph-empty');

  /* ---------- state ---------- */
  let width = 0, height = 0;
  let nodes = [];           // {id, title, tags, x, y, vx, vy, fixed}
  let edges = [];           // {source, target}
  let nodeMap = new Map();  // id -> node (O(1) lookups)
  let adj = new Map();      // id -> Set<neighbor ids>

  let selectedId = null;
  let hoveredId = null;
  let highlightId = null;   // from search highlight
  let dimmedIds = new Set(); // nodes dimmed by filter/search

  // interaction state
  let pan = { x: 0, y: 0 };
  let scale = 1;
  let isPanning = false;
  let isDraggingNode = false;
  let dragNode = null;
  let lastClick = { x: 0, y: 0 };
  let clickThreshold = 4;
  let selectedIds = new Set(); // multi-select

  let raf = null;
  let running = false;
  let dirty = true;          // redraw flag

  // spatial grid for repulsion (O(n) instead of O(n^2))
  let gridCellSize = 150;
  let grid = null;

  /* ---------- public API ---------- */

  function setData({ nodes: n, edges: e }) {
    nodes = (n || []).map((n) => ({
      id: n.id,
      title: n.title || '',
      tags: Array.isArray(n.tags) ? n.tags : [],
      x: n.x != null ? n.x : Math.random() * 700,
      y: n.y != null ? n.y : Math.random() * 500,
      vx: 0, vy: 0, fixed: false,
    }));
    edges = (e || []).filter((e) => e.source != null && e.target != null);
    rebuildIndexes();
    center();
    start();
    updateEmpty();
    dirty = true;
    draw();
  }

  function rebuildIndexes() {
    nodeMap.clear();
    adj.clear();
    for (const n of nodes) nodeMap.set(n.id, n);
    for (const n of nodes) adj.set(n.id, new Set());
    for (const e of edges) {
      const a = adj.get(e.source);
      const b = adj.get(e.target);
      if (a) a.add(e.target);
      if (b) b.add(e.source);
    }
  }

  function center() {
    if (!nodes.length) return;
    const cx = width / 2, cy = height / 2;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }
    const dx = cx - (minX + maxX) / 2;
    const dy = cy - (minY + maxY) / 2;
    for (const n of nodes) { n.x += dx; n.y += dy; }
  }

  function start() { running = true; scheduleTick(); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); }

  function scheduleTick() {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }

  function tick() {
    if (!running) return;
    applyForces();
    integrate();
    if (dirty || isDraggingNode || isPanning) {
      draw();
      dirty = false;
    }
    let energy = 0;
    for (const n of nodes) energy += Math.abs(n.vx) + Math.abs(n.vy);
    if (energy < 0.03 && !isDraggingNode && !isPanning) {
      running = false;
      draw();
    } else {
      scheduleTick();
    }
  }

  /* ---------- spatial grid for repulsion ---------- */
  function buildGrid() {
    grid = {};
    const cs = gridCellSize;
    for (const n of nodes) {
      const gx = Math.floor(n.x / cs);
      const gy = Math.floor(n.y / cs);
      const key = gx + ',' + gy;
      if (!grid[key]) grid[key] = [];
      grid[key].push(n);
    }
  }

  function gridNeighbors(n) {
    const cs = gridCellSize;
    const gx = Math.floor(n.x / cs);
    const gy = Math.floor(n.y / cs);
    const result = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = (gx + dx) + ',' + (gy + dy);
        const cell = grid[key];
        if (cell) {
          for (const other of cell) {
            if (other !== n) result.push(other);
          }
        }
      }
    }
    return result;
  }

  /* ---------- forces ---------- */
  function applyForces() {
    const repel = 1800;
    const edgeStrength = 0.05;
    const gravity = 0.012;
    const damping = 0.92;

    buildGrid();

    // repulsion via spatial grid (approx O(n))
    for (const n of nodes) {
      if (n.fixed) continue;
      const neighbors = gridNeighbors(n);
      for (const b of neighbors) {
        let dx = b.x - n.x;
        let dy = b.y - n.y;
        const d2 = dx * dx + dy * dy;
        if (d2 === 0) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; }
        const d = Math.sqrt(d2) || 1;
        const force = Math.min(repel / d2, 0.6);
        const fx = (dx / d) * force;
        const fy = (dy / d) * force;
        n.vx -= fx;
        n.vy -= fy;
      }
    }

    // edge attraction
    for (const e of edges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (!a || !b) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const force = (d - 90) * edgeStrength;
      const fx = (dx / d) * force;
      const fy = (dy / d) * force;
      if (!a.fixed) { a.vx += fx; a.vy += fy; }
      if (!b.fixed) { b.vx -= fx; b.vy -= fy; }
    }

    // center gravity
    const cx = width / 2, cy = height / 2;
    for (const n of nodes) {
      if (n.fixed) continue;
      n.vx += (cx - n.x) * gravity;
      n.vy += (cy - n.y) * gravity;
      n.vx *= damping;
      n.vy *= damping;
    }
  }

  function integrate() {
    for (const n of nodes) {
      if (n.fixed) continue;
      n.x += n.vx;
      n.y += n.vy;
    }
  }

  /* ---------- filtering / search ---------- */
  function setSearch(term) {
    const t = (term || '').toLowerCase().trim();
    dimmedIds.clear();
    highlightId = null;
    if (!t) {
      dirty = true;
      draw();
      return;
    }
    for (const n of nodes) {
      const haystack = `${n.title} ${(n.tags || []).join(' ')}`.toLowerCase();
      if (haystack.includes(t)) {
        highlightId = highlightId || n.id; // highlight first match
      } else {
        dimmedIds.add(n.id);
      }
    }
    dirty = true;
    draw();
  }

  function clearSearch() {
    dimmedIds.clear();
    highlightId = null;
    dirty = true;
    draw();
  }

  function setTagFilter(tag) {
    dimmedIds.clear();
    if (!tag) {
      dirty = true;
      draw();
      return;
    }
    for (const n of nodes) {
      if (!n.tags || !n.tags.includes(tag)) {
        dimmedIds.add(n.id);
      }
    }
    dirty = true;
    draw();
  }

  function clearTagFilter() {
    dimmedIds.clear();
    dirty = true;
    draw();
  }

  /* ---------- navigation ---------- */
  function zoomToFit() {
    if (!nodes.length) return;
    const padding = 60;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }
    const contentW = maxX - minX;
    const contentH = maxY - minY;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const scaleX = (width - 2 * padding) / contentW;
    const scaleY = (height - 2 * padding) / contentH;
    const newScale = Math.min(scaleX, scaleY, 2);
    const newScaleClamped = Math.max(newScale, 0.3);
    pan.x = width / 2 - cx * newScaleClamped;
    pan.y = height / 2 - cy * newScaleClamped;
    scale = newScaleClamped;
    dirty = true;
    draw();
  }

  function focusNode(id) {
    const n = nodeMap.get(id);
    if (!n) return;
    pan.x = width / 2 - n.x * scale;
    pan.y = height / 2 - n.y * scale;
    selectedId = id;
    selectedIds.clear();
    selectedIds.add(id);
    dirty = true;
    draw();
  }

  function exploreNeighbor(id) {
    const n = nodeMap.get(id);
    if (!n) return;
    focusNode(id);
    window.app && window.app.selectNote && window.app.selectNote(id);
  }

  function select(id, multi = false) {
    if (!multi) {
      selectedIds.clear();
    }
    if (nodeMap.has(id)) {
      selectedIds.add(id);
      selectedId = id;
    }
    dirty = true;
    draw();
  }

  function deselect() {
    selectedIds.clear();
    selectedId = null;
    dirty = true;
    draw();
  }

  /* ---------- rendering ---------- */
  function isDimmed(n) {
    return dimmedIds.has(n.id);
  }

  function isHighlighted(n) {
    return highlightId !== null && n.id === highlightId;
  }

  function isSelected(n) {
    return selectedIds.has(n.id);
  }

  function draw() {
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(scale, scale);

    const visibleNodes = new Set();
    for (const n of nodes) {
      if (isDimmed(n)) continue;
      // cull nodes outside viewport (with margin)
      const sx = n.x * scale + pan.x;
      const sy = n.y * scale + pan.y;
      if (sx < -100 || sx > width + 100 || sy < -100 || sy > height + 100) continue;
      visibleNodes.add(n.id);
    }

    // edges: only draw if both endpoints visible (or one is selected/highlighted)
    ctx.lineWidth = 1.4 / scale;
    for (const e of edges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (!a || !b) continue;
      const aVis = visibleNodes.has(a.id);
      const bVis = visibleNodes.has(b.id);
      if (!aVis && !bVis) continue;

      const aSel = isSelected(a);
      const bSel = isSelected(b);
      const aHil = isHighlighted(a);
      const bHil = isHighlighted(b);
      const aDim = isDimmed(a);
      const bDim = isDimmed(b);

      const isActive = (aSel || bSel) && !(aDim || bDim);
      const isRelated = (aSel || bSel || aHil || bHil) && !(aDim || bDim);
      const bothVisible = aVis && bVis;

      if (!bothVisible && !isActive) continue;

      if (aDim || bDim) {
        ctx.strokeStyle = 'rgba(154,163,178,0.15)';
        ctx.globalAlpha = 0.3;
      } else if (isActive) {
        ctx.strokeStyle = '#7c9cff';
        ctx.globalAlpha = 0.9;
      } else if (isRelated) {
        ctx.strokeStyle = '#4fc3a7';
        ctx.globalAlpha = 0.6;
      } else {
        ctx.strokeStyle = 'rgba(154,163,178,0.35)';
        ctx.globalAlpha = 0.5;
      }

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // nodes
    for (const n of nodes) {
      if (!visibleNodes.has(n.id)) continue;
      const isSel = isSelected(n);
      const isHov = hoveredId === n.id;
      const isHil = isHighlighted(n);
      const isDim = isDimmed(n);
      const r = 14 + (isSel ? 6 : 0) + (isHov ? 2 : 0) + (isHil ? 2 : 0);

      // skip shadow for dimmed nodes (performance)
      if (isSel || isHil) {
        ctx.shadowColor = isHil ? 'rgba(79,195,167,0.5)' : 'rgba(124,156,255,0.5)';
        ctx.shadowBlur = isHil ? 10 : 14;
      } else {
        ctx.shadowBlur = 0;
      }

      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      if (isDim) {
        ctx.fillStyle = 'rgba(28,34,44,0.35)';
      } else if (isHil) {
        ctx.fillStyle = '#4fc3a7';
      } else if (isSel) {
        ctx.fillStyle = '#7c9cff';
      } else {
        ctx.fillStyle = '#1c222c';
      }
      ctx.fill();

      ctx.strokeStyle = isHov ? '#4fc3a7' : (isDim ? 'transparent' : 'rgba(255,255,255,0.12)');
      ctx.lineWidth = 2;
      ctx.stroke();

      // skip labels for dimmed or very small nodes
      if (isDim || scale < 0.6) continue;
      ctx.fillStyle = isSel ? '#0b0d12' : (isHil ? '#052a24' : '#c9d2e0');
      ctx.font = (isSel || isHil ? 'bold ' : '') + '11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.title, n.x, n.y + r + 15);
    }

    ctx.restore();
    ctx.shadowBlur = 0;
  }

  /* ---------- interaction ---------- */
  function screenToGraph(px, py) {
    return { x: (px - pan.x) / scale, y: (py - pan.y) / scale };
  }

  function nodeAt(gx, gy) {
    let best = null, bestD = 22 / scale;
    for (const n of nodes) {
      if (!visibleNode(n)) continue;
      const d = Math.hypot(n.x - gx, n.y - gy);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  function visibleNode(n) {
    return !dimmedIds.has(n.id);
  }

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const g = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    lastClick = { x: g.x, y: g.y };
    const n = nodeAt(g.x, g.y);
    if (n) {
      isDraggingNode = true;
      dragNode = n;
      n.fixed = true;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        select(n.id, true);
      } else {
        select(n.id, false);
        window.app && window.app.selectNote(n.id);
      }
    } else {
      isPanning = true;
    }
  });

  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const g = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    const n = nodeAt(g.x, g.y);
    hoveredId = n ? n.id : null;
    if (isDraggingNode && dragNode) {
      dragNode.x = g.x; dragNode.y = g.y;
      dragNode.vx = 0; dragNode.vy = 0;
      dirty = true;
      draw();
      return;
    }
    if (isPanning) {
      pan.x += e.movementX; pan.y += e.movementY;
      dirty = true;
      draw();
      return;
    }
    if (hoveredId !== null || dirty) {
      dirty = true;
      draw();
    }
  });

  window.addEventListener('mouseup', () => {
    if (dragNode) { dragNode.fixed = false; dragNode = null; }
    isDraggingNode = false;
    isPanning = false;
    if (!running) start();
  });

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const g = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    const moved = Math.hypot(g.x - lastClick.x, g.y - lastClick.y);
    if (moved > clickThreshold) return;
    const n = nodeAt(g.x, g.y);
    if (n && !isDraggingNode) {
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        select(n.id, true);
      } else {
        select(n.id, false);
        window.app && window.app.selectNote(n.id);
      }
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const gBefore = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    const delta = -e.deltaY * 0.001;
    const newScale = Math.min(Math.max(scale * (1 + delta), 0.3), 3.0);
    const gAfter = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    pan.x += (gAfter.x - gBefore.x) * scale;
    pan.y += (gAfter.y - gBefore.y) * scale;
    scale = newScale;
    dirty = true;
    draw();
  }, { passive: false });

  /* ---------- touch interactions ---------- */
  let touchStartDist = 0;
  let touchStartScale = 1;
  let touchStartPan = { x: 0, y: 0 };
  let lastTouchNode = null;

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      const t = e.touches[0];
      const rect = canvas.getBoundingClientRect();
      const g = screenToGraph(t.clientX - rect.left, t.clientY - rect.top);
      lastClick = { x: g.x, y: g.y };
      const n = nodeAt(g.x, g.y);
      lastTouchNode = n;
      rect.lastTouchX = t.clientX - rect.left;
      rect.lastTouchY = t.clientY - rect.top;
      if (n) {
        isDraggingNode = true;
        dragNode = n;
        n.fixed = true;
        select(n.id, false);
        window.app && window.app.selectNote(n.id);
      } else {
        isPanning = true;
        touchStartPan = { x: pan.x, y: pan.y };
      }
    } else if (e.touches.length === 2) {
      isPanning = false;
      isDraggingNode = false;
      const t1 = e.touches[0], t2 = e.touches[1];
      touchStartDist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      touchStartScale = scale;
      touchStartPan = { x: pan.x, y: pan.y };
    }
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && (isPanning || isDraggingNode)) {
      const t = e.touches[0];
      const rect = canvas.getBoundingClientRect();
      const g = screenToGraph(t.clientX - rect.left, t.clientY - rect.top);
      if (isDraggingNode && dragNode) {
        dragNode.x = g.x; dragNode.y = g.y;
        dragNode.vx = 0; dragNode.vy = 0;
        dirty = true;
        draw();
        return;
      }
      if (isPanning) {
        const nowX = t.clientX - rect.left;
        const nowY = t.clientY - rect.top;
        if (rect.lastTouchX !== undefined) {
          pan.x += nowX - rect.lastTouchX;
          pan.y += nowY - rect.lastTouchY;
        }
        rect.lastTouchX = nowX;
        rect.lastTouchY = nowY;
        dirty = true;
        draw();
        return;
      }
    } else if (e.touches.length === 2) {
      const t1 = e.touches[0], t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      const gBefore = screenToGraph((t1.clientX + t2.clientX) / 2 - canvas.getBoundingClientRect().left, (t1.clientY + t2.clientY) / 2 - canvas.getBoundingClientRect().top);
      const newScale = Math.min(Math.max(touchStartScale * (dist / touchStartDist), 0.3), 3.0);
      const gAfter = screenToGraph((t1.clientX + t2.clientX) / 2 - canvas.getBoundingClientRect().left, (t1.clientY + t2.clientY) / 2 - canvas.getBoundingClientRect().top);
      pan.x += (gAfter.x - gBefore.x) * touchStartScale;
      pan.y += (gAfter.y - gBefore.y) * touchStartScale;
      scale = newScale;
      dirty = true;
      draw();
    }
  }, { passive: false });

  window.addEventListener('touchend', () => {
    if (dragNode) { dragNode.fixed = false; dragNode = null; }
    isDraggingNode = false;
    isPanning = false;
    lastTouchNode = null;
    delete canvas.lastClientX;
    delete canvas.lastClientY;
    if (!running) start();
  });

  /* ---------- resize ---------- */
  function resize() {
    const r = canvas.getBoundingClientRect();
    width = r.width || 700;
    height = r.height || 500;
    canvas.width = width;
    canvas.height = height;
    dirty = true;
    draw();
  }
  window.addEventListener('resize', resize);

  /* ---------- expose API ---------- */
  window.graph = {
    setData,
    resize,
    select,
    deselect,
    focusNode,
    exploreNeighbor,
    setSearch,
    clearSearch,
    setTagFilter,
    clearTagFilter,
    zoomToFit,
  };

  resize();
})();
