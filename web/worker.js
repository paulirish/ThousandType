import opentype from 'opentype.js';
import DigitGrouper from '../src/digitgrouper.js';

const WOFF2_SIGNATURE = 0x774f4632; // 'wOF2'
const TTC_SIGNATURE = 0x74746366; // 'ttcf'
const CFF_SIGNATURE = 0x4f54544f; // 'OTTO'
const WOFF1_SIGNATURE = 0x774f4646; // 'wOFF'

const UNDERSCORE_ONLY_FEATURES = { space: null, underscore: 'calt' };

function readSignature(buffer) {
  if (buffer.byteLength < 4) return 0;
  return new DataView(buffer).getUint32(0, false);
}

function getFontName(names, property) {
  if (!names) return '';
  for (const platform of ['windows', 'macintosh', 'unicode']) {
    const record = names[platform]?.[property];
    if (!record) continue;
    if (typeof record === 'string' && record.trim()) return record.trim();
    if (typeof record.en === 'string' && record.en.trim()) return record.en.trim();
    const first = Object.values(record).find((v) => typeof v === 'string' && v.trim());
    if (first) return first.trim();
  }
  return '';
}

function hasAnyDigitGlyph(font) {
  for (let d = 0; d <= 9; d += 1) {
    if (font.charToGlyphIndex(String(d)) !== 0) return true;
  }
  return false;
}

function detectInputFormat(sig) {
  if (sig === WOFF2_SIGNATURE) return 'woff2';
  if (sig === WOFF1_SIGNATURE) return 'woff';
  if (sig === CFF_SIGNATURE) return 'otf';
  return 'ttf';
}

function postReply(message, transfer = []) {
  globalThis.postMessage(message, transfer);
}

async function handlePatch(msg) {
  const rawBuffer = msg.bytes;
  const sig = readSignature(rawBuffer);

  if (sig === TTC_SIGNATURE) {
    throw new Error(
      'TrueType Collection (.ttc) files contain multiple fonts and are not supported. Drop a single .ttf, .otf, .woff, or .woff2 file.',
    );
  }

  const inputFormat = detectInputFormat(sig);
  const start = performance.now();

  let workingBuffer = rawBuffer;
  if (inputFormat === 'woff2') {
    const { decompressWoff2 } = await import('./woff2.js');
    const decompressed = await decompressWoff2(new Uint8Array(rawBuffer));
    workingBuffer = decompressed.buffer.slice(
      decompressed.byteOffset,
      decompressed.byteOffset + decompressed.byteLength,
    );
  }

  let origFont;
  try {
    origFont = opentype.parse(workingBuffer);
  } catch (err) {
    throw new Error(`Could not parse font "${msg.fileName}": ${err.message || err}`);
  }

  const origFamily =
    getFontName(origFont.names, 'preferredFamily') || getFontName(origFont.names, 'fontFamily');
  const origPs = getFontName(origFont.names, 'postScriptName');
  const origFull = getFontName(origFont.names, 'fullName');

  if (
    DigitGrouper.isIconFont(origFamily) ||
    DigitGrouper.isIconFont(origPs) ||
    DigitGrouper.isIconFont(origFull)
  ) {
    throw new Error(
      `"${origFamily || msg.fileName}" looks like an icon font, so skipping it.`,
    );
  }

  if (!hasAnyDigitGlyph(origFont)) {
    throw new Error(
      `"${origFamily || msg.fileName}" has no digit glyphs (0–9), so there is nothing to group.`,
    );
  }

  const monospaced = DigitGrouper.isFontMonospaced(origFont);
  const patchedBuffer = DigitGrouper.patchFont(workingBuffer, {
    renameSuffix: 'TT',
    terminal: monospaced,
    features: UNDERSCORE_ONLY_FEATURES,
  });
  const elapsedMs = performance.now() - start;

  const patchedFont = opentype.parse(patchedBuffer);
  const rawFamilyName =
    getFontName(patchedFont.names, 'preferredFamily') ||
    getFontName(patchedFont.names, 'fontFamily') ||
    (origFamily ? `${origFamily} TT` : 'ThousandType Font');
  const familyName =
    rawFamilyName.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim() ||
    'ThousandType Font';
  const outputFormat = readSignature(patchedBuffer) === CFF_SIGNATURE ? 'otf' : 'ttf';

  const transferCopy = patchedBuffer.slice(0);
  postReply(
    {
      type: 'patched',
      id: msg.id,
      purpose: msg.purpose,
      fileName: msg.fileName,
      fontBuffer: transferCopy,
      stats: {
        familyName,
        monospaced,
        inputFormat,
        outputFormat,
        sfntBytes: workingBuffer.byteLength,
        patchedBytes: patchedBuffer.byteLength,
        elapsedMs,
      },
    },
    [transferCopy],
  );
}

globalThis.addEventListener('message', (event) => {
  const msg = event.data;
  const run = async () => {
    try {
      if (msg?.type === 'patch') {
        await handlePatch(msg);
      } else {
        throw new Error(`Unknown worker message: ${String(msg?.type)}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      postReply({ type: 'error', id: msg?.id, purpose: msg?.purpose, message });
    }
  };
  void run();
});
