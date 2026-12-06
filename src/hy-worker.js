import bridge from './hy-console.py?raw';

const CDN = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
let runtime, hasPandas = false;

async function boot(packageBase) {
  const {loadPyodide} = await import(/* @vite-ignore */ CDN + 'pyodide.mjs');
  const py = await loadPyodide({ indexURL:CDN });
  await py.loadPackage('micropip');
  py.globals.set('_wheels', JSON.stringify(['funcparserlib-1.0.1-py2.py3-none-any.whl', 'hy-1.3.1-py3-none-any.whl'].map(f=>new URL(f,packageBase).href)));
  await py.runPythonAsync('import json, micropip\nawait micropip.install(json.loads(_wheels), deps=False)');
  py.runPython(bridge);
  return py;
}

self.onmessage = async ({data}) => {
  const {id, source, workbook, active, pandas, packageBase} = data;
  try {
    runtime ??= boot(packageBase);
    const py = await runtime;
    if (pandas && !hasPandas) {
      await py.loadPackage('pandas');
      hasPandas = true;
    }
    const call = py.globals.get('run_hy');
    try {
      self.postMessage({id,...JSON.parse(call(source, JSON.stringify(workbook), active, pandas))});
    } finally { call.destroy(); }
  } catch (error) {
    self.postMessage({id,error:String(error.message||error).slice(0,1000),edits:[]});
  }
};
