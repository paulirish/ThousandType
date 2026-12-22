import decompress from 'wawoff2/decompress';

export async function decompressWoff2(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const result = await decompress(input);
  if (!result) {
    throw new Error('WOFF2 decompression failed');
  }
  return result instanceof Uint8Array ? result : new Uint8Array(result);
}
