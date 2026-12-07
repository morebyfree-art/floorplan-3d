/* 第二轮审计探针（jsdom）：pointercancel 语义 / 导入极端值 / 保存恢复边角 / setView 健壮性。
 * 只读审计用，不属于回归套件。 */
import {JSDOM} from 'jsdom';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond){ pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));

function boot(storage = {}){
  return new JSDOM(html, {url: 'https://localhost/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(window){
      window.alert = () => {};
      window.matchMedia = window.matchMedia || (q => ({matches: false, media: q, addEventListener(){}, removeEventListener(){}}));
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      window.confirm = () => { throw new Error('native confirm() used'); };
      window.prompt = () => null;
      window.URL.createObjectURL = () => 'blob:x'; window.URL.revokeObjectURL = () => {};
      window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {get: (t, p) => (p === 'canvas' ? {} : () => {}), set: () => true});
      window.HTMLCanvasElement.prototype.toBlob = function(cb){ cb(new window.Blob(['x'])); };
      window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,x';
      window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 0);
      window.Element.prototype.setPointerCapture = function(){};
      window.Element.prototype.releasePointerCapture = function(){};
      // jsdom 未实现 createSVGPoint/getScreenCTM：按页面自身 view 状态补一个等价变换（rect 恒为 0）
      window.SVGSVGElement.prototype.createSVGPoint = function(){
        return {x: 0, y: 0, matrixTransform: function(){
          const v = window.eval('({x0: view.x0, y0: view.y0, s: view.s})');
          return {x: v.x0 + this.x / v.s, y: v.y0 + this.y / v.s};
        }};
      };
      window.SVGSVGElement.prototype.getScreenCTM = function(){ return {inverse: () => ({})}; };
      if (!window.Blob.prototype.text)
        window.Blob.prototype.text = function(){ return new Promise((res, rej) => { const r = new window.FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(this); }); };
      for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
    }});
}
const pev = (w, type, id, x, y, ptype = 'mouse') => {
  const ev = new w.MouseEvent(type, {bubbles: true, clientX: x, clientY: y});
  Object.defineProperties(ev, {pointerId: {value: id}, pointerType: {value: ptype}});
  return ev;
};

/* ---------- A. 主模式家具拖动 + pointercancel ---------- */
console.log('A. 主模式 pointercancel：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const f0 = JSON.parse(w.eval('JSON.stringify(state.furniture[0])'));
  const u0 = w.eval('undoStack.length');
  const el = w.document.querySelector(`[data-fid="${f0.id}"]`);
  const cxS = f0.cx * .06, cyS = f0.cy * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS + 100, cyS));
  const cxMid = w.eval(`state.furniture[0].cx`);
  ok(cxMid !== f0.cx, `拖动中家具已实时移动（${f0.cx} → ${cxMid}）`);
  svg.dispatchEvent(pev(w, 'pointercancel', 1, cxS + 100, cyS));
  const cxAfter = w.eval('state.furniture[0].cx');
  const uAfter = w.eval('undoStack.length');
  console.log(`    [实测] cancel 后 cx=${cxAfter}（原 ${f0.cx}），撤销栈 ${u0} → ${uAfter}`);
  ok(cxAfter === f0.cx, 'pointercancel 应恢复拖前位置（期望行为）');
  ok(uAfter === u0, 'pointercancel 不应生成撤销记录（期望行为）');
  dom.window.close();
}
{
  // 对照组：pointerup 正常提交
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const f0 = JSON.parse(w.eval('JSON.stringify(state.furniture[0])'));
  const u0 = w.eval('undoStack.length');
  const el = w.document.querySelector(`[data-fid="${f0.id}"]`);
  const cxS = f0.cx * .06, cyS = f0.cy * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS + 100, cyS));
  svg.dispatchEvent(pev(w, 'pointerup', 1, cxS + 100, cyS));
  ok(w.eval('state.furniture[0].cx') !== f0.cx && w.eval('undoStack.length') === u0 + 1, '对照：pointerup 提交移动且入一条撤销记录');
  dom.window.close();
}
{
  // A2：触屏单指拖动中第二指落下（转捏合）——主模式
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const f0 = JSON.parse(w.eval('JSON.stringify(state.furniture[0])'));
  const u0 = w.eval('undoStack.length');
  const el = w.document.querySelector(`[data-fid="${f0.id}"]`);
  const cxS = f0.cx * .06, cyS = f0.cy * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS, 'touch'));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS + 100, cyS, 'touch'));
  svg.dispatchEvent(pev(w, 'pointerdown', 2, cxS + 200, cyS, 'touch'));   // 第二指落下
  const cxAfter = w.eval('state.furniture[0].cx'), uAfter = w.eval('undoStack.length');
  console.log(`    [实测] 第二指落下后 cx=${cxAfter}（原 ${f0.cx}），撤销栈 ${u0} → ${uAfter}，pinch=${w.eval('!!pinch')}`);
  ok(cxAfter === f0.cx, '捏合开始应回滚进行中的家具拖动（期望行为）');
  ok(uAfter === u0, '捏合开始不应生成撤销记录（期望行为）');
  dom.window.close();
}

/* ---------- B. 编辑器拖块 + pointercancel ---------- */
console.log('B. 编辑器 pointercancel：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('enterEdit()');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const b0 = JSON.parse(w.eval('JSON.stringify(ED.blocks.find(b => b.id === "s5"))'));
  const u0 = w.eval('ED.ustack.length');
  const el = w.document.querySelector('[data-block="s5"]');
  const cxS = (b0.x + b0.w / 2) * .06, cyS = (b0.y + b0.h / 2) * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS, cyS + 60));   // 向南拖 1000mm（空地）
  const yMid = w.eval('ED.blocks.find(b => b.id === "s5").y');
  ok(yMid !== b0.y, `拖动中块已实时移动（y ${b0.y} → ${yMid}）`);
  svg.dispatchEvent(pev(w, 'pointercancel', 1, cxS, cyS + 60));
  const yAfter = w.eval('ED.blocks.find(b => b.id === "s5").y');
  const uAfter = w.eval('ED.ustack.length');
  const draft = w.localStorage.getItem('huxing-edit-draft');
  console.log(`    [实测] cancel 后 y=${yAfter}（原 ${b0.y}），编辑器撤销栈 ${u0} → ${uAfter}，草稿已存=${!!draft}`);
  ok(yAfter === b0.y, '编辑器 pointercancel 应恢复块的拖前位置（期望行为）');
  ok(uAfter === u0, '编辑器 pointercancel 不应入撤销栈（期望行为）');
  dom.window.close();
}

/* ---------- C. 导入极端值 ---------- */
console.log('C. 导入极端值（validateDesign / applyImport）：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const V = expr => w.eval(`(() => { const s = JSON.parse(JSON.stringify(state)); ${expr}; return validateDesign(s); })()`);
  ok(V('s.furniture[0].cx = 1e999') !== null, '家具 cx=1e999（Infinity）被拒');
  ok(V('s.furniture[0].cx = NaN') !== null, '家具 cx=NaN 被拒（注：真实 JSON 文件无法携带 NaN）');
  ok(V('s.furniture[0].w = -5') !== null, '家具负宽被拒');
  ok(V('s.furniture[0].w = 0') !== null, '家具零宽被拒');
  ok(V('s.furniture[1].id = s.furniture[0].id') !== null, '家具重复 id 被拒');
  ok(V('s.furniture[0].cx = 1e9') !== null, '家具 cx=1e9（超 1e8 上限）被拒');
  ok(V('s.furniture[0].cx = 5e7') === null, '家具 cx=5e7（上限内）通过');
  ok(V('s.furniture[0].rot = 1e308') === null, '家具 rot=1e308 通过校验（靠应用时归一化兜底）');
  ok(V('s.measures = [{a:{x:1e999,y:0},b:{x:0,y:0}}]') !== null, '测量坐标 Infinity 被拒');
  const mBig = V('s.measures = [{a:{x:1e308,y:0},b:{x:-1e308,y:0}}]');
  console.log(`    [实测] 测量坐标 ±1e308 的校验结果：${mBig === null ? '通过（无范围上限）' : '被拒：' + mBig}`);
  // rot 极端值应用后归一化 + 巨型测量应用后渲染不抛错
  let threw = '';
  try {
    w.eval(`(() => { const s = JSON.parse(JSON.stringify(state)); s.furniture[0].rot = 1e308; applyImport(s); })()`);
  } catch(e) { threw = String(e); }
  const rot = w.eval('state.furniture[0].rot');
  ok(!threw && rot >= 0 && rot < 360, `rot=1e308 导入后归一化到 [0,360)：实测 ${rot}`);
  threw = '';
  try {
    w.eval(`(() => { const s = JSON.parse(JSON.stringify(state)); s.measures = [{a:{x:1e308,y:0},b:{x:-1e308,y:0}}]; applyImport(s); renderAll(); })()`);
  } catch(e) { threw = String(e); }
  console.log(`    [实测] ±1e308 测量导入+渲染：${threw ? '抛错 ' + threw : '未抛错'}`);
  dom.window.close();
}

/* ---------- D. 保存/恢复边角 ---------- */
console.log('D. 保存与恢复边角：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const S0 = w.eval('JSON.stringify(state)');
  // 恢复默认（#reset 两步确认）后撤销
  const btn = w.document.querySelector('#reset');
  btn.click(); await tick(30); btn.click(); await tick(30);
  const afterReset = w.eval('JSON.stringify(state)');
  ok(afterReset !== S0, '恢复默认后方案已变更');
  w.eval('undo()');
  ok(w.eval('JSON.stringify(state)') === S0, '恢复默认可撤销回到恢复前');
  ok(w.localStorage.getItem('huxing-design-v1') === w.eval('JSON.stringify(state)'), '撤销后存档与内存状态一致（已落盘）');
  w.eval('redo()');
  ok(w.eval('JSON.stringify(state)') === afterReset, '重做可回到默认方案');
  ok(w.localStorage.getItem('huxing-design-v1') === w.eval('JSON.stringify(state)'), '重做后存档同步落盘');
  // 导入后撤销
  const S1 = w.eval('JSON.stringify(state)');
  w.eval(`(() => { const s = JSON.parse(JSON.stringify(state)); s.furniture = [...s.furniture, {id:'fx-audit2', type:'sofa', name:'沙发', cx:1000, cy:1000, w:2000, d:900, rot:0, color:'#a89a83'}]; applyImport(s); })()`);
  ok(w.eval('state.furniture.some(f => f.id === "fx-audit2")'), '导入已应用');
  w.eval('undo()');
  ok(w.eval('JSON.stringify(state)') === S1, '导入可撤销回到导入前');
  dom.window.close();
}

/* ---------- E. setView 健壮性（以拒绝型 View3D 桩模拟 3D 引擎启动失败） ---------- */
console.log('E. setView 异常复位：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  w.eval(`window.View3D = {enter: () => Promise.reject(new Error('webgl boom')), exit: () => Promise.resolve(), sync(){}, shot(){}, groundAt(){ return null; }, relang(){}, flyToRoom(){}, walking: () => false}`);
  const r1 = await w.eval('setView("3d").then(() => "resolved", () => "rejected")');
  console.log(`    [实测] enter() 拒绝后 setView 结果=${r1}，switching=${w.eval('switching')}，viewMode=${w.eval('viewMode')}，body.busy=${w.document.body.classList.contains('busy')}，body.m3d=${w.document.body.classList.contains('m3d')}`);
  ok(w.eval('switching') === false, 'enter() 失败后 switching 应复位（期望行为）');
  ok(!w.document.body.classList.contains('busy'), 'enter() 失败后 body.busy 应移除（期望行为）');
  const r2 = await w.eval('setView("2d").then(() => "resolved", () => "rejected")');
  console.log(`    [实测] 失败后再点 2D：结果=${r2}，viewMode=${w.eval('viewMode')}，switching=${w.eval('switching')}`);
  ok(w.eval('viewMode') === '2d', '失败后应能切回 2D（期望行为）');
  dom.window.close();
}

console.log(`\n探针汇总：${pass} 项符合期望，${fail} 项与期望不符（即复现缺陷）`);
