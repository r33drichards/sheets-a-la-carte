export const MAX_ROWS=1048576, MAX_COLS=16384;
export function colName(n) {
  let name='';
  for(n++;n>0;n=Math.floor((n-1)/26)) name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
export function parseAddress(value) {
  const m=/^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(String(value).trim().toUpperCase());
  if(!m)return null;
  const col=[...m[1]].reduce((acc,c)=>acc*26+c.charCodeAt(0)-64,0)-1;
  const row=Number(m[2])-1;
  return row<MAX_ROWS&&col<MAX_COLS ? [row,col] : null;
}
export const label=(row,col)=>colName(col)+(row+1);
