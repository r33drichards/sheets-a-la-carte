import { AllCommunityModule, ModuleRegistry, createGrid, themeQuartz } from 'ag-grid-community';
import { demos } from '../demos.js';
import { loadEngine } from './browser-wasm.js';
import './style.css';

ModuleRegistry.registerModules([AllCommunityModule]);
const $ = id => document.getElementById(id);
const letters = [...'ABCDEFGH'];
const names = Array.from({length:12}, (_,row) => letters.map(c => c + (row+1))).flat();
const rowData = Array.from({length:12}, (_,row) => ({row}));
const STORE = 'sheets-a-la-carte/v1';
let selected = 'A1', example = null, cells = {}, result = {cells:{},rebuilt:[]}, engine;
const position = k => [Number(k.slice(1))-1, letters.indexOf(k[0])];
const node = (tag, text, klass) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (klass) el.className = klass;
  return el;
};

class CellEditor {
  init(p) {
    this.input = document.createElement('input');
    this.input.className = 'cell-editor';
    this.input.maxLength = 512;
    this.input.setAttribute('aria-label','Edit ' + p.column.getColId() + (p.data.row+1));
    this.input.value = p.eventKey?.length === 1 ? p.eventKey : cells[p.column.getColId() + (p.data.row+1)] || '';
  }
  getGui() { return this.input; }
  afterGuiAttached() { this.input.focus(); this.input.select(); }
  getValue() { return this.input.value; }
}

const grid = createGrid($('grid'), {
  theme: themeQuartz.withParams({
    fontFamily: 'system-ui, sans-serif', fontSize: 13, rowHeight: 29,
    headerHeight: 29, headerBackgroundColor: '#f6f8f6', borderColor: '#e0e5e1',
    accentColor: '#166950', wrapperBorderRadius: 0, cellHorizontalPadding: 11, rowBorder: true, columnBorder: true,
  }),
  rowData,
  animateRows:false,
  suppressMovableColumns:true,
  defaultColDef:{resizable:false,sortable:false,suppressHeaderMenuButton:true, minWidth:72, flex:1},
  columnDefs:[
    {colId:'rowLabel', headerName:'#', width:43, minWidth:43, maxWidth:43, pinned:'left', lockPinned:true,
      valueGetter:p=>p.data.row+1, cellClass:'row-label', suppressNavigable:true},
    ...letters.map(letter => ({
      colId:letter,headerName:letter,editable:()=>Boolean(engine),cellEditor:CellEditor,
      valueGetter:p=>result.cells[letter+(p.data.row+1)]?.value || '',
      cellClass:p=>{
        const k=letter+(p.data.row+1), c=result.cells[k], dep=!$('trace').hidden && result.cells[selected]?.deps.some(d=>d.key===k);
        return [k===selected?'selected-cell':'', dep?'dependency-cell':'', c?.error?'error-cell':''];
      },
    })),
  ],
  readOnlyEdit:true,
  onCellEditRequest:p=> {const col=p.column.getColId(); if(letters.includes(col)) commit(col+(p.data.row+1),p.newValue);},
  onCellClicked:p=> {const col=p.column.getColId(); if(letters.includes(col)) select(col+(p.data.row+1));},
  onCellFocused:p=> {
    if(p.rowIndex==null || !p.column || typeof p.column === 'string') return;
    const col=p.column.getColId(); if(letters.includes(col)) select(col+(p.rowIndex+1));
  },
});

function drawTrace() {
  const current = result.cells[selected];
  $('ran').textContent = result.rebuilt.length;
  $('reused').textContent = Object.values(result.cells).filter(c=>c.mode==='Reused').length;
  const detail=$('detail');
  detail.replaceChildren(node('h3',selected+' dependencies'));
  if(!current?.deps.length) detail.append(node('p','No cells read.', 'muted'));
  else{
    const list=node('ul');
    for(const d of current.deps){
      const li=node('li'), btn=node('button',d.key,'dep-link');
      btn.type='button'; btn.disabled=!names.includes(d.key);
      btn.onclick=()=>{const [r,c]=position(d.key); grid.ensureColumnVisible(letters[c]);grid.setFocusedCell(r,letters[c]);};
      li.append(btn,node('span',d.value||'(blank)','dep-value'));list.append(li);
    }
    detail.append(list);
  }
  const mode={Input:'Input cell',Ran:'Rebuilt this pass',Reused:'Reused from the previous pass'}[current?.mode];
  if(mode) detail.append(node('p',mode,'muted'));
  $('order').replaceChildren(...(result.rebuilt.length ? result.rebuilt.map(k=>node('span',k,'pill')) : [node('span','Nothing rebuilt','muted')]));
}

function select(k, force=false) {
  if (!force && k===selected) return;
  selected=k;
  $('address').textContent=k;
  $('entry').value=cells[k]||'';
  grid.refreshCells({force:true});
  drawTrace();
}

function remember() {
  try {
    localStorage.setItem(STORE,JSON.stringify({example,cells}));
    $('save-status').textContent='Saved in this browser';
  } catch { $('save-status').textContent='Local storage unavailable'; }
}
function refresh() {
  result=engine.rebuild();
  $('engine-status').textContent='● Haskell/Wasm · ready';
  select(selected,true);
}
function commit(k,raw) {
  if(!engine || !names.includes(k)) return;
  const value=Array.from(String(raw??'')).slice(0,512).join('');
  if(value) cells[k]=value;
  else delete cells[k];
  engine.put(...position(k),value);
  remember();
  refresh();
}
function loadSheet(id, custom) {
  const preset=id===null?null:demos[id];
  example=id;
  selected=preset?.selected||'A1';
  cells={...(custom??preset?.cells??{})};
  engine.reset();
  for(const [k,v] of Object.entries(cells)) engine.put(...position(k),v);
  $('instruction').textContent=preset?.description||'';
  $('instruction').hidden=!preset;
  remember();
  refresh();
  const [r,c]=position(selected);
  grid.ensureColumnVisible(letters[c]);
  grid.setFocusedCell(r,letters[c]);
}
function openSheet(id) {
  if(Object.keys(cells).length && !window.confirm('Replace the current sheet? Its cells are saved only in this browser.')) return;
  loadSheet(id);
}
for(const [id,preset] of Object.entries(demos)){
  const b=node('button',preset.label);
  b.type='button'; b.disabled=true;
  b.onclick=()=>{b.closest('details').open=false;openSheet(id);};
  $('examples').append(b);
}
$('formula').addEventListener('submit',e=>{e.preventDefault();commit(selected,$('entry').value);});
$('new-sheet').onclick=()=>openSheet(null);
$('toggle-trace').onclick=()=>{
  const open=$('trace').hidden;
  $('trace').hidden=!open;
  $('workspace').dataset.trace=String(open);
  $('toggle-trace').setAttribute('aria-pressed',String(open));
  grid.refreshCells({force:true});
};
try {
  engine=await loadEngine();
  let saved;
  try{saved=JSON.parse(localStorage.getItem(STORE));}catch{}
  if(saved && (saved.example===null||Object.hasOwn(demos,saved.example)) && saved.cells && typeof saved.cells==='object'){
    const valid=Object.fromEntries(Object.entries(saved.cells).filter(([k,v])=>names.includes(k)&&typeof v==='string'&&v.length<=1024));
    loadSheet(saved.example,valid);
  } else loadSheet(null);
  for(const el of [$('entry'),$('apply'),$('new-sheet'),...$('examples').children]) el.disabled=false;
} catch(error) {
  $('engine-status').textContent='Engine unavailable: '+error.message;
}
