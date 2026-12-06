// The host only moves UTF-8 strings across the C-ABI. Parsing, fetching,
// scheduling, cache validation, and all result values are computed in Wasm.
export function createEngine(wasm) {
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const memory = () => new Uint8Array(wasm.memory.buffer);
  return {
    reset: () => wasm.sheet_reset(),
    put(row, col, input) {
      const bytes = encoder.encode(Array.from(String(input)).slice(0, 512).join(''));
      const ptr = wasm.sheet_alloc(Math.max(1, bytes.length));
      try {
        memory().set(bytes, ptr);
        wasm.sheet_put(row, col, ptr, bytes.length);
      } finally { wasm.sheet_free(ptr); }
    },
    rebuild() {
      const ptr = wasm.sheet_rebuild();
      try {
        const heap = memory(), end = heap.indexOf(0, ptr);
        if (end === -1) throw new Error('Unterminated engine result');
        return JSON.parse(decoder.decode(heap.subarray(ptr, end)));
      } finally { wasm.sheet_free(ptr); }
    }
  };
}
