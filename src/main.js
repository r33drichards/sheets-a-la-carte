import { AllCommunityModule, ModuleRegistry, createGrid, themeQuartz } from 'ag-grid-community';
import { demos } from '../demos.js';
import { loadEngine } from './browser-wasm.js';
import { colName, label, parseAddress, MAX_ROWS, MAX_COLS } from './address.js';
import './style.css';

ModuleRegistry.registerModules([AllCommunityModule]);
const $=id=>document.getElementById(id);
const el=(tag,text,klass)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(klass)n.className=klass;return n;};
const STORE='sheets-a-la-carte/v2', LEGACY='sheets-a-la-carte/v1', LIMIT=8;
const sheets=new Map();
const current=()=>sheets.get(active);
const clean=v=>Array.from(String(v??'')).slice(0,512).join('');
const validCells=maybe=>Object.fromEntries(Object.entries(maybe||{}).filter(([k,v])=>{
  const a=parseAddress(k);return a&&k===label(...a)&&typeof v==='string'&&v.length<=1024&&v!=='';
}));
let active, selected='A1', revision=0, nextSheet=1, numRows=200, numCols=26, grid, growQueued=false;
const blank=()=>({cells:{},hyValues:{},example:null,engine:null,result:{cells:{},rebuilt:[]}});
const hyBody=raw=>/^=hy(?:\s+|$)/i.test(raw) ? raw.replace(/^=hy\s*/i,'') : null;
const forEngine=(w,k,raw)=>hyBody(raw)===null ? raw : w.hyValues[k]??'';
function readStore(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function save(){
  try{
    localStorage.setItem(STORE,JSON.stringify({active,nextSheet,sheets:[...sheets].map(([name,w])=>({name,cells:w.cells,hyValues:w.hyValues,example:w.example}))}));
    $('save-status').textContent='Saved in this browser';
  }catch{$('save-status').textContent='Not saved: browser storage unavailable or full';}
}

class CellEditor {
  init(p){
    this.input=el('input',undefined,'cell-editor');
    this.input.maxLength=512;
    const k=p.column.getColId()+(p.data.row+1);
    this.input.setAttribute('aria-label','Edit '+k);
    this.initial=p.eventKey?.length===1;
    this.input.value=this.initial?p.eventKey:(current().cells[k]||'');
  }
  getGui(){return this.input;}
  afterGuiAttached(){this.input.focus();if(!this.initial)this.input.select();}
  getValue(){return this.input.value;}
}
function columns(){
  return [
    {colId:'rowLabel',headerName:'#',width:55,minWidth:55,maxWidth:55,pinned:'left',lockPinned:true,
      valueGetter:p=>p.data?p.data.row+1:'',cellClass:'row-label',suppressNavigable:true},
    ...Array.from({length:numCols},(_,i)=>colName(i)).map(col=>({
      colId:col,headerName:col,editable:p=>Boolean(current()?.engine&&p.data),cellEditor:CellEditor,
      valueGetter:p=>p.data?current()?.result.cells[col+(p.data.row+1)]?.value??'':'',
      cellClass:p=>{
        if(!p.data)return [];
        const r=current()?.result.cells,k=col+(p.data.row+1);
        const dep=!$('trace').hidden&&r?.[selected]?.deps.some(d=>d.key===k);
        return [k===selected?'selected-cell':'',dep?'dependency-cell':'',r?.[k]?.error?'error-cell':''];
      }
    })),
  ];
}
function expand(row,col){
  if(row>=numRows){
    numRows=Math.min(MAX_ROWS,Math.ceil((row+51)/200)*200);
    grid.setRowCount(numRows,true);
  }
  if(col>=numCols){
    numCols=Math.min(MAX_COLS,Math.ceil((col+8)/26)*26);
    grid.setGridOption('columnDefs',columns());
  }
}
function grow(event){
  if(growQueued||!grid)return;
  growQueued=true;
  requestAnimationFrame(()=>{
    growQueued=false;
    const r=grid.getLastDisplayedRowIndex();
    const virtual=grid.getAllDisplayedVirtualColumns().map(c=>c.getColId()).filter(c=>c!=='rowLabel');
    const edge=virtual.length?parseAddress(virtual.at(-1)+'1')?.[1]:-1;
    const row=r>=numRows-20&&numRows<MAX_ROWS?Math.min(numRows+50,MAX_ROWS-1):-1;
    const col=event.direction==='horizontal'&&edge>=numCols-4&&numCols<MAX_COLS?Math.min(numCols+5,MAX_COLS-1):-1;
    expand(row,col);
  });
}
grid=createGrid($('grid'),{
  theme:themeQuartz.withParams({fontFamily:'system-ui, sans-serif',fontSize:13,rowHeight:29,headerHeight:29,
    headerBackgroundColor:'#f6f8f6',borderColor:'#e0e5e1',accentColor:'#166950',wrapperBorderRadius:0,rowBorder:true,columnBorder:true}),
  rowModelType:'infinite', cacheBlockSize:100, maxBlocksInCache:8, infiniteInitialRowCount:numRows,
  getRowId:p=>String(p.data.row),
  datasource:{getRows:p=>p.successCallback(Array.from({length:Math.max(0,Math.min(p.endRow,numRows)-p.startRow)},(_,i)=>({row:p.startRow+i})),numRows)},
  animateRows:false,suppressMovableColumns:true,readOnlyEdit:true,
  defaultColDef:{width:108,minWidth:70,resizable:true,sortable:false,suppressHeaderMenuButton:true},
  columnDefs:columns(),
  onBodyScrollEnd:grow,
  onCellEditRequest:p=>{if(p.data&&p.column.getColId()!=='rowLabel')commit(p.column.getColId()+(p.data.row+1),p.newValue);},
  onCellClicked:p=>{if(p.data&&p.column.getColId()!=='rowLabel')select(p.column.getColId()+(p.data.row+1));},
  onCellFocused:p=>{if(p.rowIndex!=null&&p.column&&typeof p.column!=='string'&&p.column.getColId()!=='rowLabel')select(p.column.getColId()+(p.rowIndex+1));},
});

function select(key,force=false){
  if(!force&&key===selected)return;
  selected=key;
  $('address').value=key;
  $('entry').value=current()?.cells[key]||'';
  grid.refreshCells({force:true});
  drawTrace();
}
function goto(key){
  const a=parseAddress(key);
  if(!a){$('address').setCustomValidity('Enter a cell such as A1 or AA2000');$('address').reportValidity();return false;}
  $('address').setCustomValidity('');
  const [r,c]=a;
  expand(r,c);
  grid.ensureIndexVisible(r);
  grid.ensureColumnVisible(colName(c));
  grid.setFocusedCell(r,colName(c));
  select(label(r,c));
  return true;
}
function drawTrace(){
  if($('trace').hidden)return;
  const w=current();if(!w)return;
  const result=w.result, info=result.cells[selected];
  $('ran').textContent=result.rebuilt.length;
  $('reused').textContent=Object.values(result.cells).filter(c=>c.mode==='Reused').length;
  const example=w.example&&demos[w.example];
  $('instruction').textContent=example?.description||'';
  $('instruction').hidden=!example;
  const detail=$('detail');
  detail.replaceChildren(el('h3',selected+' dependencies'));
  if(!info?.deps.length)detail.append(el('p','No cells read.','muted'));
  else {
    const list=el('ul');
    for(const d of info.deps){
      const li=el('li'),button=el('button',d.key,'dep-link');
      button.type='button';button.disabled=!parseAddress(d.key);button.onclick=()=>goto(d.key);
      li.append(button,el('span',d.value||'(blank)','dep-value'));list.append(li);
    }
    detail.append(list);
  }
  const mode={Input:'Input cell',Ran:'Rebuilt this pass',Reused:'Reused from the previous pass'}[info?.mode];
  if(mode)detail.append(el('p',mode,'muted'));
  $('order').replaceChildren(...(result.rebuilt.length ? result.rebuilt.map(k=>el('span',k,'pill')) : [el('span','Nothing rebuilt','muted')]));
}
function writeCell(w,key,value){
  if(w.cells[key]!==value)delete w.hyValues[key];
  if(value)w.cells[key]=value;else delete w.cells[key];
  w.engine.put(...parseAddress(key),forEngine(w,key,value));
}
function commit(key,raw){
  const w=current();
  if(!w?.engine||!parseAddress(key))return;
  const value=clean(raw);
  writeCell(w,key,value);
  w.result=w.engine.rebuild();
  revision++;
  save();
  select(key,true);
  const code=hyBody(value);
  if(code!==null) runCell(key,code,active);
}
async function ensure(sheet){
  sheet.loading??=(async()=>{
    const engine=await loadEngine();
    for(const [k,v] of Object.entries(sheet.cells))engine.put(...parseAddress(k),forEngine(sheet,k,v));
    sheet.engine=engine;
    sheet.result=engine.rebuild();
  })();
  await sheet.loading;
}
function tabs(){
  $('sheet-tabs').replaceChildren(...[...sheets.keys()].map(name=>{
    const tab=el('div',undefined,'sheet-tab');
    const b=el('button',name);b.type='button';b.setAttribute('aria-pressed',String(name===active));
    b.onclick=()=>switchTo(name);
    const remove=el('button','×','delete-sheet');remove.type='button';
    remove.setAttribute('aria-label','Delete '+name);remove.title='Delete '+name;
    remove.onclick=()=>deleteSheet(name).catch(error=>{$('engine-status').textContent=error.message;});
    tab.append(b,remove);return tab;
  }));
}
let opening=0;
async function switchTo(name, initial='A1'){
  const ticket=++opening, target=sheets.get(name);
  if(!target)return;
  await ensure(target);
  if(ticket!==opening||sheets.get(name)!==target)return;
  active=name;revision++;
  grid.refreshCells({force:true});
  goto(initial);select(initial,true);tabs();save();
  $('engine-status').textContent='● Haskell/Wasm · ready';
}
const newName=()=> 'Sheet'+nextSheet++;
async function addSheet(example=null){
  if(sheets.size>=LIMIT){$('engine-status').textContent='This workbook can have up to eight sheets';return;}
  const name=newName(), w=blank();
  if(example){w.cells={...demos[example].cells};w.example=example;}
  sheets.set(name,w);
  try{await switchTo(name,example?demos[example].selected:'A1');}
  catch(error){sheets.delete(name);$('engine-status').textContent=String(error.message);}
}
async function deleteSheet(name){
  const target=sheets.get(name);
  if(!target||!window.confirm('Delete '+name+'? This permanently removes its cells from this browser.'))return;
  if(name===active){
    const order=[...sheets.keys()], i=order.indexOf(name);
    const neighbor=order[i+1]??order[i-1];
    if(neighbor){
      // Keep a valid active sheet throughout. Other sheets' engines and cells stay intact.
      await switchTo(neighbor);
      if(active===name)return;
    }else{
      const replacement=newName();
      const w=blank();
      await ensure(w);
      if(sheets.get(name)!==target)return;
      sheets.set(replacement,w);
      await switchTo(replacement);
      if(active===name)return;
    }
  }
  if(sheets.get(name)!==target)return;
  sheets.delete(name);revision++;
  tabs();save();
}
for(const [id,preset] of Object.entries(demos)){
  const b=el('button',preset.label);b.type='button';b.disabled=true;
  b.onclick=()=>{b.closest('details').open=false;addSheet(id);};$('examples').append(b);
}
$('formula').addEventListener('submit',e=>{e.preventDefault();commit(selected,$('entry').value);});
$('address').addEventListener('input',()=> $('address').setCustomValidity(''));
$('address').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();goto(e.target.value);}});
$('address').addEventListener('blur',e=>{e.target.setCustomValidity('');e.target.value=selected;});
$('new-sheet').onclick=()=>addSheet();
const syncPanels=()=>{
  $('workspace').dataset.panel=String(!$('console').hidden||!$('trace').hidden);
  $('toggle-trace').setAttribute('aria-pressed',String(!$('trace').hidden));
  $('fx').setAttribute('aria-expanded',String(!$('console').hidden));
  grid.refreshCells({force:true});
  drawTrace();
};
$('toggle-trace').onclick=()=>{const open=$('trace').hidden;$('trace').hidden=!open;if(open)$('console').hidden=true;syncPanels();};
$('fx').onclick=()=>{const open=$('console').hidden;$('console').hidden=!open;if(open){$('trace').hidden=true;$('code').focus();}syncPanels();};
$('close-console').onclick=()=>{$('console').hidden=true;syncPanels();$('fx').focus();};

let worker, runId=0, timer, busy=false, runningMode=null;
const pythonValue=(v)=>!v||v.kind==='blank'?null:v.kind==='number'?Number(v.value):v.kind==='boolean'?v.value==='TRUE':v.value;
function finish(status){
  busy=false;clearTimeout(timer);
  $('run-hy').disabled=false;$('stop-hy').disabled=true;$('hy-status').textContent=status;
  if(runningMode==='cell')$('engine-status').textContent='● Haskell/Wasm · ready'+(status==='Done.'?'':' · '+status);
  runningMode=null;
}
function stop(message='Stopped. Uncommitted edits discarded.'){
  worker?.terminate();worker=null;runId++;
  finish(message);
}
$('stop-hy').onclick=()=>stop();
async function executeHy({source,sheet,mode,apply}){
  if(busy||!sheet)return;
  busy=true;runningMode=mode;
  const id=++runId, original=revision;
  $('run-hy').disabled=true;$('stop-hy').disabled=false;$('hy-output').textContent='';
  const running=worker?'Running Hy…':'Loading Hy and pandas…';
  $('hy-status').textContent=running;
  if(mode==='cell')$('engine-status').textContent=running;
  timer=setTimeout(()=>stop('Timed out. Uncommitted edits discarded.'),140000);
  try{
    await Promise.all([...sheets.values()].map(ensure));
    if(id!==runId)return;
    const workbook=Object.fromEntries([...sheets].map(([name,w])=>[name,
      Object.fromEntries(Object.entries(w.cells).map(([k,raw])=>[k,{raw,value:pythonValue(w.result.cells[k])}]))]));
    worker??=new Worker(new URL('./hy-worker.js',import.meta.url),{type:'module'});
    worker.onerror=e=>stop(e.message||'The Hy worker failed');
    worker.onmessage=({data})=>{
      if(data.id!==runId)return;
      $('hy-output').textContent=(data.text||'')+(data.error?'\n'+data.error:'');
      if(revision!==original){finish('Workbook changed during run. Result discarded.');return;}
      try{finish(apply(data));}catch(error){finish(String(error.message));}
    };
    worker.postMessage({id,source,workbook,active:sheet,mode,packageBase:new URL('python/',document.baseURI).href});
  }catch(error){stop(String(error.message));}
}
function runCell(key,source,sheet){
  if(busy){$('engine-status').textContent='Hy is busy. Apply this cell again to run it.';return;}
  return executeHy({source,sheet,mode:'cell',apply(data){
    const w=sheets.get(sheet);
    if(!w||hyBody(w.cells[key]??'')!==source)return 'Formula changed; result discarded.';
    const stored=data.error?'=HYERROR()':clean(data.value);
    w.hyValues[key]=stored;
    w.engine.put(...parseAddress(key),stored);
    w.result=w.engine.rebuild();
    revision++;save();select(selected,true);
    return data.error?'Hy error: '+data.error:'Done.';
  }});
}
$('run-hy').onclick=()=>executeHy({source:$('code').value,sheet:active,mode:'console',apply(data){
  if(data.error)return 'Run failed. No cells changed.';
  if(!Array.isArray(data.edits)||data.edits.length>10000||data.edits.some(e=>!Array.isArray(e)||e.length!==3||!sheets.has(e[0])||!parseAddress(e[1])||typeof e[2]!=='string'||e[2].length>1024))return 'Invalid edits. No cells changed.';
  const touched=new Set();
  for(const [name,key,raw] of data.edits){
    const w=sheets.get(name),k=label(...parseAddress(key));
    writeCell(w,k,raw);touched.add(name);
  }
  for(const name of touched){const w=sheets.get(name);w.result=w.engine.rebuild();}
  if(touched.size){revision++;save();select(selected,true);}
  return data.edits.length?`Updated ${data.edits.length} cells.`:'Done.';
}});
$('code').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('run-hy').click();}});

try{
  const saved=readStore(STORE),legacy=readStore(LEGACY);
  if(Array.isArray(saved?.sheets)){
    for(const w of saved.sheets.slice(0,LIMIT))if(/^Sheet[1-9][0-9]{0,8}$/.test(w?.name)){
      const cells=validCells(w.cells);
      const hyValues=Object.fromEntries(Object.entries(w.hyValues||{}).filter(([k,v])=>
        Object.hasOwn(cells,k)&&hyBody(cells[k])!==null&&typeof v==='string'&&v.length<=1024));
      sheets.set(w.name,{...blank(),cells,hyValues,example:Object.hasOwn(demos,w.example)?w.example:null});
    }
  }
  if(!sheets.size)sheets.set('Sheet1',{...blank(),cells:validCells(legacy?.cells),example:Object.hasOwn(demos,legacy?.example)?legacy.example:null});
  nextSheet=Math.max(1,...[...sheets.keys()].map(name=>Number(name.slice(5))+1),
    Number.isSafeInteger(saved?.nextSheet)&&saved.nextSheet>0&&saved.nextSheet<1e9?saved.nextSheet:1);
  await switchTo(sheets.has(saved?.active)?saved.active:sheets.keys().next().value);
  for(const n of [$('entry'),$('apply'),$('address'),$('fx'),$('new-sheet'),...$('examples').children])n.disabled=false;
}catch(error){$('engine-status').textContent='Engine unavailable: '+error.message;}
