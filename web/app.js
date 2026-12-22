const FONT_PRESETS = {
  'fira-code': {
    label: 'Fira Code',
    fileName: 'FiraCode-Variable.ttf',
    url: './fonts/FiraCode-Variable.ttf',
    defaultFamily: 'Fira Code TT',
  },
  inconsolata: {
    label: 'Inconsolata',
    fileName: 'Inconsolata-Variable.ttf',
    url: './fonts/Inconsolata-Variable.ttf',
    defaultFamily: 'Inconsolata TT',
  },
  'source-code-pro': {
    label: 'Source Code Pro',
    fileName: 'SourceCodePro-Variable.ttf',
    url: './fonts/SourceCodePro-Variable.ttf',
    defaultFamily: 'Source Code Pro TT',
  },
  'jetbrains-mono': {
    label: 'JetBrains Mono',
    fileName: 'JetBrainsMono-Regular.ttf',
    url: './fonts/JetBrainsMono-Regular.ttf',
    defaultFamily: 'JetBrains Mono TT',
  },
  'ibm-plex-mono': {
    label: 'IBM Plex Mono',
    fileName: 'IBMPlexMono-Regular.ttf',
    url: './fonts/IBMPlexMono-Regular.ttf',
    defaultFamily: 'IBM Plex Mono TT',
  },
  'roboto-mono': {
    label: 'Roboto Mono',
    fileName: 'RobotoMono-Variable.ttf',
    url: './fonts/RobotoMono-Variable.ttf',
    defaultFamily: 'Roboto Mono TT',
  },
  roboto: {
    label: 'Roboto',
    fileName: 'Roboto-Regular.ttf',
    url: './fonts/Roboto-Regular.ttf',
    defaultFamily: 'Roboto TT',
  },
  'noto-serif': {
    label: 'Noto Serif',
    fileName: 'NotoSerif-Regular.ttf',
    url: './fonts/NotoSerif-Regular.ttf',
    defaultFamily: 'Noto Serif TT',
  },
};

const MONO_SPECIMEN = [
  '$ ls -l /var/log/app/',
  '-rw-r--r--  1 ops  48291040  20260531  access.log',
  '-rw-r--r--  1 ops   1048576  20260530  errors.log',
  '-rw-r--r--  1 ops 128450912  20260529  trace.bin',
  '',
  'export const LIMITS = {',
  '  maxUploadBytes: 52428800,',
  '  dailyQuota:     1000000000,',
  '  port:           8080,',
  '};',
  'const isLarge = (n: number) => n >= 100000 && n !== 2026;',
].join('\n');

const PROP_SPECIMEN = [
  'Q4 2026 Performance Summary (Snapshot 20260531)',
  '',
  'Monthly Active Users: 2840192 (+18.4% YoY)',
  'Requests Served: 14829500000 (99.98% uptime)',
  'Total Revenue: $4892000 (Target: $4500000)',
  'Cache Entries: 16777216 (Avg size: 4096 B)',
].join('\n');

const CUSTOM_OPTION_VALUE = '__custom__';
const supportsUntilFound = 'onbeforematch' in document;

function getEl(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el;
}

const dom = {
  heroDemo: getEl('hero-demo'),
  heroBeforeBtn: getEl('hero-before-btn'),
  heroAfterBtn: getEl('hero-after-btn'),
  heroCopyProofBtn: getEl('hero-copy-proof-btn'),
  extPreview: getEl('ext-preview'),
  extBeforeBtn: getEl('ext-before-btn'),
  extAfterBtn: getEl('ext-after-btn'),
  fontSelect: getEl('font-select'),
  fileInput: getEl('font-file-input'),
  uploadFontBtn: getEl('upload-font-btn'),
  patcherError: getEl('patcher-error'),
  patcherErrorText: getEl('patcher-error-text'),
  dismissErrorBtn: getEl('dismiss-error-btn'),
  studioStage: getEl('studio-stage'),
  specimenShell: getEl('specimen-shell'),
  editor: getEl('editor'),
  resetSampleBtn: getEl('reset-sample-btn'),
  specimenBeforeBtn: getEl('specimen-before-btn'),
  specimenAfterBtn: getEl('specimen-after-btn'),
  stageStatus: getEl('stage-status'),
  downloadBtn: getEl('download-btn'),
  installIntroMono: getEl('install-intro-mono'),
  installIntroProp: getEl('install-intro-prop'),
  installMono: getEl('install-mono'),
  installProp: getEl('install-prop'),
  installFilename: getEl('install-filename'),
  installFamilyLabel: getEl('install-family-label'),
  propInstallNote: getEl('prop-install-note'),
  appTablist: getEl('app-tablist'),
  snippetVscode: getEl('snippet-vscode'),
  snippetGhostty: getEl('snippet-ghostty'),
  snippetIterm2: getEl('snippet-iterm2'),
  snippetKitty: getEl('snippet-kitty'),
  snippetWezterm: getEl('snippet-wezterm'),
  dragOverlay: getEl('drag-overlay'),
};

const appTabs = Array.from(dom.appTablist.querySelectorAll('.app-tab'));
const appPanels = appTabs.map((tab) => getEl(tab.dataset.panel));

const state = {
  activePresetId: 'fira-code',
  activeFileName: FONT_PRESETS['fira-code'].fileName,
  familyName: FONT_PRESETS['fira-code'].defaultFamily,
  monospaced: true,
  specimenGrouped: true,
  sampleDirty: false,
  activeAppTabId: 'tab-vscode',
  selectionToken: 0,
  nextRequestId: 1,
  latestPatcherBuildId: 0,
  lastPatchedBytes: null,
  lastStats: null,
  activeFontFace: null,
  heroFontStarted: false,
  heroFontFace: null,
  extFontFace: null,
  fontSwapCounter: 0,
};

const presetFontCache = new Map();
const pendingPatchMeta = new Map();
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let dragDepth = 0;

function slugifyFileName(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'thousandtype-font';
}

function escapeCssSingleQuoted(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function escapeDoubleQuoted(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function outputExt() {
  return state.lastStats?.outputFormat === 'otf' ? 'otf' : 'ttf';
}

function outputMime() {
  return outputExt() === 'otf' ? 'font/otf' : 'font/ttf';
}

async function fetchPresetBytes(presetId) {
  const preset = FONT_PRESETS[presetId];
  if (!preset) throw new Error(`Unknown preset: ${presetId}`);
  const cached = presetFontCache.get(presetId);
  if (cached) return cached;
  const res = await fetch(preset.url);
  if (!res.ok) throw new Error(`Failed to fetch ${preset.label} (${res.status})`);
  const bytes = await res.arrayBuffer();
  presetFontCache.set(presetId, bytes);
  return bytes;
}

function showError(message) {
  dom.patcherErrorText.textContent = message;
  dom.patcherError.hidden = false;
}

function hideError() {
  dom.patcherError.hidden = true;
  dom.patcherErrorText.textContent = '';
}

function setCustomSelectOption(fileName) {
  let opt = dom.fontSelect.querySelector(`option[value="${CUSTOM_OPTION_VALUE}"]`);
  if (!opt) {
    opt = document.createElement('option');
    opt.value = CUSTOM_OPTION_VALUE;
    dom.fontSelect.prepend(opt);
  }
  opt.textContent = `${fileName} (yours)`;
  dom.fontSelect.value = CUSTOM_OPTION_VALUE;
}

function removeCustomSelectOption() {
  dom.fontSelect.querySelector(`option[value="${CUSTOM_OPTION_VALUE}"]`)?.remove();
}

function syncSelectToCommittedState() {
  if (state.activePresetId) {
    removeCustomSelectOption();
    dom.fontSelect.value = state.activePresetId;
  } else {
    setCustomSelectOption(state.activeFileName);
  }
}

function setSpecimenGrouped(grouped) {
  state.specimenGrouped = grouped;
  dom.specimenBeforeBtn.setAttribute('aria-pressed', String(!grouped));
  dom.specimenAfterBtn.setAttribute('aria-pressed', String(grouped));
  document.documentElement.style.setProperty('--preview-features', grouped ? '"calt" 1' : '"calt" 0');
}

function loadDefaultSpecimen(monospaced) {
  state.sampleDirty = false;
  dom.resetSampleBtn.hidden = true;
  dom.editor.value = monospaced ? MONO_SPECIMEN : PROP_SPECIMEN;
}

function renderDownloadAndInstall() {
  const family = state.familyName;
  const ext = outputExt();
  const downloadFileName = `${slugifyFileName(family)}.${ext}`;

  dom.downloadBtn.textContent = `Download ${family}.${ext}`;
  if (state.lastStats) {
    const outKb = Math.round(state.lastStats.patchedBytes / 1024);
    const deltaKb = Math.round((state.lastStats.patchedBytes - state.lastStats.sfntBytes) / 1024);
    const deltaText = deltaKb <= 0 ? '~0 KB' : `+${deltaKb} KB`;
    dom.downloadBtn.title = `${downloadFileName} · ${outKb} KB (${deltaText} vs original)`;
  }

  dom.installIntroMono.hidden = !state.monospaced;
  dom.installIntroProp.hidden = state.monospaced;
  dom.installMono.hidden = !state.monospaced;
  dom.installProp.hidden = state.monospaced;

  if (state.monospaced) {
    const cssSingle = escapeCssSingleQuoted(family);
    const dq = escapeDoubleQuoted(family);

    dom.installFilename.textContent = downloadFileName;
    dom.installFamilyLabel.textContent = family;

    dom.snippetVscode.textContent = [
      '// settings.json (VS Code / Cursor)',
      `  "editor.fontFamily": ${JSON.stringify(`'${cssSingle}', monospace`)},`,
      '  "editor.fontLigatures": true,',
      `  "terminal.integrated.fontFamily": ${JSON.stringify(`'${cssSingle}'`)}`,
    ].join('\n');

    dom.snippetGhostty.textContent = `# ~/.config/ghostty/config\nfont-family = ${family}`;
    dom.snippetKitty.textContent = `# ~/.config/kitty/kitty.conf\nfont_family ${family}`;
    dom.snippetWezterm.textContent = `-- ~/.wezterm.lua\nconfig.font = wezterm.font("${dq}")`;

    dom.snippetIterm2.replaceChildren(
      'Open ',
      Object.assign(document.createElement('strong'), { textContent: 'Settings → Profiles → Text → Font' }),
      ', pick ',
      Object.assign(document.createElement('strong'), { textContent: family }),
      ', and check ',
      Object.assign(document.createElement('strong'), { textContent: 'Use ligatures' }),
      '.',
    );
  } else {
    dom.installIntroProp.replaceChildren(
      "Heads up: proportional fonts don't really work in terminals, so install ",
      Object.assign(document.createElement('code'), { textContent: downloadFileName }),
      ' for local docs or design apps instead.',
    );
    dom.propInstallNote.replaceChildren(
      Object.assign(document.createElement('strong'), { textContent: family }),
      ' is a proportional font (double-click ',
      Object.assign(document.createElement('code'), { textContent: downloadFileName }),
      ' to install it locally). If you want automatic grouping on websites, grab the ',
      Object.assign(document.createElement('a'), { href: '#extension', textContent: 'Chrome extension' }),
      ' below.',
    );
  }
}

function activateAppTab(tabId, { focus = false } = {}) {
  state.activeAppTabId = tabId;
  for (let i = 0; i < appTabs.length; i += 1) {
    const tab = appTabs[i];
    const panel = appPanels[i];
    const selected = tab.id === tabId;
    tab.setAttribute('aria-selected', String(selected));
    if (selected) {
      tab.setAttribute('focusgroupstart', '');
      panel.hidden = false;
      panel.removeAttribute('hidden');
    } else {
      tab.removeAttribute('focusgroupstart');
      if (supportsUntilFound) {
        panel.setAttribute('hidden', 'until-found');
      } else {
        panel.hidden = true;
      }
    }
    if (!('focusGroup' in HTMLElement.prototype)) {
      tab.tabIndex = selected ? 0 : -1;
    }
    if (selected && focus) {
      tab.focus();
    }
  }
}

function requestPatch(purpose, fileName, bytes, meta = null) {
  const id = state.nextRequestId;
  state.nextRequestId += 1;
  if (purpose === 'patcher') {
    state.latestPatcherBuildId = id;
    if (meta) pendingPatchMeta.set(id, meta);
    dom.studioStage.dataset.buildState = 'compiling';
    dom.stageStatus.dataset.state = 'compiling';
    dom.stageStatus.textContent = 'Patching…';
    dom.downloadBtn.disabled = true;
  }
  const transfer = bytes.slice(0);
  worker.postMessage({ type: 'patch', id, purpose, fileName, bytes: transfer }, [transfer]);
  return id;
}

async function selectPreset(presetId) {
  hideError();
  state.selectionToken += 1;
  const token = state.selectionToken;
  state.latestPatcherBuildId = state.nextRequestId;
  state.nextRequestId += 1;

  const preset = FONT_PRESETS[presetId];
  if (!preset) return;

  dom.stageStatus.textContent = `Loading ${preset.label}…`;

  try {
    const bytes = await fetchPresetBytes(presetId);
    if (token !== state.selectionToken) return;
    requestPatch('patcher', preset.fileName, bytes, { presetId, fileName: preset.fileName });
  } catch (err) {
    if (token !== state.selectionToken) return;
    restorePatcherAfterError(err instanceof Error ? err.message : String(err));
  }
}

async function handleUploadedFile(file) {
  hideError();
  state.selectionToken += 1;
  const token = state.selectionToken;
  state.latestPatcherBuildId = state.nextRequestId;
  state.nextRequestId += 1;

  try {
    const bytes = await file.arrayBuffer();
    if (token !== state.selectionToken) return;
    requestPatch('patcher', file.name, bytes, { presetId: null, fileName: file.name });
  } catch (err) {
    if (token !== state.selectionToken) return;
    restorePatcherAfterError(
      `Could not read "${file.name}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function registerRuntimeFont(prefix, bytes) {
  state.fontSwapCounter += 1;
  const family = `${prefix}_${state.fontSwapCounter}`;
  const face = new FontFace(family, bytes);
  await face.load();
  document.fonts.add(face);
  return face;
}

function initHeroFontOnce(bytes) {
  if (state.heroFontStarted) return;
  state.heroFontStarted = true;
  void registerRuntimeFont('ThousandTypeHero', bytes.slice())
    .then((heroFace) => {
      state.heroFontFace = heroFace;
      document.documentElement.style.setProperty(
        '--hero-font-family',
        `"${heroFace.family}", ui-monospace, SFMono-Regular, Menlo, monospace`,
      );
      dom.heroDemo.dataset.ready = 'true';
    })
    .catch(() => {
      state.heroFontStarted = false;
    });
}

function restorePatcherAfterError(message) {
  syncSelectToCommittedState();
  dom.downloadBtn.disabled = state.lastPatchedBytes === null;
  dom.stageStatus.dataset.state = state.lastPatchedBytes ? 'ready' : 'error';
  dom.stageStatus.textContent = state.lastPatchedBytes ? 'Kept your previous font' : 'Patch error';
  dom.studioStage.dataset.buildState = state.lastPatchedBytes ? 'ready' : 'error';
  showError(message);
}

async function applyWorkerPatch(msg) {
  const meta = pendingPatchMeta.get(msg.id);
  pendingPatchMeta.delete(msg.id);
  const bytes = new Uint8Array(msg.fontBuffer);

  if (msg.purpose === 'ext-preview') {
    const face = await registerRuntimeFont('ThousandTypeExt', bytes);
    if (state.extFontFace) document.fonts.delete(state.extFontFace);
    state.extFontFace = face;
    document.documentElement.style.setProperty(
      '--ext-font-family',
      `"${face.family}", system-ui, -apple-system, sans-serif`,
    );
    return;
  }

  if (meta?.presetId === 'fira-code' && !state.heroFontStarted) {
    initHeroFontOnce(bytes);
  }

  if (msg.id !== state.latestPatcherBuildId) return;

  hideError();
  const face = await registerRuntimeFont('ThousandTypeLive', bytes);
  if (msg.id !== state.latestPatcherBuildId) {
    document.fonts.delete(face);
    return;
  }

  if (state.activeFontFace) document.fonts.delete(state.activeFontFace);
  state.activeFontFace = face;

  const fallbackStack = msg.stats.monospaced
    ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
    : 'system-ui, -apple-system, sans-serif';
  document.documentElement.style.setProperty(
    '--preview-font-family',
    `"${face.family}", ${fallbackStack}`,
  );

  const prevMonospaced = state.monospaced;
  if (meta) {
    state.activePresetId = meta.presetId;
    state.activeFileName = meta.fileName;
  }
  state.monospaced = msg.stats.monospaced;
  state.familyName = msg.stats.familyName;
  state.lastPatchedBytes = bytes;
  state.lastStats = msg.stats;
  syncSelectToCommittedState();

  dom.studioStage.dataset.kind = state.monospaced ? 'mono' : 'prop';
  dom.specimenShell.dataset.kind = state.monospaced ? 'mono' : 'prop';

  if (prevMonospaced !== state.monospaced && !state.sampleDirty) {
    loadDefaultSpecimen(state.monospaced);
  }

  renderDownloadAndInstall();

  const ms = Math.max(1, Math.round(msg.stats.elapsedMs));
  dom.stageStatus.dataset.state = 'ready';
  dom.stageStatus.textContent = `Patched in ${ms}ms`;
  dom.studioStage.dataset.buildState = 'ready';
  dom.downloadBtn.disabled = false;
}

worker.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg.type === 'patched') {
    void applyWorkerPatch(msg).catch((err) => {
      if (msg.purpose !== 'patcher' || msg.id !== state.latestPatcherBuildId) return;
      restorePatcherAfterError(
        `Failed to load patched font: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
    return;
  }

  if (msg.type === 'error' && msg.purpose === 'patcher') {
    pendingPatchMeta.delete(msg.id);
    if (msg.id !== state.latestPatcherBuildId) return;
    restorePatcherAfterError(msg.message);
  }
});

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

function triggerDownload() {
  if (!state.lastPatchedBytes) return;
  const blob = new Blob([state.lastPatchedBytes.slice().buffer], { type: outputMime() });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugifyFileName(state.familyName)}.${outputExt()}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function installAppTabs() {
  const nativeFocusgroup = 'focusGroup' in HTMLElement.prototype;
  if (!nativeFocusgroup) {
    dom.appTablist.setAttribute('role', 'tablist');
    appTabs.forEach((tab) => {
      tab.setAttribute('role', 'tab');
      tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
    });
  }

  appTabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateAppTab(tab.id));
    tab.addEventListener('focus', () => {
      if (state.activeAppTabId !== tab.id) activateAppTab(tab.id);
    });
    if (!nativeFocusgroup) {
      tab.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const nextIdx =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? appTabs.length - 1
              : (idx + (e.key === 'ArrowLeft' ? -1 : 1) + appTabs.length) % appTabs.length;
        activateAppTab(appTabs[nextIdx].id, { focus: true });
      });
    }
  });

  appPanels.forEach((panel, idx) => {
    panel.addEventListener('beforematch', () => activateAppTab(appTabs[idx].id));
  });
}

function wireEvents() {
  // Hero in-place Fira Code / Fira Code TT toggle
  const setHeroGrouped = (grouped) => {
    dom.heroDemo.dataset.grouped = String(grouped);
    dom.heroBeforeBtn.setAttribute('aria-pressed', String(!grouped));
    dom.heroAfterBtn.setAttribute('aria-pressed', String(grouped));
  };
  dom.heroBeforeBtn.addEventListener('click', () => setHeroGrouped(false));
  dom.heroAfterBtn.addEventListener('click', () => setHeroGrouped(true));

  // Hero copy-paste proof button (fixed-width grid stack avoids row-wrap layout shift)
  const copyProofIdle = dom.heroCopyProofBtn.querySelector('.copy-proof-idle');
  const copyProofDone = dom.heroCopyProofBtn.querySelector('.copy-proof-done');
  let copyProofTimer = 0;
  dom.heroCopyProofBtn.addEventListener('click', () => {
    void copyText('1048576').then((ok) => {
      window.clearTimeout(copyProofTimer);
      copyProofDone.textContent = ok ? 'Copied 1048576 ✓' : 'Copy failed';
      dom.heroCopyProofBtn.dataset.copied = 'true';
      copyProofIdle.setAttribute('aria-hidden', 'true');
      copyProofDone.removeAttribute('aria-hidden');
      copyProofTimer = window.setTimeout(() => {
        dom.heroCopyProofBtn.dataset.copied = 'false';
        copyProofIdle.removeAttribute('aria-hidden');
        copyProofDone.setAttribute('aria-hidden', 'true');
      }, 1800);
    });
  });

  // Extension proportional preview Before / After
  const setExtGrouped = (grouped) => {
    dom.extPreview.dataset.grouped = String(grouped);
    dom.extBeforeBtn.setAttribute('aria-pressed', String(!grouped));
    dom.extAfterBtn.setAttribute('aria-pressed', String(grouped));
  };
  dom.extBeforeBtn.addEventListener('click', () => setExtGrouped(false));
  dom.extAfterBtn.addEventListener('click', () => setExtGrouped(true));

  // Patcher font select + upload
  dom.fontSelect.addEventListener('change', () => {
    const val = dom.fontSelect.value;
    if (val !== CUSTOM_OPTION_VALUE) {
      void selectPreset(val);
    }
  });

  dom.uploadFontBtn.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', () => {
    const file = dom.fileInput.files?.[0];
    dom.fileInput.value = '';
    if (file) void handleUploadedFile(file);
  });

  dom.dismissErrorBtn.addEventListener('click', hideError);

  // Full-window drag & drop
  const clearDragOverlay = () => {
    dragDepth = 0;
    dom.dragOverlay.hidden = true;
  };

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    dom.dragOverlay.hidden = false;
  });

  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dom.dragOverlay.hidden = true;
  });

  window.addEventListener('dragend', clearDragOverlay);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.dragOverlay.hidden) clearDragOverlay();
  });

  window.addEventListener('drop', (e) => {
    e.preventDefault();
    clearDragOverlay();
    const file = e.dataTransfer?.files[0];
    if (file) {
      void handleUploadedFile(file);
      getEl('patch').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // Specimen Before / After & edit reset
  dom.specimenBeforeBtn.addEventListener('click', () => setSpecimenGrouped(false));
  dom.specimenAfterBtn.addEventListener('click', () => setSpecimenGrouped(true));
  dom.resetSampleBtn.addEventListener('click', () => loadDefaultSpecimen(state.monospaced));
  dom.editor.addEventListener('input', () => {
    state.sampleDirty = true;
    dom.resetSampleBtn.hidden = false;
  });

  // Single primary download button
  dom.downloadBtn.addEventListener('click', triggerDownload);

  // Per-code-block copy buttons
  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    const origAriaLabel = btn.getAttribute('aria-label') || 'Copy';
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      const text = target?.textContent || '';
      void copyText(text).then((ok) => {
        btn.textContent = ok ? 'Copied ✓' : 'Failed';
        btn.setAttribute('aria-label', ok ? 'Copied to clipboard' : 'Copy failed');
        window.setTimeout(() => {
          btn.textContent = 'Copy';
          btn.setAttribute('aria-label', origAriaLabel);
        }, 1500);
      });
    });
  });

  installAppTabs();
}

async function initExtensionPreviewFont() {
  try {
    const bytes = await fetchPresetBytes('roboto');
    requestPatch('ext-preview', FONT_PRESETS.roboto.fileName, bytes);
  } catch {
    // Non-fatal: preview falls back to system UI font
  }
}

function init() {
  loadDefaultSpecimen(true);
  setSpecimenGrouped(true);
  renderDownloadAndInstall();
  activateAppTab(state.activeAppTabId);
  wireEvents();

  void selectPreset('fira-code');
  void initExtensionPreviewFont();
}

init();
