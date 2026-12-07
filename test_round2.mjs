/* 五期回归（第二轮审计整改）：pointercancel 分流 / setView 异常复位 / measures 上限。
 * 运行验证：修复 1（主模式 cancel 回滚 + 捏合转场不提交）、修复 2（编辑器拖块/缩放 cancel 回滚）、
 *          修复 4（setView try/finally 回滚）、修复 5（失败文案）、修复 8（measures 量级上限 + sanitize 剔除）。
 * 未运行验证（代码级）：修复 3（3D 画布 endF cancel 回滚）、修复 6（webglcontextlost 监听）、
 *          修复 7（lampG clearGroup dispose）——jsdom 无 WebGL，仅在文件末尾做标注清楚的静态源码检查，
 *          不冒充运行通过；三者的行为正确性靠与主模式同构的代码审查保证（见 AUDIT2 五期修复状态）。 */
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
      // jsdom 未实现 createSVGPoint/getScreenCTM：按页面自身 view 状态补等价变换（rect 恒为 0）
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

/* ---------- 修复 1：主模式家具拖动 pointercancel 回滚 ---------- */
console.log('修复 1 主模式 pointercancel：');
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
  ok(w.eval('state.furniture[0].cx') !== f0.cx, '拖动中家具已实时移动');
  svg.dispatchEvent(pev(w, 'pointercancel', 1, cxS + 100, cyS));
  ok(w.eval('state.furniture[0].cx') === f0.cx, 'pointercancel 后家具坐标回滚到拖前');
  ok(w.eval('JSON.stringify(state.furniture[0])') === JSON.stringify(f0), 'pointercancel 后整条家具记录与拖前逐字一致');
  ok(w.eval('undoStack.length') === u0, 'pointercancel 不产生撤销记录');
  dom.window.close();
}
{
  // 对照组：pointerup 仍正常提交（防过度回滚）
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
  // 捏合转场：触屏单指拖动中第二指落下 → 回滚 + 不入栈 + 捏合建立
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const f0 = JSON.parse(w.eval('JSON.stringify(state.furniture[0])'));
  const u0 = w.eval('undoStack.length');
  const el = w.document.querySelector(`[data-fid="${f0.id}"]`);
  const cxS = f0.cx * .06, cyS = f0.cy * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS, 'touch'));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS + 100, cyS, 'touch'));
  ok(w.eval('state.furniture[0].cx') !== f0.cx, '捏合前单指拖动已实时移动');
  svg.dispatchEvent(pev(w, 'pointerdown', 2, cxS + 200, cyS, 'touch'));
  ok(w.eval('state.furniture[0].cx') === f0.cx, '第二指落下：进行中的家具拖动被回滚');
  ok(w.eval('undoStack.length') === u0, '第二指落下：不产生撤销记录');
  ok(w.eval('!!pinch') === true, '第二指落下：捏合正常建立');
  dom.window.close();
}

/* ---------- 修复 2：编辑器拖块/缩放 pointercancel 回滚 ---------- */
console.log('修复 2 编辑器 pointercancel：');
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
  ok(w.eval('ED.blocks.find(b => b.id === "s5").y') !== b0.y, '拖动中块已实时移动');
  svg.dispatchEvent(pev(w, 'pointercancel', 1, cxS, cyS + 60));
  ok(w.eval('ED.blocks.find(b => b.id === "s5").y') === b0.y, 'pointercancel 后块恢复拖前位置');
  ok(w.eval('ED.ustack.length') === u0, 'pointercancel 不入编辑器撤销栈');
  const draft = w.localStorage.getItem('huxing-edit-draft');
  ok(draft === null || JSON.parse(draft).blocks.find(b => b.id === 's5').y === b0.y, 'pointercancel 后草稿不含被打断的新位置');
  dom.window.close();
}
{
  // 缩放手柄拖动 cancel 同样回滚
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('enterEdit()');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  w.eval("selectBlock('s5')"); w.eval('renderEdit()');   // selectBlock 本身不重绘画布，手柄由 renderEdit 画出（真实点选流程亦然）
  const b0 = JSON.parse(w.eval('JSON.stringify(ED.blocks.find(b => b.id === "s5"))'));
  const u0 = w.eval('ED.ustack.length');
  const hEl = w.document.querySelector('[data-handle="se"]');
  ok(!!hEl, '选中块后 SE 缩放手柄存在');
  const seX = (b0.x + b0.w) * .06, seY = (b0.y + b0.h) * .06;
  hEl.dispatchEvent(pev(w, 'pointerdown', 1, seX, seY));
  svg.dispatchEvent(pev(w, 'pointermove', 1, seX + 60, seY + 60));   // 向东南拉 1000mm
  ok(w.eval('ED.blocks.find(b => b.id === "s5").w') !== b0.w, '缩放拖动中块尺寸已实时变化');
  svg.dispatchEvent(pev(w, 'pointercancel', 1, seX + 60, seY + 60));
  const bA = JSON.parse(w.eval('JSON.stringify(ED.blocks.find(b => b.id === "s5"))'));
  ok(bA.w === b0.w && bA.h === b0.h && bA.x === b0.x && bA.y === b0.y, '缩放 pointercancel 后块矩形整体恢复拖前');
  ok(w.eval('ED.ustack.length') === u0, '缩放 pointercancel 不入编辑器撤销栈');
  dom.window.close();
}
{
  // 对照组：编辑器 pointerup 仍提交 + 入栈（防过度回滚）
  const dom = boot(); const w = dom.window; await tick(200);
  const svg = w.document.querySelector('#plan');
  w.eval('enterEdit()');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');
  const b0 = JSON.parse(w.eval('JSON.stringify(ED.blocks.find(b => b.id === "s5"))'));
  const u0 = w.eval('ED.ustack.length');
  const el = w.document.querySelector('[data-block="s5"]');
  const cxS = (b0.x + b0.w / 2) * .06, cyS = (b0.y + b0.h / 2) * .06;
  el.dispatchEvent(pev(w, 'pointerdown', 1, cxS, cyS));
  svg.dispatchEvent(pev(w, 'pointermove', 1, cxS, cyS + 60));
  svg.dispatchEvent(pev(w, 'pointerup', 1, cxS, cyS + 60));
  ok(w.eval('ED.blocks.find(b => b.id === "s5").y') !== b0.y, '对照：编辑器 pointerup 后块停留在新位置');
  ok(w.eval('ED.ustack.length') === u0 + 1, '对照：编辑器 pointerup 入一条撤销记录');
  dom.window.close();
}

/* ---------- 修复 4/5：setView 异常复位 + 失败文案 ---------- */
console.log('修复 4/5 setView 健壮性：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  w.eval(`window.View3D = {enter: () => Promise.reject(new Error('webgl boom')), exit: () => Promise.resolve(), sync(){}, shot(){}, groundAt(){ return null; }, relang(){}, flyToRoom(){}, walking: () => false}`);
  const r1 = await w.eval('setView("3d").then(() => "resolved", () => "rejected")');
  ok(r1 === 'resolved', 'enter() 拒绝后 setView 不再把拒绝抛给调用方（内部已处理）');
  ok(w.eval('switching') === false, 'enter() 失败后 switching 复位');
  ok(w.eval('viewMode') === '2d', 'enter() 失败后 viewMode 回滚到 2d');
  ok(!w.document.body.classList.contains('busy'), 'enter() 失败后 body.busy 已移除');
  ok(!w.document.body.classList.contains('m3d'), 'enter() 失败后 body.m3d 已移除');
  const toastTxt = w.document.querySelector('#toast').textContent;
  ok(toastTxt.includes('3D 模块加载失败') && toastTxt.includes('刷新'), '失败 toast 为新文案（含刷新重试指引）');
  ok(!toastTxt.includes('联网'), '失败 toast 不再出现"联网加载 three.js"的过时说法');
  // 换成可用的桩：再次切换应成功（不锁死）
  w.eval('window.View3D.enter = () => Promise.resolve()');
  await w.eval('setView("3d")');
  ok(w.eval('viewMode') === '3d' && w.document.body.classList.contains('m3d'), '失败后再次切换 3D 可成功');
  ok(w.eval('switching') === false && !w.document.body.classList.contains('busy'), '成功切换后 switching/busy 正常复位');
  // exit() 抛错：回滚到 3d、状态不锁死
  w.eval('window.View3D.exit = () => Promise.reject(new Error("exit boom"))');
  const r2 = await w.eval('setView("2d").then(() => "resolved", () => "rejected")');
  ok(r2 === 'resolved', 'exit() 拒绝后 setView 内部处理、不抛给调用方');
  ok(w.eval('viewMode') === '3d', 'exit() 失败后 viewMode 回滚到 3d');
  ok(w.document.body.classList.contains('m3d'), 'exit() 失败后 body.m3d 保留（仍处 3D）');
  ok(w.eval('switching') === false && !w.document.body.classList.contains('busy'), 'exit() 失败后 switching/busy 复位');
  w.eval('window.View3D.exit = () => Promise.resolve()');
  await w.eval('setView("2d")');
  ok(w.eval('viewMode') === '2d', 'exit 恢复后可正常切回 2D');
  dom.window.close();
}

/* ---------- 修复 8：measures 量级上限 ---------- */
console.log('修复 8 measures 上限：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const V = expr => w.eval(`(() => { const s = JSON.parse(JSON.stringify(state)); ${expr}; return validateDesign(s); })()`);
  ok(V('s.measures = [{a:{x:1e308,y:0},b:{x:-1e308,y:0}}]') !== null, '测量坐标 ±1e308 被拒');
  ok(V('s.measures = [{a:{x:100000001,y:0},b:{x:0,y:0}}]') !== null, '测量坐标刚超 1e8 被拒');
  ok(V('s.measures = [{a:{x:1e8,y:-1e8},b:{x:5e7,y:0}}]') === null, '测量坐标在 1e8 上限内通过');
  const kept = w.eval(`(() => { const s = JSON.parse(JSON.stringify(state));
    s.measures = [{a:{x:1e308,y:0},b:{x:0,y:0}}, {a:{x:100,y:200},b:{x:300,y:400}}];
    const out = sanitizeDesign(s); return out ? out.measures.length : -1; })()`);
  ok(kept === 1, 'sanitize 路径剔除超限测量、保留合法测量（老存档恢复不带毒）');
  dom.window.close();
}

/* ---------- 修复 3/6/7：静态源码检查（代码级验证，未运行验证） ---------- */
console.log('修复 3/6/7 静态检查（仅代码级，未运行验证）：');
{
  const i = html.indexOf('const endF');
  const endFBody = i >= 0 ? html.slice(i, i + 700) : '';
  ok(endFBody.includes("e.type === 'pointercancel'") && endFBody.includes('JSON.parse(d.before)'), '修复 3：endF 含 pointercancel 回滚分支（代码级）');
  ok(html.includes('webglcontextlost'), '修复 6：已注册 webglcontextlost 监听（代码级）');
  ok(html.includes('clearGroup(lampG, true)'), '修复 7：buildArch 中 lampG 走 clearGroup dispose 路径（代码级）');
}

console.log(`\n五期回归：${pass} 通过，${fail} 失败`);
if (fail) process.exitCode = 1;
