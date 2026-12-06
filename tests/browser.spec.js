import { test, expect } from '@playwright/test';
const cell=(page,col,row=0)=>page.locator('#grid [role="row"][row-index="'+row+'"] [col-id="'+col+'"]');
const ready=page=>expect(page.locator('#engine-status')).toContainText('Haskell/Wasm · ready');
const entry=page=>page.getByRole('textbox',{name:'Selected cell value or formula'});
async function goto(page,key){
  const address=page.getByRole('textbox',{name:'Go to cell'});
  await address.fill(key); await address.press('Enter');
  await expect(address).toHaveValue(key.toUpperCase());
}
async function put(page,key,value){await goto(page,key);await entry(page).fill(value);await entry(page).press('Enter');}
async function openExample(page,name){
  await page.getByText('Examples',{exact:true}).click();
  await page.getByRole('button',{name,exact:true}).click();
}
test('blank default preserves edits in a sparse workbook and opens new sheet tabs',async({page})=>{
  await page.goto(process.env.PAGES_TEST_URL||'/');
  await ready(page);
  await expect(page.locator('#trace')).toBeHidden();
  await expect(cell(page,'A')).toBeEmpty();
  const viewport=page.locator('#grid [role="grid"]');
  await page.locator('.ag-body-vertical-scroll-viewport').evaluate(n=>n.scrollTop=n.scrollHeight);
  await expect.poll(async()=>Number(await viewport.getAttribute('aria-rowcount'))).toBeGreaterThan(201);
  await page.locator('.ag-body-horizontal-scroll-viewport').evaluate(n=>n.scrollLeft=n.scrollWidth);
  await expect.poll(async()=>Number(await viewport.getAttribute('aria-colcount'))).toBeGreaterThan(27);
  await put(page,'AA2000','7');
  await expect(cell(page,'AA',1999)).toHaveText('7');
  await put(page,'A1','=AA2000+1');
  await expect(cell(page,'A')).toHaveText('8');
  await page.getByRole('button',{name:'New sheet'}).click();
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(cell(page,'A')).toBeEmpty();
  await page.reload();
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Sheet1',exact:true}).click();
  await expect(cell(page,'A')).toHaveText('8');
  await goto(page,'AA2000');
  await expect(cell(page,'AA',1999)).toHaveText('7');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
test('optional examples and trace still show Haskell Wasm rebuilds',async({page})=>{
  await page.goto(process.env.PAGES_TEST_URL||'/');
  await ready(page);
  await openExample(page,'Dynamic reference');
  await page.getByRole('button',{name:'Build trace'}).click();
  await expect(page.locator('#trace')).toBeVisible();
  await expect(cell(page,'B')).toHaveText('10');
  await expect(page.locator('#detail')).toContainText('A1');
  await cell(page,'C').dblclick();
  const editor=page.getByRole('textbox',{name:'Edit C1'});
  await editor.fill('2');await editor.press('Enter');
  await expect(cell(page,'B')).toHaveText('20');
  await cell(page,'B').click();
  await expect(page.locator('#detail')).toContainText('A2');
  await expect(page.locator('#detail')).not.toContainText('A1');
});
test('real Hy runs in Pyodide, commits across sheets, and uses pandas',async({page})=>{
  test.setTimeout(230000);
  await page.goto(process.env.PAGES_TEST_URL||'/');
  await ready(page);
  await page.getByRole('button',{name:'New sheet'}).click();
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'ƒx',exact:true}).click();
  const code=page.getByRole('textbox',{name:'Hy code'});
  const run=page.getByRole('button',{name:'Run',exact:true});
  await code.fill('(setv n 6) (.put grid "A1" (* n 7)) (.put Sheet1 "B1" n) (.get grid "A1")');
  await run.click();
  await expect(page.locator('#hy-status')).toHaveText('Updated 2 cells.',{timeout:135000});
  await expect(cell(page,'A')).toHaveText('42');
  await page.getByRole('button',{name:'Sheet1',exact:true}).click();
  await expect(cell(page,'B')).toHaveText('6');
  await code.fill('(setv df (pd.DataFrame [[n 1] [8 2]])) (.write-frame grid "C1" df :headers False) (.sum (get df 0))');
  await run.click();
  await expect(page.locator('#hy-status')).toHaveText('Updated 4 cells.',{timeout:135000});
  await expect(page.locator('#hy-output')).toContainText('14');
  await expect(cell(page,'C',1)).toHaveText('8');
  await code.fill('(.put grid "B1" 99) (/ 1 0)');
  await run.click();
  await expect(page.locator('#hy-status')).toHaveText('Run failed. No cells changed.');
  await expect(cell(page,'B')).toHaveText('6');
});

test('deletion confirms, preserves the other cells across reload, and replaces the last sheet', async ({page})=>{
  await page.goto(process.env.PAGES_TEST_URL||'/');
  await ready(page);
  await put(page,'A1','keep');
  await page.getByRole('button',{name:'New sheet'}).click();
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveAttribute('aria-pressed','true');
  await put(page,'A1','remove');
  page.once('dialog',d=>d.dismiss());
  await page.getByRole('button',{name:'Delete Sheet2',exact:true}).click();
  await expect(cell(page,'A')).toHaveText('remove');
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Delete Sheet2',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveCount(0);
  await expect(cell(page,'A')).toHaveText('keep');
  await page.reload();
  await expect(cell(page,'A')).toHaveText('keep');
  await expect(page.getByRole('button',{name:'Sheet2',exact:true})).toHaveCount(0);
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Delete Sheet1',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sheet3',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(cell(page,'A')).toBeEmpty();
});

test('Hy and pandas are available in cells; values feed ordinary formulas',async({page})=>{
  test.setTimeout(230000);
  await page.goto(process.env.PAGES_TEST_URL||'/');
  await ready(page);
  await put(page,'A1','6');
  await put(page,'B1','=hy (* 7 (.get grid "A1"))');
  await expect(cell(page,'B')).toHaveText('42',{timeout:135000});
  await put(page,'C1','=B1+1');
  await expect(cell(page,'C')).toHaveText('43');
  await put(page,'D1','=hy (int (.sum (pd.Series [1 2 3])))');
  await expect(cell(page,'D')).toHaveText('6',{timeout:20000});
  await put(page,'E1','=hy "=(not a formula)"');
  await expect(cell(page,'E')).toHaveText('=(not a formula)');
  await put(page,'F1','=hy (.put grid "A1" 99)');
  await expect(cell(page,'F')).toHaveText('#HY!');
  await expect(cell(page,'A')).toHaveText('6');
  await page.reload();
  await expect(cell(page,'B')).toHaveText('42');
  await expect(cell(page,'C')).toHaveText('43');
  await expect(cell(page,'F')).toHaveText('#HY!');
  await goto(page,'B1');
  await expect(entry(page)).toHaveValue('=hy (* 7 (.get grid "A1"))');
});
