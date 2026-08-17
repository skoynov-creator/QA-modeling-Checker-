(() => {
  'use strict';

  // ---------- state ----------
  const state = {
    modelUrl: null,
    modelFile: null,
    stats: null,
    references: [], // {id, name, dataUrl}
    turntable: [],  // dataUrl[]
    result: null,
    status: 'idle',
    error: null
  };
  let idCounter = 1;
  let compareMode = 'claude';

  // ---------- element refs ----------
  const dropzone = document.getElementById('dropzone');
  const glbInput = document.getElementById('glbInput');
  const viewer = document.getElementById('viewer');
  const reticle = document.getElementById('reticle');
  const zoomControls = document.getElementById('zoomControls');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');

  const statsFoot = document.getElementById('statsFoot');
  const statsStatus = document.getElementById('statsStatus');
  const statsGrid = document.getElementById('statsGrid');

  const refInput = document.getElementById('refInput');
  const viewsList = document.getElementById('viewsList');
  const refEmpty = document.getElementById('refEmpty');

  const specHeight = document.getElementById('specHeight');
  const specTriangles = document.getElementById('specTriangles');
  const specMaterials = document.getElementById('specMaterials');
  const specTexRes = document.getElementById('specTexRes');
  const specNotes = document.getElementById('specNotes');

  const specChecks = document.getElementById('specChecks');
  const specChecksList = document.getElementById('specChecksList');

  const turntableCount = document.getElementById('turntableCount');
  const captureBtn = document.getElementById('captureBtn');
  const turntableStrip = document.getElementById('turntableStrip');
  const turntableProgress = document.getElementById('turntableProgress');

  const modeToggle = document.getElementById('modeToggle');
  const modeNote = document.getElementById('modeNote');
  const aiProgress = document.getElementById('aiProgress');
  const analyzeBtn = document.getElementById('analyzeBtn');
  const errorBox = document.getElementById('errorBox');
  const resultBox = document.getElementById('resultBox');
  const qaPanel = document.getElementById('qaPanel');
  const qaMetrics = document.getElementById('qaMetrics');
  const qaClearBtn = document.getElementById('qaClearBtn');
  const qaAddFnBtn = document.getElementById('qaAddFnBtn');
  const qaAddTnBtn = document.getElementById('qaAddTnBtn');

  const reportFooter = document.getElementById('reportFooter');
  const copyReportBtn = document.getElementById('copyReportBtn');
  const resetBtn = document.getElementById('resetBtn');
  const keyBtn = document.getElementById('keyBtn');
  const keyPanel = document.getElementById('keyPanel');
  const claudeKeyInput = document.getElementById('claudeKeyInput');
  const geminiKeyInput = document.getElementById('geminiKeyInput');
  const keySaveBtn = document.getElementById('keySaveBtn');
  const keyClearBtn = document.getElementById('keyClearBtn');
  const wfSteps = document.querySelectorAll('.wf-step');

  // ---------- helpers ----------
  // ---------- API KEYS (stored locally in the browser, sent per-request) ----------
  const KEY_STORAGE = { claude: 'matchpoint_claude_key', gemini: 'matchpoint_gemini_key' };
  function getStoredKey(which) { return localStorage.getItem(KEY_STORAGE[which]) || ''; }
  function refreshKeyBtn() {
    const has = !!(getStoredKey('claude') || getStoredKey('gemini'));
    keyBtn.classList.toggle('set', has);
    keyBtn.innerHTML = `<span class="key-dot"></span>${has ? 'Ключи сохранены' : 'Ключи API'}`;
  }
  keyBtn.addEventListener('click', () => {
    keyPanel.classList.toggle('open');
    if (keyPanel.classList.contains('open')) {
      claudeKeyInput.value = getStoredKey('claude');
      geminiKeyInput.value = getStoredKey('gemini');
    }
  });
  keySaveBtn.addEventListener('click', () => {
    if (claudeKeyInput.value.trim()) localStorage.setItem(KEY_STORAGE.claude, claudeKeyInput.value.trim());
    else localStorage.removeItem(KEY_STORAGE.claude);
    if (geminiKeyInput.value.trim()) localStorage.setItem(KEY_STORAGE.gemini, geminiKeyInput.value.trim());
    else localStorage.removeItem(KEY_STORAGE.gemini);
    refreshKeyBtn();
    keyPanel.classList.remove('open');
  });
  keyClearBtn.addEventListener('click', () => {
    localStorage.removeItem(KEY_STORAGE.claude);
    localStorage.removeItem(KEY_STORAGE.gemini);
    claudeKeyInput.value = '';
    geminiKeyInput.value = '';
    refreshKeyBtn();
  });
  refreshKeyBtn();

  function setStep(n) {
    wfSteps.forEach((el) => {
      const s = Number(el.dataset.step);
      el.classList.toggle('active', s === n);
      el.classList.toggle('done', s < n);
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Не удалось прочитать файл'));
      r.readAsDataURL(file);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Не удалось прочитать снимок'));
      r.readAsDataURL(blob);
    });
  }

  function resizeDataUrl(dataUrl, maxSize = 900, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          const scale = maxSize / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Не удалось декодировать изображение'));
      img.src = dataUrl;
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------- MODEL LOADING + DETERMINISTIC STATS ----------
  async function loadGlb(file) {
    if (!file || !file.name.toLowerCase().endsWith('.glb')) {
      alert('Нужен файл .glb');
      return;
    }
    if (state.modelUrl) URL.revokeObjectURL(state.modelUrl);
    state.modelFile = file;
    state.modelUrl = URL.createObjectURL(file);
    state.turntable = [];
    state.result = null;
    viewer.src = state.modelUrl;
    viewer.style.display = 'block';
    dropzone.style.display = 'none';
    reticle.style.display = 'block';
    zoomControls.style.display = 'flex';
    turntableStrip.innerHTML = '';
    captureBtn.disabled = false;
    setStep(2);
    renderSpecChecks();
    updateAnalyzeAvailability();

    statsFoot.style.display = 'block';
    statsStatus.textContent = 'считаю...';
    statsGrid.innerHTML = '';
    try {
      const buf = await file.arrayBuffer();
      if (!window.matchpointGltfStats) throw new Error('Модуль статистики ещё не загрузился, подождите секунду и замените файл ещё раз.');
      const stats = await window.matchpointGltfStats.analyze(buf);
      state.stats = stats;
      statsStatus.textContent = 'готово';
      statsGrid.innerHTML = `
        <div class="stat-item"><span class="stat-label">Габариты (Ш×В×Г, м)</span><span class="stat-value">${stats.dimensions.x.toFixed(2)} × ${stats.dimensions.y.toFixed(2)} × ${stats.dimensions.z.toFixed(2)}</span></div>
        <div class="stat-item"><span class="stat-label">Полигоны (трисы)</span><span class="stat-value">${stats.triangles.toLocaleString('ru-RU')}</span></div>
        <div class="stat-item"><span class="stat-label">Вершины</span><span class="stat-value">${stats.vertices.toLocaleString('ru-RU')}</span></div>
        <div class="stat-item"><span class="stat-label">Материалы</span><span class="stat-value">${stats.materialCount}</span></div>
        <div class="stat-item"><span class="stat-label">Текстуры</span><span class="stat-value">${stats.textureSizes.length ? stats.textureSizes.join(', ') : '—'}</span></div>
      `;
    } catch (err) {
      state.stats = null;
      statsStatus.textContent = 'ошибка';
      statsGrid.innerHTML = `<div class="stat-error">${escapeHtml(err.message)}</div>`;
    }
    renderSpecChecks();
  }

  glbInput.addEventListener('change', (e) => {
    if (e.target.files[0]) loadGlb(e.target.files[0]);
  });
  ['dragenter', 'dragover'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add('drag'); })
  );
  ['dragleave', 'drop'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); })
  );
  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files[0];
    if (file) loadGlb(file);
  });

  function zoomBy(factor) {
    try {
      const orbit = viewer.getCameraOrbit();
      const newRadius = Math.max(orbit.radius * factor, 0.001);
      viewer.cameraOrbit = `${orbit.theta}rad ${orbit.phi}rad ${newRadius}m`;
      viewer.jumpCameraToGoal();
    } catch (e) { /* not ready */ }
  }
  zoomInBtn.addEventListener('click', () => zoomBy(0.82));
  zoomOutBtn.addEventListener('click', () => zoomBy(1.22));
  zoomResetBtn.addEventListener('click', () => {
    viewer.cameraOrbit = 'auto auto auto';
    viewer.jumpCameraToGoal();
  });

  // ---------- SPEC / ТЗ ----------
  function getSpec() {
    return {
      heightCm: Number(specHeight.value) || null,
      maxTriangles: Number(specTriangles.value) || null,
      maxMaterials: Number(specMaterials.value) || null,
      minTextureRes: Number(specTexRes.value) || null,
      notes: specNotes.value.trim()
    };
  }

  function computeSpecChecks(stats, spec) {
    const checks = [];
    if (!stats) return checks;
    if (spec.heightCm) {
      const actualCm = stats.dimensions.y * 100;
      const diffPct = (Math.abs(actualCm - spec.heightCm) / spec.heightCm) * 100;
      checks.push({
        label: 'Высота (по оси Y)',
        expected: `${spec.heightCm} см`,
        actual: `${actualCm.toFixed(1)} см`,
        ok: diffPct <= 5,
        note: diffPct > 5 ? `Отклонение ≈${diffPct.toFixed(0)}% от ТЗ` : 'В пределах допуска ±5%'
      });
    }
    if (spec.maxTriangles) {
      checks.push({
        label: 'Полигоны (трисы)',
        expected: `≤ ${spec.maxTriangles.toLocaleString('ru-RU')}`,
        actual: stats.triangles.toLocaleString('ru-RU'),
        ok: stats.triangles <= spec.maxTriangles,
        note: stats.triangles > spec.maxTriangles ? `Превышение на ${(stats.triangles - spec.maxTriangles).toLocaleString('ru-RU')}` : 'В пределах лимита'
      });
    }
    if (spec.maxMaterials) {
      checks.push({
        label: 'Материалы',
        expected: `≤ ${spec.maxMaterials}`,
        actual: `${stats.materialCount}`,
        ok: stats.materialCount <= spec.maxMaterials
      });
    }
    if (spec.minTextureRes) {
      const sizes = stats.textureSizes.map((s) => Math.min(...s.split('x').map(Number)));
      const worst = sizes.length ? Math.min(...sizes) : null;
      checks.push({
        label: 'Разрешение текстур',
        expected: `≥ ${spec.minTextureRes}px`,
        actual: stats.textureSizes.length ? stats.textureSizes.join(', ') : 'текстур не найдено в файле',
        ok: worst == null || worst >= spec.minTextureRes
      });
    }
    return checks;
  }

  function renderSpecChecks() {
    const spec = getSpec();
    const checks = computeSpecChecks(state.stats, spec);
    if (!checks.length) {
      specChecks.style.display = 'none';
      return;
    }
    specChecks.style.display = 'block';
    specChecksList.innerHTML = checks.map((c) => `
      <div class="spec-check-row ${c.ok ? 'ok' : 'fail'}">
        <span class="spec-check-icon">${c.ok ? '✓' : '✕'}</span>
        <span class="spec-check-label">${escapeHtml(c.label)}</span>
        <span class="spec-check-values">${escapeHtml(c.actual)} <span class="spec-check-expected">(ТЗ: ${escapeHtml(c.expected)})</span></span>
        ${c.note ? `<span class="spec-check-note">${escapeHtml(c.note)}</span>` : ''}
      </div>
    `).join('');
  }

  [specHeight, specTriangles, specMaterials, specTexRes].forEach((el) => {
    el.addEventListener('input', renderSpecChecks);
  });

  // ---------- REFERENCES ----------
  refInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const dataUrl = await fileToDataUrl(file);
      state.references.push({ id: idCounter++, name: file.name, dataUrl });
    }
    refInput.value = '';
    renderViewsList();
    updateAnalyzeAvailability();
  });

  function renderViewsList() {
    refEmpty.style.display = state.references.length ? 'none' : 'block';
    viewsList.innerHTML = state.references.map((r) => `
      <div class="view-thumb" data-id="${r.id}" style="background-image:url('${r.dataUrl}')" title="${escapeHtml(r.name)}">
        <button class="thumb-remove" data-remove="${r.id}" title="Убрать">✕</button>
      </div>
    `).join('');
    viewsList.querySelectorAll('.thumb-remove').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.remove);
        state.references = state.references.filter((r) => r.id !== id);
        renderViewsList();
        updateAnalyzeAvailability();
      });
    });
  }

  // ---------- AUTO TURNTABLE CAPTURE ----------
  function buildAngles(count) {
    const angles = [];
    for (let i = 0; i < count; i++) angles.push(Math.round((360 / count) * i));
    return angles;
  }

  captureBtn.addEventListener('click', async () => {
    if (!state.modelUrl) return;
    const count = Number(turntableCount.value) || 8;
    const angles = buildAngles(count);
    const originalOrbit = (() => { try { return viewer.getCameraOrbit(); } catch (e) { return null; } })();

    captureBtn.disabled = true;
    turntableProgress.style.display = 'block';
    turntableStrip.innerHTML = '';
    state.turntable = [];

    for (let i = 0; i < angles.length; i++) {
      turntableProgress.textContent = `Снимаю ракурс ${i + 1} из ${angles.length}...`;
      viewer.cameraOrbit = `${angles[i]}deg 75deg auto`;
      viewer.jumpCameraToGoal();
      await wait(140);
      try {
        const blob = await viewer.toBlob({ mimeType: 'image/jpeg', idealAspect: true });
        const dataUrl = await blobToDataUrl(blob);
        state.turntable.push(dataUrl);
        const img = document.createElement('img');
        img.src = dataUrl;
        img.className = 'turntable-shot';
        turntableStrip.appendChild(img);
      } catch (err) {
        turntableProgress.textContent = `Ошибка на ракурсе ${i + 1}: ${err.message}`;
      }
    }

    if (originalOrbit) {
      viewer.cameraOrbit = `${originalOrbit.theta}rad ${originalOrbit.phi}rad ${originalOrbit.radius}m`;
      viewer.jumpCameraToGoal();
    }

    turntableProgress.textContent = `Готово: ${state.turntable.length} ракурсов.`;
    setTimeout(() => { turntableProgress.style.display = 'none'; }, 2000);
    captureBtn.disabled = false;
    setStep(3);
    updateAnalyzeAvailability();
  });

  function updateAnalyzeAvailability() {
    analyzeBtn.disabled = !(state.turntable.length && state.references.length) || state.status === 'analyzing';
  }

  // ---------- COMPARE MODE ----------
  const MODE_NOTES = {
    claude: 'Claude смотрит на весь турнтейбл и все референсы сразу в одном запросе, сам сопоставляет похожие ракурсы и сверяет с текстом ТЗ. Нужен ключ — впишите в «Ключи API» вверху, платно за запуск. Ключ уходит напрямую из вашего браузера в api.anthropic.com.',
    gemini: 'Google Gemini (Flash) — тоже видит весь турнтейбл и все референсы разом в одном запросе, полноразмерная модель, заметно сильнее локальной. У Google есть постоянный бесплатный тариф (без карты, с лимитом запросов в день) — впишите ключ в «Ключи API» вверху, получить: aistudio.google.com/apikey. Ключ уходит напрямую из браузера в Google.',
    localai: 'Настоящая нейросеть (SmolVLM-256M) в браузере, без ключей и сервера. Для каждого референса сама подбирает наиболее похожий ракурс турнтейбла и сравнивает пару. Слабее Claude и Gemini, первый запуск качает модель (≈300–500 МБ).',
    local: 'Без ИИ вообще: для каждого референса подбирается наиболее похожий по контурам ракурс турнтейбла, затем считается расхождение контуров по 9 зонам кадра. Грубая подсказка, не семантический анализ.'
  };
  function renderModeNote() { modeNote.textContent = MODE_NOTES[compareMode]; }
  modeToggle.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      modeToggle.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      compareMode = btn.dataset.mode;
      renderModeNote();
    });
  });
  renderModeNote();

  // ---------- image-similarity based angle auto-matching (shared by local modes) ----------
  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось декодировать изображение'));
      img.src = src;
    });
  }

  async function toGraySquare(dataUrl, size) {
    const img = await loadImageEl(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    const scale = Math.min(size / img.width, size / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    const data = ctx.getImageData(0, 0, size, size).data;
    const gray = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    }
    return gray;
  }

  function sobelMagnitude(gray, size) {
    const out = new Float32Array(size * size);
    const gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
    const gy = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        let sx = 0, sy = 0, k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const v = gray[(y + dy) * size + (x + dx)];
            sx += v * gx[k]; sy += v * gy[k]; k++;
          }
        }
        out[y * size + x] = Math.sqrt(sx * sx + sy * sy);
      }
    }
    let max = 0;
    for (let i = 0; i < out.length; i++) if (out[i] > max) max = out[i];
    if (max > 0) for (let i = 0; i < out.length; i++) out[i] /= max;
    return out;
  }

  function meanAbsDiff(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  }

  async function findBestMatchingRender(refDataUrl, turntableDataUrls) {
    const size = 64;
    const refEdge = sobelMagnitude(await toGraySquare(refDataUrl, size), size);
    let bestIdx = 0, bestDiff = Infinity, bestEdge = null;
    for (let i = 0; i < turntableDataUrls.length; i++) {
      const edge = sobelMagnitude(await toGraySquare(turntableDataUrls[i], size), size);
      const diff = meanAbsDiff(refEdge, edge);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; bestEdge = edge; }
    }
    return { index: bestIdx, dataUrl: turntableDataUrls[bestIdx], edgeRef: refEdge, edgeRender: bestEdge };
  }

  const REGION_NAMES = [
    'верхний левый угол', 'верхний край (центр)', 'верхний правый угол',
    'левая сторона (центр)', 'центр кадра', 'правая сторона (центр)',
    'нижний левый угол', 'нижний край (центр)', 'нижний правый угол'
  ];

  function analyzeEdgePair(edgeRef, edgeRnd, size) {
    const cells = 3;
    const cellSize = Math.floor(size / cells);
    const issues = [];
    let totalSim = 0;
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        let sumDiff = 0, count = 0;
        for (let y = cy * cellSize; y < (cy + 1) * cellSize; y++) {
          for (let x = cx * cellSize; x < (cx + 1) * cellSize; x++) {
            const idx = y * size + x;
            sumDiff += Math.abs(edgeRef[idx] - edgeRnd[idx]);
            count++;
          }
        }
        const meanDiff = count ? sumDiff / count : 0;
        const sim = Math.max(0, 1 - meanDiff);
        totalSim += sim;
        if (sim < 0.62) {
          const severity = sim < 0.42 ? 'critical' : sim < 0.55 ? 'moderate' : 'minor';
          issues.push({ area: REGION_NAMES[cy * cells + cx], severity, sim });
        }
      }
    }
    return { overall: totalSim / (cells * cells), issues };
  }

  async function computeLocalHeuristicAnalysis() {
    const size = 64;
    let scoreSum = 0;
    const allIssues = [];
    for (const ref of state.references) {
      const match = await findBestMatchingRender(ref.dataUrl, state.turntable);
      const { overall, issues } = analyzeEdgePair(match.edgeRef, match.edgeRender, size);
      scoreSum += overall;
      issues.forEach((it) => {
        allIssues.push({
          area: `${it.area} (реф. «${ref.name}», авто-подобран ракурс №${match.index + 1})`,
          category: 'silhouette',
          severity: it.severity,
          note: `Контуры расходятся в этой зоне (совпадение ≈${Math.round(it.sim * 100)}%). Это пиксельная эвристика с автоподбором ракурса, не семантический анализ.`
        });
      });
    }
    allIssues.sort((a, b) => ({ critical: 0, moderate: 1, minor: 2 }[a.severity] - { critical: 0, moderate: 1, minor: 2 }[b.severity]));
    const overall_match = Math.round((scoreSum / state.references.length) * 100);
    return {
      overall_match,
      verdict: allIssues.length
        ? `Локальная эвристика: расхождения найдены по ${allIssues.length} зонам (ракурсы подобраны автоматически по контурам).`
        : 'Локальная эвристика: контуры совпадают достаточно хорошо на всех подобранных ракурсах.',
      issues: allIssues,
      _localMode: true
    };
  }

  function isDegenerateText(text) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (clean.length < 8) return false;
    if (/(.{2,20}?)\1{4,}/u.test(clean)) return true;
    const words = clean.split(' ');
    if (words.length >= 8) {
      const freq = {};
      words.forEach((w) => { freq[w] = (freq[w] || 0) + 1; });
      const maxCount = Math.max(...Object.values(freq));
      if (maxCount / words.length > 0.4) return true;
    }
    return false;
  }

  const DEGENERATE_FALLBACK_NOTE = 'Локальная модель сбилась в повтор одного слова/слога и не дала внятного ответа — попробуйте Claude API или «Быструю эвристику» для этого пункта.';

  // Финальный барьер: что бы ни попало в issue.note (даже если фильтр выше по цепочке
  // почему-то не сработал — например, из-за закэшированной старой версии в браузере),
  // мусор не должен долететь ни в интерфейс, ни в текстовый экспорт отчёта.
  function sanitizeNote(note) {
    return isDegenerateText(note) ? DEGENERATE_FALLBACK_NOTE : note;
  }

  function parseFreeTextIssues(text, prefix) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => !isDegenerateText(l));
    const bulletLines = lines.filter((l) => /^[-*•]|^\d+[.)]/.test(l));
    const source = bulletLines.length ? bulletLines : lines;
    return source
      .map((l) => l.replace(/^[-*•]\s*|^\d+[.)]\s*/, '').trim())
      .filter(Boolean)
      .map((note) => ({ area: prefix, category: 'other', severity: 'moderate', note }));
  }

  async function computeLocalAiAnalysis() {
    if (!window.matchpointLocalAI) {
      throw new Error('Модуль локальной нейросети не загрузился (проверьте интернет при первом запуске).');
    }
    aiProgress.style.display = 'block';
    const onProgress = (p) => {
      if (p && p.status === 'progress' && p.file) {
        const pct = p.total ? Math.round((p.loaded / p.total) * 100) : null;
        aiProgress.textContent = `Загружаю модель: ${p.file}${pct != null ? ` — ${pct}%` : ''}`;
      } else if (p && p.status) {
        aiProgress.textContent = `Модель: ${p.status}...`;
      }
    };
    try {
      const allIssues = [];
      for (const ref of state.references) {
        aiProgress.textContent = `Сравниваю референс «${ref.name}»...`;
        const match = await findBestMatchingRender(ref.dataUrl, state.turntable);
        const areaLabel = `реф. «${ref.name}», ракурс №${match.index + 1}`;
        const answer = await window.matchpointLocalAI.analyze(ref.dataUrl, match.dataUrl, onProgress);
        if (isDegenerateText(answer)) {
          allIssues.push({
            area: areaLabel,
            category: 'other',
            severity: 'minor',
            note: 'Локальная модель сбилась в повтор одного слова/слога и не дала внятного ответа по этому референсу — типичная слабость маленьких моделей, особенно на русском языке. Попробуйте Claude API или «Быструю эвристику» для этого референса.'
          });
          continue;
        }
        const issues = parseFreeTextIssues(answer, areaLabel);
        allIssues.push(...issues);
      }
      return {
        overall_match: null,
        verdict: allIssues.length ? '' : 'Нейросеть не нашла явных отличий ни по одному референсу.',
        issues: allIssues,
        _localAiMode: true
      };
    } finally {
      aiProgress.style.display = 'none';
    }
  }

  // ---------- Direct browser → API calls (no backend — this build targets GitHub Pages) ----------
  const ANALYSIS_PROMPT = `Ты — опытный лид 3D-художник (lead 3D artist), проводящий контроль качества (QC) готовой 3D-модели.

Тебе показан полный набор изображений одной 3D-модели (автоматический турнтейбл — рендеры с нескольких фиксированных ракурсов), и один или несколько референсов (фото/арт — эталон, каким должен получиться объект).

Сам сопоставь, какие ракурсы турнтейбла ближе всего к каждому референсу — точное совпадение камеры не требуется и не является ошибкой. Не комментируй освещение сцены, фон и постобработку, если только это не единственный способ описать разницу в материале. Сфокусируйся на реальных расхождениях: пропорции, силуэт, форма, топология, детализация, текстуры/материалы.

Помимо изображений тебе передан текст технического задания (ТЗ) и результаты автоматических числовых проверок файла (габариты, полигоны, материалы, текстуры) — учти их при формировании вердикта и списка правок, но не дублируй проверки, которые уже прошли автоматически и явно помечены как выполненные.

Ответь СТРОГО валидным JSON, без markdown-разметки, без пояснений до или после, точно в этой структуре:
{
  "overall_match": число от 0 до 100 (насколько точно модель в целом повторяет референс(ы) и соответствует ТЗ),
  "verdict": "одна короткая фраза с общим выводом на русском",
  "issues": [
    {
      "area": "конкретная часть/деталь объекта (и, если уместно, к какому референсу/ракурсу относится)",
      "category": "одно из: proportions, silhouette, topology, texture, material, detail, spec, other",
      "severity": "одно из: minor, moderate, critical",
      "note": "конкретное, практичное описание правки для художника, 1-2 предложения на русском"
    }
  ]
}
Если расхождений нет — "issues": [].`;

  function parseDataUrl(dataUrl) {
    const match = dataUrl.match(/^data:(.*?);base64,(.*)$/);
    if (!match) return null;
    return { mediaType: match[1], data: match[2] };
  }

  async function buildPromptParts() {
    const rendersRaw = await Promise.all(state.turntable.map((d) => resizeDataUrl(d, 900)));
    const refsRaw = await Promise.all(state.references.map((r) => resizeDataUrl(r.dataUrl, 900)));
    const parsedRenders = rendersRaw.map(parseDataUrl);
    const parsedRefs = refsRaw.map(parseDataUrl);
    const spec = getSpec();
    const specChecks = computeSpecChecks(state.stats, spec);

    const parts = [{ kind: 'text', text: ANALYSIS_PROMPT }];
    parts.push({ kind: 'text', text: `Турнтейбл модели (${parsedRenders.length} ракурсов):` });
    parsedRenders.forEach((r, i) => {
      parts.push({ kind: 'text', text: `Ракурс №${i + 1}:` });
      parts.push({ kind: 'image', mediaType: r.mediaType, data: r.data });
    });
    parts.push({ kind: 'text', text: `Референсы (${parsedRefs.length}):` });
    parsedRefs.forEach((r, i) => {
      parts.push({ kind: 'text', text: `Референс №${i + 1}:` });
      parts.push({ kind: 'image', mediaType: r.mediaType, data: r.data });
    });
    if (specChecks.length) {
      const checksText = specChecks
        .map((c) => `- ${c.label}: факт ${c.actual}, по ТЗ ${c.expected} — ${c.ok ? 'OK' : 'НЕ ПРОШЛА'}${c.note ? ` (${c.note})` : ''}`)
        .join('\n');
      parts.push({ kind: 'text', text: `Результаты автоматических числовых проверок:\n${checksText}` });
    }
    if (spec.notes) {
      parts.push({ kind: 'text', text: `Текст ТЗ / заметки от постановщика:\n${spec.notes}` });
    }
    return parts;
  }

  function parseJsonFromModelText(text) {
    const clean = text.replace(/```json|```/g, '').trim();
    return JSON.parse(clean);
  }

  async function computeClaudeAnalysis() {
    const apiKey = getStoredKey('claude');
    if (!apiKey) throw new Error('Впишите ключ Claude в «Ключи API» вверху — в этой версии (GitHub Pages) сервера нет, ключ нужен от каждого, кто запускает проверку.');
    const parts = await buildPromptParts();
    const content = parts.map((p) =>
      p.kind === 'text'
        ? { type: 'text', text: p.text }
        : { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }
    );

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 1800,
        messages: [{ role: 'user', content }]
      })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error((data.error && data.error.message) || `Anthropic API вернул ${resp.status}`);
    const text = (data.content || []).map((b) => b.text || '').join('\n');
    try {
      return parseJsonFromModelText(text);
    } catch (e) {
      throw new Error('Claude вернул невалидный JSON. Попробуйте ещё раз.');
    }
  }

  async function computeGeminiAnalysis() {
    const apiKey = getStoredKey('gemini');
    if (!apiKey) throw new Error('Впишите ключ Gemini в «Ключи API» вверху (бесплатно, без карты: aistudio.google.com/apikey) — в этой версии (GitHub Pages) сервера нет.');
    const parts = await buildPromptParts();
    const geminiParts = parts.map((p) =>
      p.kind === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mediaType, data: p.data } }
    );

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: geminiParts }],
        generationConfig: { maxOutputTokens: 1800 }
      })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error((data.error && data.error.message) || `Gemini API вернул ${resp.status}`);
    const candidate = data.candidates && data.candidates[0];
    const text = candidate && candidate.content && candidate.content.parts
      ? candidate.content.parts.map((p) => p.text || '').join('\n')
      : '';
    if (!text) {
      const reason = candidate && candidate.finishReason;
      throw new Error(`Gemini не вернул текст ответа${reason ? ` (finishReason: ${reason})` : ''}.`);
    }
    try {
      return parseJsonFromModelText(text);
    } catch (e) {
      throw new Error('Gemini вернул невалидный JSON. Попробуйте ещё раз.');
    }
  }

  // ---------- QA ACCURACY LOG (TP/FP/FN/TN → Precision/Recall/F1/Accuracy) ----------
  // Логика 1-в-1 портирована из коллеги: "positive" = "есть проблема".
  // ai/real ∈ {yes, partial, no}; yes = "всё в порядке", partial/no = "проблема есть".
  const QA_LOG_KEY = 'matchpoint_qa_log';
  function loadQaLog() {
    try { const raw = localStorage.getItem(QA_LOG_KEY); return raw ? JSON.parse(raw) : []; }
    catch (e) { return []; }
  }
  function saveQaLog() {
    try { localStorage.setItem(QA_LOG_KEY, JSON.stringify(state.qaLog)); } catch (e) { /* storage unavailable */ }
  }
  state.qaLog = loadQaLog();

  function classifyQaCase(ai, real) {
    const flagged = ai !== 'yes';
    const problem = real !== 'yes';
    if (flagged) return problem ? 'TP' : 'FP';
    return problem ? 'FN' : 'TN';
  }

  function computeQaMetrics() {
    const reviewed = state.qaLog.filter((c) => c.ai && c.real);
    const M = { TP: 0, FP: 0, FN: 0, TN: 0 };
    reviewed.forEach((c) => { M[classifyQaCase(c.ai, c.real)]++; });
    const total = reviewed.length;
    const prec = (M.TP + M.FP) ? M.TP / (M.TP + M.FP) : (M.FN ? 0 : 1);
    const rec = (M.TP + M.FN) ? M.TP / (M.TP + M.FN) : 1;
    const f1 = (2 * M.TP + M.FP + M.FN) ? (2 * M.TP) / (2 * M.TP + M.FP + M.FN) : 1;
    const acc = total ? (M.TP + M.TN) / total : 1;
    return { M, total, prec, rec, f1, acc };
  }

  function qaPct(v) { return v == null ? '—' : `${Math.round(v * 100)}%`; }

  function renderQaPanel() {
    if (!qaMetrics) return;
    const { M, total, prec, rec, f1, acc } = computeQaMetrics();
    const pending = state.qaLog.filter((c) => !(c.ai && c.real)).length;
    qaMetrics.innerHTML = `
      <div class="qa-score-row">
        <div class="qa-score"><span class="qa-score-value">${qaPct(f1)}</span><span class="qa-score-label">F1</span></div>
        <div class="qa-score"><span class="qa-score-value">${qaPct(prec)}</span><span class="qa-score-label">Precision</span></div>
        <div class="qa-score"><span class="qa-score-value">${qaPct(rec)}</span><span class="qa-score-label">Recall</span></div>
        <div class="qa-score"><span class="qa-score-value">${qaPct(acc)}</span><span class="qa-score-label">Accuracy</span></div>
      </div>
      <div class="qa-counts">
        <span class="qa-count tp">TP ${M.TP}</span>
        <span class="qa-count fp">FP ${M.FP}</span>
        <span class="qa-count fn">FN ${M.FN}</span>
        <span class="qa-count tn">TN ${M.TN}</span>
        ${pending ? `<span class="qa-count pending">Ещё не оценено: ${pending}</span>` : ''}
      </div>
      <div class="qa-total">Всего оценённых случаев: ${total}</div>
    `;
  }

  function addQaCase(label, ai, real) {
    state.qaLog.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, ts: Date.now(), label, ai, real });
    saveQaLog();
    renderQaPanel();
  }

  function registerResultIssuesForQa() {
    if (!state.result || !state.result.issues) return;
    state.result.issues.forEach((issue) => {
      if (issue.qaId) return;
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      issue.qaId = id;
      state.qaLog.push({ id, ts: Date.now(), label: `${issue.area}: ${issue.note}`.slice(0, 200), ai: 'no', real: null });
    });
    saveQaLog();
  }

  if (qaClearBtn) qaClearBtn.addEventListener('click', () => {
    if (!confirm('Очистить всю накопленную историю оценки точности (TP/FP/FN/TN)? Это необратимо.')) return;
    state.qaLog = [];
    saveQaLog();
    renderQaPanel();
    renderResult();
  });

  if (qaAddFnBtn) qaAddFnBtn.addEventListener('click', () => {
    const label = prompt('Что именно пропустил ИИ? (кратко опишите проблему)');
    if (!label || !label.trim()) return;
    addQaCase(label.trim(), 'yes', 'no');
  });

  if (qaAddTnBtn) qaAddTnBtn.addEventListener('click', () => {
    const label = prompt('Какую область вы проверили и подтверждаете, что там всё верно?');
    if (!label || !label.trim()) return;
    addQaCase(label.trim(), 'yes', 'yes');
  });

  analyzeBtn.addEventListener('click', async () => {
    state.status = 'analyzing';
    state.error = null;
    updateAnalyzeAvailability();
    analyzeBtn.textContent = 'Анализирую...';
    errorBox.innerHTML = '';
    resultBox.innerHTML = '';

    try {
      if (compareMode === 'local') {
        state.result = await computeLocalHeuristicAnalysis();
      } else if (compareMode === 'localai') {
        state.result = await computeLocalAiAnalysis();
      } else if (compareMode === 'gemini') {
        state.result = await computeGeminiAnalysis();
      } else {
        state.result = await computeClaudeAnalysis();
      }
      state.status = 'done';
      setStep(4);
      registerResultIssuesForQa();
    } catch (err) {
      state.status = 'error';
      state.error = (err && err.message) || 'неизвестная ошибка';
    } finally {
      renderResult();
      updateAnalyzeAvailability();
      const labels = { local: 'Быстрая эвристика', localai: 'Локальная нейросеть', gemini: 'Gemini' };
      analyzeBtn.textContent = state.result ? `↻ Повторить (${labels[compareMode] || 'Claude API'})` : (labels[compareMode] || 'Запустить ИИ-проверку');
    }
  });

  function renderResult() {
    errorBox.innerHTML = state.error ? `<div class="error-box">Ошибка анализа: ${escapeHtml(state.error)}</div>` : '';
    if (!state.result) { resultBox.innerHTML = ''; reportFooter.style.display = 'none'; return; }

    const r = state.result;
    const badge = r._localMode ? '<span class="local-badge">без ИИ</span>' : r._localAiMode ? '<span class="local-badge">локальная нейросеть</span>' : '';
    let html;
    if (r.overall_match == null) {
      html = `<div class="verdict-card"><div class="verdict-text">${escapeHtml(r.verdict || '')}${badge}</div></div>`;
    } else {
      const score = Math.round(r.overall_match);
      const cls = score >= 85 ? 'good' : score >= 60 ? 'mid' : 'bad';
      html = `<div class="verdict-card">
        <div class="verdict-score ${cls}">${score}%</div>
        <div class="verdict-text">${escapeHtml(r.verdict || '')}${badge}</div>
      </div>`;
    }
    if (r.issues && r.issues.length) {
      r.issues.forEach((issue, i) => {
        const dotCls = issue.severity === 'critical' ? 'dot-critical' : issue.severity === 'moderate' ? 'dot-moderate' : 'dot-minor';
        const qaCase = issue.qaId ? state.qaLog.find((c) => c.id === issue.qaId) : null;
        const realVal = qaCase ? qaCase.real : null;
        const realLabel = { no: 'реальная проблема', partial: 'частично / преувеличено', yes: 'ложная тревога' };
        const qaMarkHtml = !issue.qaId ? '' : realVal
          ? `<div class="qa-marked qa-marked-${realVal}">Отмечено: ${realLabel[realVal]} <button class="qa-remark-btn" data-remark="${issue.qaId}">изменить</button></div>`
          : `<div class="qa-mark-buttons" data-qaid="${issue.qaId}">
              <button data-real="no">✅ Реально</button>
              <button data-real="partial">〜 Частично</button>
              <button data-real="yes">❌ Ложная тревога</button>
            </div>`;
        html += `<div class="issue">
          <div class="issue-num">${String(i + 1).padStart(2, '0')}</div>
          <div class="issue-dot ${dotCls}"></div>
          <div class="issue-body">
            <span class="issue-area">${escapeHtml(issue.area)}</span><span class="issue-cat">${escapeHtml(issue.category)}</span>
            <div class="issue-note">${escapeHtml(sanitizeNote(issue.note))}</div>
            ${qaMarkHtml}
          </div>
        </div>`;
      });
    } else if (r.overall_match != null) {
      html += `<div class="issue"><div class="issue-body"><div class="issue-note">Существенных расхождений не найдено.</div></div></div>`;
    }
    resultBox.innerHTML = html;
    resultBox.querySelectorAll('.qa-mark-buttons button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qaId = btn.closest('.qa-mark-buttons').dataset.qaid;
        const c = state.qaLog.find((x) => x.id === qaId);
        if (c) { c.real = btn.dataset.real; saveQaLog(); renderQaPanel(); renderResult(); }
      });
    });
    resultBox.querySelectorAll('.qa-remark-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = state.qaLog.find((x) => x.id === btn.dataset.remark);
        if (c) { c.real = null; saveQaLog(); renderResult(); }
      });
    });
    reportFooter.style.display = 'flex';
  }

  copyReportBtn.addEventListener('click', () => {
    let text = `MATCHPOINT — QC ОТЧЁТ\n${new Date().toLocaleString('ru-RU')}\n${'='.repeat(40)}\n\n`;
    const spec = getSpec();
    const checks = computeSpecChecks(state.stats, spec);
    if (checks.length) {
      text += 'Автоматические проверки ТЗ:\n';
      checks.forEach((c) => { text += `  [${c.ok ? 'OK' : 'FAIL'}] ${c.label}: ${c.actual} (ТЗ: ${c.expected})\n`; });
      text += '\n';
    }
    if (state.result) {
      if (state.result.overall_match != null) text += `Соответствие: ${Math.round(state.result.overall_match)}%\n`;
      text += `${state.result.verdict}\n`;
      (state.result.issues || []).forEach((issue, i) => {
        text += `  ${i + 1}. [${issue.severity.toUpperCase()}] ${issue.area} (${issue.category}): ${sanitizeNote(issue.note)}\n`;
      });
    }
    navigator.clipboard.writeText(text).then(() => {
      copyReportBtn.textContent = '✓ Скопировано';
      setTimeout(() => (copyReportBtn.textContent = 'Скопировать полный отчёт'), 1800);
    }).catch(() => alert('Не удалось скопировать. Отчёт:\n\n' + text));
  });

  resetBtn.addEventListener('click', () => {
    if (!confirm('Сбросить всю сессию (модель, референсы, ТЗ, результаты)?')) return;
    if (state.modelUrl) URL.revokeObjectURL(state.modelUrl);
    Object.assign(state, { modelUrl: null, modelFile: null, stats: null, references: [], turntable: [], result: null, status: 'idle', error: null });
    viewer.removeAttribute('src');
    viewer.style.display = 'none';
    dropzone.style.display = 'block';
    reticle.style.display = 'none';
    zoomControls.style.display = 'none';
    statsFoot.style.display = 'none';
    turntableStrip.innerHTML = '';
    captureBtn.disabled = true;
    [specHeight, specTriangles, specMaterials, specTexRes, specNotes].forEach((el) => { el.value = ''; });
    renderViewsList();
    renderSpecChecks();
    renderResult();
    updateAnalyzeAvailability();
    setStep(1);
  });

  setStep(1);
  renderViewsList();
  renderSpecChecks();
  renderQaPanel();
})();
