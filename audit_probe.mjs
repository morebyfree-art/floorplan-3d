/* 审计探针（2026-12-07，只读审查用）：jsdom 实测存档/导入健壮性、撤销重做、编辑器易失性。
 * 手法与 boot_test.mjs / boot_custom.mjs 相同：真实启动 index.html 的经典脚本。
 * 坏存档经 localStorage 种子注入——load() 与导入处理器共用同一条 fixState()+renderAll() 路径；
 * 另有一组场景走真实 #fileIn 文件导入路径复核。 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync('/home/hatch/workspace/floorplan-3d/index.html', 'utf8');
const classic = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];

function boot(seeds){
  const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true});
  const w = dom.window;
  w.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLCanvasElement.prototype.getContext = () => null;
  for (const [k, v] of Object.entries(seeds || {})) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const errors = [];
  w.addEventListener('error', e => errors.push(String(e.message)));
  // 钩子与经典脚本同一次 eval：顶层 let/const（state/WALLS）只在同一脚本作用域内可见，
  // 用 getter 捕获绑定（state 会被 undo/导入整体重赋值，快照会失效）。
  const HOOK = '\n;window.__P = {get state(){ return state; }, get WALLS(){ return WALLS; }, mutate, undo, redo, toggleWall};';
  try { w.eval(classic + HOOK); } catch (e) { errors.push('EVAL: ' + e.message); }
  return {w, errors};
}

let fail = 0;
const expect = (cond, msg) => { console.log((cond ? '✓ ' : '✗ ') + msg); if (!cond) fail++; };
const note = msg => console.log('  · ' + msg);

// 取一份真实默认 state（从干净启动里读出来），作为毒化基底
const base = boot(null);
let STATE0 = null;
try { STATE0 = JSON.parse(JSON.stringify(base.w.__P.state)); } catch (e) { note('读取 state 失败：' + e.message); }
expect(!!STATE0, '探针能读到运行时 state（eval 通路可用）');
const roomId = STATE0 ? Object.keys(STATE0.rooms)[0] : null;
const clone = o => JSON.parse(JSON.stringify(o));

// ---------- A. 合法存档恢复（对照组） ----------
{
  const s = clone(STATE0);
  const nWall = base.w.__P.WALLS.findIndex(w => w[4] === 'n');
  s.demolished = ['w' + nWall];
  s.measures = [{a: {x: 0, y: 0}, b: {x: 1000, y: 0}}];
  s.furniture[0].cx += 500;
  const {w, errors} = boot({'huxing-design-v1': s});
  const d = w.document;
  expect(errors.length === 0, 'A 合法存档（挪家具+拆墙+测量）启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gFurn .furn').length === s.furniture.length, `A 家具数恢复 ${s.furniture.length} 件`);
  const wallEl = d.querySelectorAll('#gWalls rect')[nWall];
  expect(!!wallEl && (wallEl.getAttribute('stroke-dasharray') || '').includes('5 3'), 'A 被拆墙以虚线样式恢复');
  expect(d.querySelectorAll('#gMeasure line').length >= 3, 'A 测量线恢复绘制');
  expect(d.querySelector('#panel').innerHTML.includes('方案统计'), 'A 右侧总览面板正常渲染');
}

// ---------- B. 毒化存档：逐项喂坏字段，看是否崩 ----------
const poison = (label, mutateFn) => {
  const s = clone(STATE0); mutateFn(s);
  const {w, errors} = boot({'huxing-design-v1': s});
  const panelOk = w.document.querySelector('#panel').innerHTML.includes('方案统计');
  const crashed = errors.length > 0 || !panelOk;
  console.log(`${crashed ? '✗ 崩溃' : '✓ 存活'} ${label}` + (errors.length ? '｜异常：' + errors[0] : '') + (!panelOk && !errors.length ? '｜总览面板未渲染' : ''));
  return crashed;
};
const crashB1 = poison('B1 demolished 含越界 id "w99999"', s => s.demolished = ['w99999']);
const crashB2 = poison('B2 demolished 是字符串 "w3"（非数组）', s => s.demolished = 'w3');
const crashB3 = poison('B3 rooms 某间 mat="bogus"（未知材料）', s => s.rooms[roomId].mat = 'bogus');
const crashB4 = poison('B4 rooms 某间 = null', s => s.rooms[roomId] = null);
const crashB5 = poison('B5 measures = 42（非数组）', s => s.measures = 42);
const crashB6 = poison('B6 measures = [null]', s => s.measures = [null]);

// ---------- C. 家具字段损坏（预期不崩但渲染损坏） ----------
{
  const s = clone(STATE0); s.furniture = [{}];
  const {w, errors} = boot({'huxing-design-v1': s});
  note(`C1 furniture=[{{}}]：异常=${errors.length}，.furn 元素=${w.document.querySelectorAll('#gFurn .furn').length}，transform=${w.document.querySelector('#gFurn .furn')?.getAttribute('transform')}`);
}
{
  const s = clone(STATE0); s.furniture = [{id: 'x1', type: 'bed', name: '床', cx: 'abc', cy: null, w: 'wide', d: -5, rot: 'z', color: 42}];
  const {w, errors} = boot({'huxing-design-v1': s});
  note(`C2 家具字段类型全错：异常=${errors.length}，.furn 元素=${w.document.querySelectorAll('#gFurn .furn').length}`);
}
{
  const s = clone(STATE0); s.furniture = [{id: 'x2', type: 'bed', name: '床', cx: 1e9, cy: -1e9, w: 1e7, d: 1e7, rot: 0, color: '#abc'}];
  const {w, errors} = boot({'huxing-design-v1': s});
  note(`C3 家具超大坐标/尺寸：异常=${errors.length}，.furn 元素=${w.document.querySelectorAll('#gFurn .furn').length}`);
}

// ---------- D. 撤销 / 重做 / 提交即保存 实测 ----------
{
  const {w, errors} = boot(null);
  const P = w.__P;
  const n0 = P.state.furniture.length;
  P.mutate(() => { P.state.furniture = []; });
  const afterMut = P.state.furniture.length;
  const savedEmpty = JSON.parse(w.localStorage.getItem('huxing-design-v1')).furniture.length === 0;
  P.undo();
  const afterUndo = P.state.furniture.length;
  P.redo();
  const afterRedo = P.state.furniture.length;
  expect(afterMut === 0 && savedEmpty && afterUndo === n0 && afterRedo === 0,
    `D 撤销/重做：${n0} 件 → 清空 ${afterMut}（落盘=${savedEmpty}）→ 撤销 ${afterUndo} → 重做 ${afterRedo}，异常=${errors.length}`);
  const nWall = P.WALLS.findIndex(w => w[4] === 'n');
  P.toggleWall('w' + nWall);
  const dem1 = P.state.demolished.length;
  P.undo();
  const dem0 = P.state.demolished.length;
  expect(dem1 === 1 && dem0 === 0, `D 拆墙可撤销：demolished ${dem1} → 撤销后 ${dem0}`);
}

// ---------- E. 编辑器中途退出：改动是否被静默丢弃 ----------
{
  const {w, errors} = boot(null);
  const d = w.document;
  d.querySelector('#editOpen').click();
  const before = d.querySelectorAll('#gEdit [data-block]').length;
  d.querySelector('#edPalette [data-add="living"]').click();
  const added = d.querySelectorAll('#gEdit [data-block]').length;
  d.querySelector('#edExit').click();           // 直接退出，不点「生成户型」
  d.querySelector('#editOpen').click();          // 重新进入
  const after = d.querySelectorAll('#gEdit [data-block]').length;
  note(`E 编辑器：初始 ${before} 块 → 加 1 块 = ${added} → 退出重进 = ${after} 块（新增块${after === before ? '已丢失且全程无任何提示' : '仍在'}），异常=${errors.length}`);
  d.querySelector('#edExit').click();
}

// ---------- F. 残缺的已存户型（启动覆盖块只验 rooms/walls/furniture 三个数组） ----------
{
  const {w, errors} = boot({'huxing-genplan-v1': {rooms: [], walls: [], furniture: []}});  // 缺 wins/doors/slides
  note(`F genplan 缺 wins/doors/slides：异常=${errors.length}${errors.length ? '｜' + errors[0] : ''}，房间多边形=${w.document.querySelectorAll('#gRooms polygon').length}`);
}

// ---------- G. 真实文件导入路径 ----------
const importFile = async (w, text) => {
  const d = w.document;
  const input = d.querySelector('#fileIn');
  const file = new w.File([text], 'plan.json', {type: 'application/json'});
  Object.defineProperty(input, 'files', {value: [file], configurable: true});
  input.dispatchEvent(new w.Event('change'));
  await new Promise(r => setTimeout(r, 300));
};
{
  const {w, errors} = boot(null);
  const n0 = w.__P.state.furniture.length;
  await importFile(w, 'this is not json {');
  const toast1 = w.document.querySelector('#toast').textContent;
  const kept1 = w.__P.state.furniture.length === n0;
  note(`G1 导入坏 JSON：toast=「${toast1}」，原方案保留=${kept1}`);
  await importFile(w, JSON.stringify({furniture: 'nope'}));
  const kept2 = w.__P.state.furniture.length === n0;
  note(`G2 导入 furniture 非数组：原方案保留=${kept2}`);
  const s = clone(STATE0); s.demolished = ['w99999'];
  await importFile(w, JSON.stringify(s));
  const dem = JSON.stringify(w.__P.state.demolished);
  const panelOk = w.document.querySelector('#panel').innerHTML.includes('方案统计');
  note(`G3 导入 demolished 越界 id 的文件：导入后 demolished=${dem}，总览面板正常=${panelOk}（导入校验只查 furniture 是否数组）`);
}

console.log('\n探针结束（B 组 6 项中崩溃 ' + [crashB1, crashB2, crashB3, crashB4, crashB5, crashB6].filter(Boolean).length + ' 项）');
