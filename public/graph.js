/* ---------- Weave graph: force-directed canvas renderer ---------- */
(function () {
  const canvas = document.getElementById('graph');
  const ctx = canvas.getContext('2d');
  const empty = document.getElementById('graph-empty');

  let width = 0, height = 0;
  let nodes = [];   // {id, title, x, y, vx, vy, fixed}
  let edges = [];   // {source, target}
  let selectedId = null;
  let hoveredId = null;

  // interaction state
  let pan = { x: 0, y: 0 };
  let scale = 1;
  let isPanning = false;
  let isDraggingNode = false;
  let dragNode = null;
  let dragStart = { x: 0, y: 0 };
  let lastClick = { x: 0, y: 0 };
  let clickThreshold = 4;

  let raf = null;
  let running = false;

  function resize() {
    const r = canvas.getBoundingClientRect();
    width = r.width || 700;
    height = r.height || 500;
    canvas.width = width;
    canvas.height = height;
    if (!running) draw();
  }
  window.addEventListener('resize', resize);

  function setData({ nodes: n, edges: e }) {
    nodes = n.map((n) => ({
      id: n.id,
      title: n.title,
      x: n.x != null ? n.x : Math.random() * width,
      y: n.y != null ? n.y : Math.random() * height,
      vx: 0, vy: 0, fixed: false,
    }));
    edges = e;
    center();
    start();
    renderSidebarCounts();
    updateEmpty();
  }

  function center() {
    if (!nodes.length) return;
    const cx = width / 2, cy = height / 2;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) { if (n.x < minX) minX = n.x; if (n.y < minY) minY = n.y; if (n.x > maxX) maxX = n.x; if (n.y > maxY) maxY = n.y; }
    const dx = cx - (minX + maxX) / 2;
    const dy = cy - (minY + maxY) / 2;
    for (const n of nodes) { n.x += dx; n.y += dy; }
  }

  function start() { running = true; tick(); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); }

  function tick() {
    if (!running) return;
    applyForces();
    integrate();
    draw();
    raf = requestAnimationFrame(tick);
    // auto-settle: stop when energy low
    let energy = 0;
    for (const n of nodes) energy += Math.abs(n.vx) + Math.abs(n.vy);
    if (energy < 0.05 && !isDraggingNode && !isPanning) {
      // keep running slowly but stop requesting unless interacted
      running = false;
      draw();
    } else {
      raf = requestAnimationFrame(tick);
    }
  }

  function applyForces() {
    const repel = 2600;
    const edgeStrength = 0.06;
    const gravity = 0.015;
    const damping = 0.92;

    // repulsion between all pairs (O(n^2), fine for small graphs)
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 === 0) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; }
        const d = Math.sqrt(d2) || 1;
        const force = Math.min(repel / d2, 0.5);
        const fx = (dx / d) * force;
        const fy = (dy / d) * force;
        if (!a.fixed) { a.vx -= fx; a.vy -= fy; }
        if (!b.fixed) { b.vx += fx; b.vy += fy; }
      }
    }

    // edge attraction
    for (const e of edges) {
      const a = nodes.find((n) => n.id === e.source);
      const b = nodes.find((n) => n.id === e.target);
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

    // gentle center gravity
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

  // ---------- render ----------
  function draw() {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(scale, scale);

    // edges
    ctx.lineWidth = 1.4 / scale;
    for (const e of edges) {
      const a = nodes.find((n) => n.id === e.source);
      const b = nodes.find((n) => n.id === e.target);
      if (!a || !b) continue;
      const active = a.id === selectedId || b.id === selectedId;
      ctx.strokeStyle = active ? '#7c9cff' : 'rgba(154,163,178,0.35)';
      ctx.globalAlpha = active ? 0.9 : 0.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // nodes
    for (const n of nodes) {
      const isSel = n.id === selectedId;
      const isHover = n.id === hoveredId;
      const r = 14 + (isSel ? 6 : 0) + (isHover ? 2 : 0);

      // glow for selected
      if (isSel) {
        ctx.shadowColor = 'rgba(124,156,255,0.5)';
        ctx.shadowBlur = 14;
      } else {
        ctx.shadowBlur = 0;
      }

      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? '#7c9cff' : '#1c222c';
      ctx.fill();
      ctx.strokeStyle = isHover ? '#4fc3a7' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // label
      ctx.fillStyle = isSel ? '#0b0d12' : '#c9d2e0';
      ctx.font = isSel ? 'bold 12px system-ui' : '11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.title, n.x, n.y + r + 16);
    }

    ctx.restore();
    ctx.shadowBlur = 0;
  }

  // ---------- interaction helpers ----------
  function screenToGraph(px, py) {
    return { x: (px - pan.x) / scale, y: (py - pan.y) / scale };
  }
  function nodeAt(gx, gy) {
    let best = null, bestD = 22 / scale;
    for (const n of nodes) {
      const d = Math.hypot(n.x - gx, n.y - gy);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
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
        // multi-select not supported; just select
      }
      window.app && window.app.selectNote(n.id);
    } else {
      isPanning = true;
    }
  });

  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const g = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    hoveredId = nodeAt(g.x, g.y) ? nodeAt(g.x, g.y).id : null;
    if (isDraggingNode && dragNode) {
      dragNode.x = g.x; dragNode.y = g.y;
      dragNode.vx = 0; dragNode.vy = 0;
      draw();
      return;
    }
    if (isPanning) {
      pan.x += e.movementX; pan.y += e.movementY;
      draw();
      return;
    }
    draw();
  });

  window.addEventListener('mouseup', () => {
    if (dragNode) { dragNode.fixed = false; dragNode = null; }
    isDraggingNode = false;
    isPanning = false;
    if (!running) start();
  });

  canvas.addEventListener('click', (e) => {
    // only navigate if it was a real click, not a drag
    const rect = canvas.getBoundingClientRect();
    const g = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    const moved = Math.hypot(g.x - lastClick.x, g.y - lastClick.y);
    if (moved > clickThreshold) return;
    const n = nodeAt(g.x, g.y);
    if (n && !isDraggingNode) {
      window.app && window.app.selectNote(n.id);
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const gBefore = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    const delta = -e.deltaY * 0.001;
    const newScale = Math.min(Math.max(scale * (1 + delta), 0.4), 2.5);
    const gAfter = screenToGraph(e.clientX - rect.left, e.clientY - rect.top);
    pan.x += (gAfter.x - gBefore.x) * scale;
    pan.y += (gAfter.y - gBefore.y) * scale;
    scale = newScale;
    draw();
  }, { passive: false });

  // public API
  window.graph = {
    setData,
    resize,
    select: (id) => { selectedId = id; draw(); },
    deselect: () => { selectedId = null; draw(); },
    focusNode: (id) => {
      const n = nodes.find((x) => x.id === id);
      if (!n) return;
      pan.x = width / 2 - n.x * scale;
      pan.y = height / 2 - n.y * scale;
      selectedId = id;
      draw();
    },
  };

  // lightweight hook so the sidebar can reflect the graph node count
  function renderSidebarCounts() {
    if (window.app && typeof window.app.refreshCounts === 'function') {
      window.app.refreshCounts(nodes.length, edges.length);
    }
  }

  function updateEmpty() {
    empty.style.display = nodes.length ? 'none' : 'flex';
  }

  resize();
})();
