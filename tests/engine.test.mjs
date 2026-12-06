import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { WASI } from 'node:wasi';
import { createEngine } from '../src/engine.js';
import { demos } from '../demos.js';

const module = await WebAssembly.compile(await readFile(new URL('../public/engine/sheet.wasm', import.meta.url)));
async function setup(id) {
  const wasi = new WASI({version:'preview1'});
  const instance = await WebAssembly.instantiate(module, wasi.getImportObject());
  wasi.initialize(instance);
  instance.exports.hs_init(0,0);
  const engine = createEngine(instance.exports);
  const put = (k,v) => engine.put(Number(k.slice(1))-1,k.charCodeAt(0)-65,v);
  for(const [k,v] of Object.entries(demos[id].cells)) put(k,v);
  return {engine,put};
}
const deps = (s,k) => s.cells[k].deps.map(d=>d.key);
test('paper figure: INDIRECT changes to a dependency only known at runtime', async()=>{
  const {engine,put}=await setup('indirect');
  let r=engine.rebuild();
  assert.equal(r.cells.B1.value,'10');
  assert.deepEqual(deps(r,'B1'),['C1','A1']);
  put('C1','2');
  r=engine.rebuild();
  assert.equal(r.cells.B1.value,'20');
  assert.deepEqual(deps(r,'B1'),['C1','A2']);
  put('A1','99');
  r=engine.rebuild();
  assert.equal(r.cells.B1.mode,'Reused');
  assert.deepEqual(r.rebuilt,[]);
  put('A2','22');
  assert.equal(engine.rebuild().cells.B1.value,'22');
});
test('conditional branches reverse their build order without a false cycle',async()=>{
  const {engine,put}=await setup('conditional');
  assert.deepEqual(engine.rebuild().rebuilt,['B2','B1']);
  put('C1','2');
  const r=engine.rebuild();
  assert.deepEqual(r.rebuilt,['B1','B2']);
  assert.equal(r.cells.B2.value,'20');
  assert.deepEqual(deps(r,'B2'),['C1','B1']);
  put('C1','1');
  assert.equal(engine.rebuild().cells.B1.value,'10');
});
test('stable intermediate value cuts off downstream rebuilds',async()=>{
  const {engine,put}=await setup('cutoff');
  engine.rebuild();put('A1','123');
  const r=engine.rebuild();
  assert.deepEqual(r.rebuilt,['B1']);
  assert.equal(r.cells.C1.mode,'Reused');
  assert.equal(r.cells.C1.value,'5');
});
test('cycle, invalid reference, division, malformed formula, and Unicode round trip',async()=>{
  const {engine,put}=await setup('cutoff');
  engine.reset();
  for(const [k,v] of Object.entries({A1:'=B1',B1:'=A1',C1:'=INDIRECT("XFE1048576")',D1:'=3/0',E1:'=(3+',F1:'à la carte 🧮',G1:'=1+2*3'})) put(k,v);
  const r=engine.rebuild();
  assert.deepEqual(['A1','B1','C1','D1','E1','F1','G1'].map(k=>r.cells[k].value),['#CYCLE!','#CYCLE!','#REF!','#DIV/0!','#PARSE!','à la carte 🧮','7']);
  put('B1','9');
  assert.equal(engine.rebuild().cells.A1.value,'9');
});

test('sparse cells support distant rows, multi-letter columns, and deletes',async()=>{
  const {engine}=await setup('cutoff');
  engine.reset();
  engine.put(1999,26,'12');
  engine.put(1048575,16383,'16');
  engine.put(0,0,'=AA2000+XFD1048576');
  let r=engine.rebuild();
  assert.equal(r.cells.A1.value,'28');
  assert.equal(r.cells.A1.kind,'number');
  assert.deepEqual(Object.keys(r.cells).sort(),['A1','AA2000','XFD1048576']);
  engine.put(1999,26,'');
  r=engine.rebuild();
  assert.equal(r.cells.A1.value,'16');
  assert.equal(r.cells.AA2000.kind,'blank');
});

test('external Hy scalars can feed formulas, while text and errors retain their types',async()=>{
  const {engine,put}=await setup('cutoff');
  engine.reset();
  put('A1','42');put('B1','=A1+1');put('C1',"'=(not a formula)");
  put('D1','=HYERROR()');put('E1','=D1+1');
  const r=engine.rebuild();
  assert.equal(r.cells.B1.value,'43');
  assert.equal(r.cells.C1.value,'=(not a formula)');
  assert.equal(r.cells.C1.kind,'text');
  assert.equal(r.cells.D1.value,'#HY!');
  assert.equal(r.cells.E1.value,'#HY!');
});
