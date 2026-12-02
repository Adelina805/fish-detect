(() => {
  const canvas = document.getElementById("canvas");
  const ctx = canvas.getContext("2d");
  const progressEl = document.getElementById("progress");
  const imageCounterEl = document.getElementById("image-counter");
  const filenameEl = document.getElementById("filename");
  const statusBadgeEl = document.getElementById("status-badge");
  const labelsEl = document.getElementById("labels");
  const boxListEl = document.getElementById("box-list");
  const emptyBoxesEl = document.getElementById("empty-boxes");
  const jumpSelect = document.getElementById("jump-select");
  const unreviewedOnly = document.getElementById("unreviewed-only");
  const hintEl = document.getElementById("hint");
  const toastEl = document.getElementById("toast");

  const LABELS = window.LABELS || [];
  const LABEL_NAME = Object.fromEntries(LABELS.map((l) => [l.slug, l.name]));
  const KEY_TO_SLUG = Object.fromEntries(LABELS.map((l) => [l.key, l.slug]));

  const state = {
    images: [],
    annotations: {},
    index: 0,
    total: 0,
    reviewed: 0,
    boxes: [],
    selected: -1,
    defaultLabel: LABELS[0]?.slug || "african_dwarf_frog",
    img: null,
    filename: null,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    drawing: false,
    startX: 0,
    startY: 0,
    draft: null,
    dirty: false,
  };

  let toastTimer = null;

  function showToast(message, isError = false) {
    toastEl.hidden = false;
    toastEl.textContent = message;
    toastEl.classList.toggle("error", isError);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2200);
  }

  function currentFilename() {
    return state.images[state.index] || null;
  }

  function visibleIndices() {
    if (!unreviewedOnly.checked) {
      return state.images.map((_, i) => i);
    }
    return state.images
      .map((name, i) => ({ name, i }))
      .filter(({ name }) => !state.annotations[name])
      .map(({ i }) => i);
  }

  function updateProgress() {
    progressEl.textContent = `${state.reviewed} / ${state.total} reviewed`;
  }

  function updateStatusBadge() {
    const ann = state.annotations[state.filename];
    const status = ann?.status || "unreviewed";
    statusBadgeEl.textContent = status.replace("_", " ");
    statusBadgeEl.className = `status-badge ${status}`;
  }

  function updateBoxList() {
    boxListEl.innerHTML = "";
    emptyBoxesEl.hidden = state.boxes.length > 0;

    state.boxes.forEach((box, i) => {
      const li = document.createElement("li");
      if (i === state.selected) li.classList.add("selected");

      const label = document.createElement("span");
      label.className = "box-label";
      label.textContent = `${i + 1}. ${LABEL_NAME[box.label] || box.label}`;
      li.appendChild(label);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.title = "Delete box";
      remove.textContent = "×";
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteBox(i);
      });
      li.appendChild(remove);

      li.addEventListener("click", () => {
        state.selected = i;
        updateLabelButtons();
        updateBoxList();
        redraw();
      });

      boxListEl.appendChild(li);
    });
  }

  function updateLabelButtons() {
    const activeSlug =
      state.selected >= 0
        ? state.boxes[state.selected]?.label
        : state.defaultLabel;

    labelsEl.querySelectorAll(".label-btn").forEach((btn) => {
      const slug = btn.dataset.slug;
      btn.classList.toggle("active", slug === activeSlug && state.selected >= 0);
      btn.classList.toggle(
        "current-default",
        slug === state.defaultLabel && state.selected < 0
      );
    });
  }

  function rebuildJumpSelect() {
    const indices = visibleIndices();
    jumpSelect.innerHTML = "";
    indices.forEach((i) => {
      const name = state.images[i];
      const opt = document.createElement("option");
      opt.value = String(i);
      const mark = state.annotations[name] ? "✓ " : "";
      opt.textContent = `${mark}${name}`;
      if (i === state.index) opt.selected = true;
      jumpSelect.appendChild(opt);
    });
  }

  function layoutCanvas() {
    if (!state.img) return;
    const wrap = canvas.parentElement;
    const maxW = wrap.clientWidth - 24;
    const maxH = wrap.clientHeight - 24;
    const iw = state.img.naturalWidth;
    const ih = state.img.naturalHeight;
    const scale = Math.min(maxW / iw, maxH / ih, 1);

    state.scale = scale;
    canvas.width = Math.round(iw * scale);
    canvas.height = Math.round(ih * scale);
    state.offsetX = 0;
    state.offsetY = 0;
  }

  function canvasToNorm(cx, cy) {
    return {
      x: cx / canvas.width,
      y: cy / canvas.height,
    };
  }

  function normToCanvas(box) {
    return {
      x: box.x * canvas.width,
      y: box.y * canvas.height,
      w: box.w * canvas.width,
      h: box.h * canvas.height,
    };
  }

  function redraw() {
    if (!state.img) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(state.img, 0, 0, canvas.width, canvas.height);

    state.boxes.forEach((box, i) => {
      const r = normToCanvas(box);
      const selected = i === state.selected;
      ctx.strokeStyle = selected ? "#f0c14a" : "#3db8a0";
      ctx.lineWidth = selected ? 3 : 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      const label = LABEL_NAME[box.label] || box.label;
      ctx.font = "600 12px IBM Plex Sans, sans-serif";
      const pad = 4;
      const textW = ctx.measureText(label).width;
      const tagH = 18;
      const tagY = Math.max(0, r.y - tagH);
      ctx.fillStyle = selected ? "rgba(240,193,74,0.92)" : "rgba(61,184,160,0.92)";
      ctx.fillRect(r.x, tagY, textW + pad * 2, tagH);
      ctx.fillStyle = "#0a1210";
      ctx.fillText(label, r.x + pad, tagY + 13);
    });

    if (state.draft) {
      const r = normToCanvas(state.draft);
      ctx.strokeStyle = "#8ecfff";
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
    }
  }

  function hitTest(cx, cy) {
    for (let i = state.boxes.length - 1; i >= 0; i--) {
      const r = normToCanvas(state.boxes[i]);
      if (
        cx >= r.x &&
        cy >= r.y &&
        cx <= r.x + r.w &&
        cy <= r.y + r.h
      ) {
        return i;
      }
    }
    return -1;
  }

  function setLabel(slug) {
    state.defaultLabel = slug;
    if (state.selected >= 0) {
      state.boxes[state.selected].label = slug;
      state.dirty = true;
    }
    updateLabelButtons();
    updateBoxList();
    redraw();
  }

  function deleteBox(index) {
    if (index < 0 || index >= state.boxes.length) return;
    state.boxes.splice(index, 1);
    if (state.selected === index) state.selected = -1;
    else if (state.selected > index) state.selected -= 1;
    state.dirty = true;
    updateBoxList();
    updateLabelButtons();
    redraw();
    hintEl.classList.toggle("hidden", state.boxes.length > 0);
  }

  function undoLast() {
    if (!state.boxes.length) return;
    state.boxes.pop();
    state.selected = state.boxes.length ? state.boxes.length - 1 : -1;
    state.dirty = true;
    updateBoxList();
    updateLabelButtons();
    redraw();
    hintEl.classList.toggle("hidden", state.boxes.length > 0);
  }

  function clearBoxes() {
    state.boxes = [];
    state.selected = -1;
    state.dirty = true;
    updateBoxList();
    updateLabelButtons();
    redraw();
    hintEl.classList.remove("hidden");
  }

  async function loadImageAt(index) {
    if (!state.images.length) return;
    index = Math.max(0, Math.min(index, state.images.length - 1));
    state.index = index;
    const filename = state.images[index];
    state.filename = filename;
    filenameEl.textContent = filename;
    imageCounterEl.textContent = `${index + 1} / ${state.total}`;

    const ann = state.annotations[filename];
    state.boxes = ann?.boxes ? ann.boxes.map((b) => ({ ...b })) : [];
    state.selected = state.boxes.length ? 0 : -1;
    state.dirty = false;
    state.draft = null;

    const img = new Image();
    img.src = `/api/image/${encodeURIComponent(filename)}`;
    await img.decode();
    state.img = img;
    layoutCanvas();
    redraw();
    updateStatusBadge();
    updateBoxList();
    updateLabelButtons();
    rebuildJumpSelect();
    hintEl.classList.toggle("hidden", state.boxes.length > 0);
  }

  async function goRelative(delta) {
    const indices = visibleIndices();
    if (!indices.length) {
      showToast("No images match the filter", true);
      return;
    }
    let pos = indices.indexOf(state.index);
    if (pos < 0) {
      // Current image filtered out — jump to next visible
      const next = indices.find((i) => i > state.index);
      await loadImageAt(next ?? indices[0]);
      return;
    }
    pos = (pos + delta + indices.length) % indices.length;
    await loadImageAt(indices[pos]);
  }

  async function saveCrops() {
    if (!state.filename) return;
    if (!state.boxes.length) {
      showToast("Draw at least one box, or use No fish", true);
      return;
    }
    for (const box of state.boxes) {
      if (!box.label) {
        showToast("Every box needs a label", true);
        return;
      }
    }

    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: state.filename,
        boxes: state.boxes,
        status: "reviewed",
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || "Save failed", true);
      return;
    }
    state.annotations[state.filename] = data.annotation;
    state.reviewed = data.reviewed;
    state.dirty = false;
    updateProgress();
    updateStatusBadge();
    rebuildJumpSelect();
    showToast(`Saved ${data.saved.length} crop(s)`);
    await goRelative(1);
  }

  async function markNoFish() {
    if (!state.filename) return;
    const res = await fetch("/api/mark-no-fish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: state.filename }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || "Failed", true);
      return;
    }
    state.annotations[state.filename] = data.annotation;
    state.boxes = [];
    state.selected = -1;
    state.reviewed = data.reviewed;
    state.dirty = false;
    updateProgress();
    updateStatusBadge();
    updateBoxList();
    redraw();
    rebuildJumpSelect();
    showToast("Marked as no fish");
    await goRelative(1);
  }

  function pointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  canvas.addEventListener("mousedown", (e) => {
    if (!state.img || e.button !== 0) return;
    const { x, y } = pointerPos(e);
    const hit = hitTest(x, y);
    if (hit >= 0 && !e.shiftKey) {
      state.selected = hit;
      state.drawing = false;
      updateLabelButtons();
      updateBoxList();
      redraw();
      return;
    }
    state.drawing = true;
    state.startX = x;
    state.startY = y;
    state.draft = null;
    state.selected = -1;
    updateLabelButtons();
    updateBoxList();
  });

  canvas.addEventListener("mousemove", (e) => {
    if (!state.drawing) return;
    const { x, y } = pointerPos(e);
    const x0 = Math.min(state.startX, x);
    const y0 = Math.min(state.startY, y);
    const x1 = Math.max(state.startX, x);
    const y1 = Math.max(state.startY, y);
    const n0 = canvasToNorm(x0, y0);
    const n1 = canvasToNorm(x1, y1);
    state.draft = {
      x: n0.x,
      y: n0.y,
      w: Math.max(n1.x - n0.x, 0.002),
      h: Math.max(n1.y - n0.y, 0.002),
      label: state.defaultLabel,
    };
    redraw();
  });

  function finishDraw() {
    if (!state.drawing) return;
    state.drawing = false;
    if (state.draft && state.draft.w > 0.01 && state.draft.h > 0.01) {
      state.boxes.push({ ...state.draft });
      state.selected = state.boxes.length - 1;
      state.dirty = true;
      hintEl.classList.add("hidden");
      updateBoxList();
      updateLabelButtons();
    }
    state.draft = null;
    redraw();
  }

  canvas.addEventListener("mouseup", finishDraw);
  canvas.addEventListener("mouseleave", finishDraw);

  labelsEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".label-btn");
    if (!btn) return;
    setLabel(btn.dataset.slug);
  });

  document.getElementById("btn-prev").addEventListener("click", () => goRelative(-1));
  document.getElementById("btn-next").addEventListener("click", () => goRelative(1));
  document.getElementById("btn-skip").addEventListener("click", () => goRelative(1));
  document.getElementById("btn-save").addEventListener("click", () => saveCrops());
  document.getElementById("btn-no-fish").addEventListener("click", () => markNoFish());
  document.getElementById("btn-delete-box").addEventListener("click", () => {
    if (state.selected >= 0) deleteBox(state.selected);
  });
  document.getElementById("btn-undo").addEventListener("click", () => undoLast());
  document.getElementById("btn-clear").addEventListener("click", () => clearBoxes());

  jumpSelect.addEventListener("change", () => {
    const i = Number(jumpSelect.value);
    if (!Number.isNaN(i)) loadImageAt(i);
  });

  unreviewedOnly.addEventListener("change", () => {
    rebuildJumpSelect();
    const indices = visibleIndices();
    if (indices.length && !indices.includes(state.index)) {
      loadImageAt(indices[0]);
    }
  });

  window.addEventListener("resize", () => {
    layoutCanvas();
    redraw();
  });

  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    const key = e.key.toLowerCase();

    if (KEY_TO_SLUG[key]) {
      e.preventDefault();
      setLabel(KEY_TO_SLUG[key]);
      return;
    }

    if (key === "s" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      saveCrops();
      return;
    }
    if (key === "n") {
      e.preventDefault();
      goRelative(1);
      return;
    }
    if (key === "p") {
      e.preventDefault();
      goRelative(-1);
      return;
    }
    if (key === "u") {
      e.preventDefault();
      undoLast();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      if (state.selected >= 0) deleteBox(state.selected);
      return;
    }
  });

  async function init() {
    const res = await fetch("/api/images");
    const data = await res.json();
    state.images = data.images;
    state.total = data.total;
    state.reviewed = data.reviewed;
    state.annotations = data.annotations || {};
    updateProgress();

    if (!state.images.length) {
      filenameEl.textContent = "No images found in data/raw";
      showToast("No images found — check data/raw symlink", true);
      return;
    }

    // Start at first unreviewed if any
    const firstUnreviewed = state.images.findIndex((n) => !state.annotations[n]);
    await loadImageAt(firstUnreviewed >= 0 ? firstUnreviewed : 0);
  }

  init().catch((err) => {
    console.error(err);
    showToast("Failed to load images", true);
  });
})();
