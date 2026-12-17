// ThousandType demo: patches two open fonts in the browser and wires up the UI.
// globalThis.DigitGrouper, opentype and wawoff2 are loaded by classic scripts in index.html.

const { DigitGrouper } = globalThis;
const $ = (sel) => document.querySelector(sel);

const EXT_BY_SIGNATURE = new Map([
  [0x00010000, 'ttf'],
  [0x74727565, 'ttf'],
  [0x4F54544F, 'otf'],
  [0x774F4646, 'woff'],
]);

// The library logs perf and debug info; keep the demo console clean.
async function quietly(fn) {
  const { log } = console;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return res.arrayBuffer();
}

async function addFace(family, buffer, descriptors = {}) {
  const face = new FontFace(family, buffer, descriptors);
  await face.load();
  document.fonts.add(face);
  return face;
}

async function loadDemoFonts() {
  const [sans, mono] = await Promise.all([
    fetchBuffer('fonts/Roboto-Regular.ttf'),
    fetchBuffer('fonts/JetBrainsMono-Regular.ttf'),
  ]);
  const [sansPatched, monoPatched] = await quietly(() => [
    DigitGrouper.patchFont(sans.slice(0)),
    DigitGrouper.patchFont(mono.slice(0), { terminal: true }),
  ]);
  await Promise.all([
    addFace('TT Sans Original', sans),
    addFace('TT Sans', sansPatched),
    addFace('TT Mono Original', mono),
    addFace('TT Mono', monoPatched),
  ]);
  document.documentElement.classList.add('fonts-ready');
}

// A live number: proves grouping is just rendering, applied to whatever text is there.
function startTicker() {
  const el = $('#ticker');
  const start = performance.now();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0;
  const bytesPerMs = 137_438.953; // ~1.1 Gbit/s
  const frame = (now) => {
    if (!reduceMotion.matches || now - last > 1000) {
      el.textContent = String(Math.floor((now - start) * bytesPerMs));
      last = now;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Show exactly what lands on the clipboard when a number is selected.
function wireSelectionReadout() {
  const out = $('#selection-readout');
  document.addEventListener('selectionchange', () => {
    const text = String(getSelection()).trim();
    if (/\d{5,}/.test(text) && text.length < 80) {
      out.textContent = JSON.stringify(text);
    }
  });
}

// ---- Patch-your-own-font ----

let userSource = null; // { name, buffer }
let faceCounter = 0;
let currentDownloadUrl = null;

function setError(message) {
  const el = $('#patch-error');
  el.hidden = !message;
  el.textContent = message || '';
}

async function patchUserFont() {
  if (!userSource) return;
  const terminal = $('#terminal-mode').checked;
  const status = $('#patch-status');
  status.textContent = 'Patching…';
  setError('');

  try {
    const t0 = performance.now();
    const input = userSource.buffer.slice(0);
    const patched = await quietly(() =>
      DigitGrouper.patchFontAsync(input, { terminal, renameSuffix: 'TT' })
    );
    const ms = Math.round(performance.now() - t0);

    // The library hands back its input untouched for icon fonts / fonts without digits.
    if (patched === input) {
      status.textContent = 'This font was skipped: it looks like an icon font or has no digits.';
      $('#download').hidden = true;
      return;
    }

    const n = ++faceCounter;
    const family = `TT User ${n}`;
    await addFace(family, patched);
    $('#user-preview').style.fontFamily = `"${family}", var(--ui)`;

    const ext = EXT_BY_SIGNATURE.get(new DataView(patched).getUint32(0)) || 'ttf';
    const base = userSource.name.replace(/\.(ttf|otf|woff2?)$/i, '');
    if (currentDownloadUrl) URL.revokeObjectURL(currentDownloadUrl);
    currentDownloadUrl = URL.createObjectURL(new Blob([patched], { type: `font/${ext}` }));
    const link = $('#download');
    link.href = currentDownloadUrl;
    link.download = `${base}-TT.${ext}`;
    link.hidden = false;

    const kb = (patched.byteLength / 1024).toFixed(0);
    status.textContent = `Patched ${userSource.name} in ${ms} ms (${kb} KB, ${terminal ? 'terminal mode' : 'standard mode'}). Installed name gets a “TT” suffix.`;
  } catch (err) {
    status.textContent = '';
    setError(`Couldn't patch this font: ${err.message}`);
  }
}

async function acceptFile(file) {
  if (!file) return;
  setError('');
  try {
    let buffer = await file.arrayBuffer();
    userSource = { name: file.name, buffer };

    // Default terminal mode on for monospace fonts.
    let sfnt = buffer;
    if (new DataView(buffer).getUint32(0) === 0x774F4632) {
      const out = await globalThis.wawoff2.decompress(buffer);
      sfnt = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    }
    try {
      $('#terminal-mode').checked = DigitGrouper.isFontMonospaced(opentype.parse(sfnt));
    } catch {
      $('#terminal-mode').checked = false;
    }

    $('#patch-result').hidden = false;
    await patchUserFont();
  } catch (err) {
    setError(`Couldn't read ${file.name}: ${err.message}`);
  }
}

function wirePatcher() {
  const zone = $('#dropzone');
  const input = $('#font-input');
  input.addEventListener('change', () => acceptFile(input.files[0]));
  $('#terminal-mode').addEventListener('change', patchUserFont);

  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    acceptFile(e.dataTransfer.files[0]);
  });
}

wireSelectionReadout();
wirePatcher();
startTicker();
loadDemoFonts().catch((err) => {
  console.error(err);
  document.documentElement.classList.add('fonts-ready');
});
