import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';
import { createEngine } from './engine.js';

let compiled;
async function compile() {
  const response = await fetch(new URL('engine/sheet.wasm', document.baseURI));
  if (!response.ok) throw new Error('The Wasm engine could not be loaded (' + response.status + ')');
  return WebAssembly.compile(await response.arrayBuffer());
}
export async function loadEngine() {
  const wasi = new WASI([], [], [
    new OpenFile(new File(new Uint8Array())),
    ConsoleStdout.lineBuffered(line => console.info(line)),
    ConsoleStdout.lineBuffered(line => console.warn(line)),
  ]);
  compiled ??= compile();
  const instance = await WebAssembly.instantiate(await compiled, {
    wasi_snapshot_preview1: wasi.wasiImport,
  });
  wasi.initialize(instance);
  instance.exports.hs_init(0, 0);
  return createEngine(instance.exports);
}
