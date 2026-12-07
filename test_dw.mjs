/* 六期回归：门窗设置易用性。
 * 覆盖：命中带放宽（48/32px 换算）、可见线加粗（8–10px）+ 与图例同色、可见线双保险命中
 * （data-seg + pointer-events=stroke）、就近吸附（40 屏幕 px 内点偏也能切换）、点空轻点节流
 * 提示、模式保持（退出重进仍是 openings）；并复跑原 diag 场景（正中点击循环 / touch /
 * 拖块后点段 / 入户段）。
 * 说明：jsdom 无布局与真实命中测试，"点中线条"按 diag 探针的既有方式模拟——把事件派发到
 * 目标元素上；吸附路径则把事件派发到 svg 本体，由处理器按坐标真实计算距离，不是模拟。
 * iOS WebKit 对透明 stroke 的真实命中行为无头环境测不了，属代码级验证（见 INTEGRATION Phase 6）。
 * 跑法：node test_dw.mjs */
import {JSDOM, VirtualConsole} from 'jsdom';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond){ pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };

function boot(){
  const vc = new VirtualConsole();
  const vcErrors = [];
  vc.on('jsdomError', e => vcErrors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  vc.on('error', m => vcErrors.push('console.error: ' + m));
  const dom = new JSDOM(html, {url: 'https://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window){
      window.alert = () => {};
      window.matchMedia = q => ({matches: false, media: q, addEventListener(){}, removeEventListener(){}});
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      window.confirm = () => { throw new Error('native confirm() used'); };
      window.URL.createObjectURL = () => 'blob:x'; window.URL.revokeObjectURL = () => {};
      window.HTMLCanvasElement.prototype.getContext = () => null;
      window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 0);
      window.Element.prototype.setPointerCapture = function(){};
      window.Element.prototype.releasePointerCapture = function(){};
      window.SVGSVGElement.prototype.createSVGPoint = function(){
        return {x: 0, y: 0, matrixTransform: function(){
          const v = window.eval('({x0: view.x0, y0: view.y0, s: view.s})');
          return {x: v.x0 + this.x / v.s, y: v.y0 + this.y / v.s};
        }};
      };
      window.SVGSVGElement.prototype.getScreenCTM = function(){ return {inverse: () => ({})}; };
    }});
  const w = dom.window;
  const winErrors = [];
  w.addEventListener('error', e => winErrors.push(String(e.message)));
  return {dom, w, vcErrors, winErrors};
}
const pev = (w, type, id, x, y, ptype = 'mouse') => {
  const ev = new w.MouseEvent(type, {bubbles: true, clientX: x, clientY: y});
  Object.defineProperties(ev, {pointerId: {value: id}, pointerType: {value: ptype}});
  return ev;
};
const segMidClient = (w, line) => {
  const v = JSON.parse(w.eval('JSON.stringify({x0: view.x0, y0: view.y0, s: view.s})'));
  const x1 = +line.getAttribute('x1'), y1 = +line.getAttribute('y1'), x2 = +line.getAttribute('x2'), y2 = +line.getAttribute('y2');
  return {cx: ((x1 + x2) / 2 - v.x0) * v.s, cy: ((y1 + y2) / 2 - v.y0) * v.s, horiz: y1 === y2};
};
const LEGEND = ['#7fb3d5', '#f4a259', '#8fbc94', '#d8d3c3'];

console.log('六期回归（门窗易用性）：');
{
  const {dom, w, vcErrors, winErrors} = boot(); await tick(200);
  const d = w.document, svg = d.querySelector('#plan');
  d.querySelector('#editOpen').click();
  ok(w.eval('ED.mode') === 'blocks', '首次进入编辑默认 blocks 模式');
  d.querySelector('[data-edmode="openings"]').click();
  ok(w.eval('ED.mode') === 'openings', '切到门窗模式');

  /* --- 命中带 / 可见线宽度与颜色（强制手机量级缩放复查换算） --- */
  // jsdom 无布局，启动时 view.x0/y0 为 NaN（真实浏览器有布局、是正常数值）；这里把视图设成
  // 已知值，后续所有坐标类断言（吸附/平移）才有意义——与 diag 探针强制 view.s 的处理同理。
  w.eval('view.x0 = 0; view.y0 = 0; view.s = 0.045; renderEdit();');
  const segLines = [...d.querySelectorAll('#gEdit line[data-seg]')];
  const hitLines = segLines.filter(el => el.getAttribute('stroke') === 'rgba(0,0,0,0)');
  const visLines = segLines.filter(el => el.getAttribute('stroke') !== 'rgba(0,0,0,0)');
  const nSegs = JSON.parse(w.eval('JSON.stringify(edSegs().shared.length + edSegs().ext.length)'));
  ok(hitLines.length === nSegs && visLines.length === nSegs, `每段两条线（透明命中线 + 可见线）：段 ${nSegs}，命中线 ${hitLines.length}，可见线 ${visLines.length}`);
  const hw = +hitLines[0].getAttribute('stroke-width');
  ok(Math.abs(hw * 0.045 - 32) < 1.5, `命中带宽已更新：stroke-width=${hw}mm × s=0.045 ≈ ${(hw * 0.045).toFixed(1)} 屏幕 px（目标 32，非粗指针）`);
  const vw = +visLines[0].getAttribute('stroke-width');
  ok(Math.abs(vw * 0.045 - 8) < 1.2, `可见线宽随缩放：stroke-width=${vw}mm × s=0.045 ≈ ${(vw * 0.045).toFixed(1)} 屏幕 px（目标约 8）`);
  ok(visLines.every(el => el.getAttribute('data-seg') && el.getAttribute('data-kind')), '可见线全部带 data-seg / data-kind（双保险命中）');
  ok(visLines.every(el => el.getAttribute('pointer-events') === 'stroke'), '可见线全部 pointer-events=stroke');
  ok(hitLines.every(el => el.getAttribute('pointer-events') === 'stroke'), '透明命中线 pointer-events=stroke（不变）');
  ok(visLines.every(el => LEGEND.includes(el.getAttribute('stroke'))), '可见线颜色与面板图例同一套色值（#7fb3d5/#f4a259/#8fbc94/#d8d3c3）');

  /* --- 原 diag 场景 1：正中点击循环（mouse，派发到命中线元素） --- */
  const exLine = d.querySelector('#gEdit line[data-seg][data-kind="ex"]');
  const exKey = exLine.dataset.seg;
  const m1 = segMidClient(w, exLine);
  exLine.dispatchEvent(pev(w, 'pointerdown', 1, m1.cx, m1.cy));
  ok(w.eval('ED.openings[' + JSON.stringify(exKey) + ']') === 'door', '正中点击外墙段：win→door');
  svg.dispatchEvent(pev(w, 'pointerup', 1, m1.cx, m1.cy));
  const exLine2 = [...d.querySelectorAll('#gEdit line[data-seg]')].find(el => el.dataset.seg === exKey);
  exLine2.dispatchEvent(pev(w, 'pointerdown', 1, m1.cx, m1.cy));
  ok(w.eval('ED.openings[' + JSON.stringify(exKey) + ']') === 'none', '再次点击：door→none（一次点击只循环一次，无双重触发）');
  svg.dispatchEvent(pev(w, 'pointerup', 1, m1.cx, m1.cy));

  /* 可见线本身点中也生效（双保险的另一半：派发到可见线元素；须重查——前面的点击已重绘过 #gEdit） */
  const visEx = [...d.querySelectorAll('#gEdit line[data-seg]')].find(el => el.dataset.kind === 'ex' && el.getAttribute('stroke') !== 'rgba(0,0,0,0)' && el.dataset.seg !== exKey);
  const vk = visEx.dataset.seg, mv = segMidClient(w, visEx);
  const vBefore = w.eval('ED.openings[' + JSON.stringify(vk) + ']');
  visEx.dispatchEvent(pev(w, 'pointerdown', 2, mv.cx, mv.cy));
  const vAfter = w.eval('ED.openings[' + JSON.stringify(vk) + ']');
  ok(!!vAfter && vAfter !== vBefore, `点可见线本身同样循环（${vBefore || 'win'} → ${vAfter}）`);
  svg.dispatchEvent(pev(w, 'pointerup', 2, mv.cx, mv.cy));

  /* --- 原 diag 场景 2：touch 点段 --- */
  const exLine3 = [...d.querySelectorAll('#gEdit line[data-seg][data-kind="ex"]')].find(el => el.dataset.seg !== exKey && el.dataset.seg !== vk);
  const k3 = exLine3.dataset.seg, m3 = segMidClient(w, exLine3);
  exLine3.dispatchEvent(pev(w, 'pointerdown', 7, m3.cx, m3.cy, 'touch'));
  ok(w.eval('ED.openings[' + JSON.stringify(k3) + ']') === 'door', 'touch 点外墙段同样生效（win→door）');
  svg.dispatchEvent(pev(w, 'pointerup', 7, m3.cx, m3.cy, 'touch'));

  /* --- 原 diag 场景 3：入户段点击有响应 --- */
  const ek = w.eval('edEntryKey()');
  const entryLine = [...d.querySelectorAll('#gEdit line[data-seg]')].find(el => el.dataset.seg === ek);
  ok(!!entryLine, '入户段有对应段线');
  if (entryLine){
    const me = segMidClient(w, entryLine);
    const eBefore = w.eval('ED.openings[' + JSON.stringify(ek) + ']');
    entryLine.dispatchEvent(pev(w, 'pointerdown', 3, me.cx, me.cy));
    const eAfter = w.eval('ED.openings[' + JSON.stringify(ek) + ']');
    ok(!!eAfter && eAfter !== eBefore, `入户段点击有响应（${eBefore || 'win'} → ${eAfter}）`);
    svg.dispatchEvent(pev(w, 'pointerup', 3, me.cx, me.cy));
  }

  /* --- 就近吸附：偏离段中点约 20 屏幕 px（派发到 svg 本体，走处理器坐标计算） --- */
  const snapLine = [...d.querySelectorAll('#gEdit line[data-seg][data-kind="ex"]')]
    .find(el => ![exKey, vk, k3, ek].includes(el.dataset.seg));
  const sk = snapLine.dataset.seg, ms = segMidClient(w, snapLine);
  const x0Snap = w.eval('view.x0'), y0Snap = w.eval('view.y0');
  const off1 = ms.horiz ? {x: ms.cx, y: ms.cy + 20} : {x: ms.cx + 20, y: ms.cy};
  svg.dispatchEvent(pev(w, 'pointerdown', 4, off1.x, off1.y));
  ok(w.eval('ED.openings[' + JSON.stringify(sk) + ']') === 'door', '偏离约 20px 点击被吸附到最近段并循环（win→door）');
  ok(w.eval('view.x0') === x0Snap && w.eval('view.y0') === y0Snap, '吸附命中不触发平移');
  svg.dispatchEvent(pev(w, 'pointerup', 4, off1.x, off1.y));

  /* 吸附半径边缘：偏离约 35 屏幕 px（在 40px 半径内）点共墙段 */
  const inLine = d.querySelector('#gEdit line[data-seg][data-kind="in"]');
  const ik = inLine.dataset.seg, mi = segMidClient(w, inLine);
  const iBefore = w.eval('ED.openings[' + JSON.stringify(ik) + ']');
  const off2 = mi.horiz ? {x: mi.cx, y: mi.cy - 35} : {x: mi.cx - 35, y: mi.cy};
  svg.dispatchEvent(pev(w, 'pointerdown', 5, off2.x, off2.y));
  const iAfter = w.eval('ED.openings[' + JSON.stringify(ik) + ']');
  ok(!!iAfter && iAfter !== iBefore, `偏离约 35px 点击吸附到共墙段并循环（${iBefore || 'door'} → ${iAfter}）`);
  svg.dispatchEvent(pev(w, 'pointerup', 5, off2.x, off2.y));

  /* --- 点空轻点：远离所有段 → 节流提示 + openings 不变 + 不平移 --- */
  const v45 = JSON.parse(w.eval('JSON.stringify({x0: view.x0, y0: view.y0, s: view.s})'));
  const far = {x: (2000 - v45.x0) * v45.s, y: (5050 - v45.y0) * v45.s};   // 客厅块中心（mm 2000,5050），离最近段 >1700mm
  const opBefore = w.eval('JSON.stringify(ED.openings)');
  svg.dispatchEvent(pev(w, 'pointerdown', 6, far.x, far.y));
  svg.dispatchEvent(pev(w, 'pointerup', 6, far.x + 2, far.y + 1));
  const toastEl = d.querySelector('#toast');
  ok(toastEl.classList.contains('show') && toastEl.textContent.includes('彩色的墙段'), '远离所有段轻点 → 弹出「点彩色的墙段…」提示');
  ok(w.eval('JSON.stringify(ED.openings)') === opBefore, '轻点落空不改 openings');
  ok(w.eval('view.x0') === v45.x0 && w.eval('view.y0') === v45.y0, '轻点落空不平移画布');

  /* 拖动平移：位移大 → 正常 pan、不弹提示 */
  toastEl.classList.remove('show'); toastEl.textContent = '';
  svg.dispatchEvent(pev(w, 'pointerdown', 7, far.x, far.y));
  svg.dispatchEvent(pev(w, 'pointermove', 7, far.x + 30, far.y));
  svg.dispatchEvent(pev(w, 'pointerup', 7, far.x + 30, far.y));
  ok(w.eval('view.x0') !== v45.x0, '远离段拖动仍是平移（view.x0 变化）');
  ok(!toastEl.textContent.includes('彩色的墙段'), '拖动平移不弹点空提示');

  /* --- 原 diag 场景 4：blocks 模式拖块后回门窗点段仍生效 --- */
  d.querySelector('[data-edmode="blocks"]').click();
  const blk = d.querySelector('#gEdit [data-block]');
  blk.dispatchEvent(pev(w, 'pointerdown', 8, 60, 50));
  svg.dispatchEvent(pev(w, 'pointermove', 8, 160, 50));
  svg.dispatchEvent(pev(w, 'pointerup', 8, 160, 50));
  d.querySelector('[data-edmode="openings"]').click();
  const segAD = d.querySelector('#gEdit line[data-seg][data-kind="ex"]');
  const kAD = segAD.dataset.seg, mAD = segMidClient(w, segAD);
  const bAD = w.eval('ED.openings[' + JSON.stringify(kAD) + ']');
  segAD.dispatchEvent(pev(w, 'pointerdown', 9, mAD.cx, mAD.cy));
  const aAD = w.eval('ED.openings[' + JSON.stringify(kAD) + ']');
  ok(!!aAD && aAD !== bAD, `拖块后点段仍生效（${bAD || 'win'} → ${aAD}）`);
  svg.dispatchEvent(pev(w, 'pointerup', 9, mAD.cx, mAD.cy));

  /* --- 模式保持：退出重进仍是 openings；切回 blocks 后重进是 blocks --- */
  d.querySelector('#edExit').click();
  d.querySelector('#editOpen').click();
  ok(w.eval('ED.mode') === 'openings', '退出重进后模式保持 openings（不再被重置为 blocks）');
  ok(d.querySelector('[data-edmode="openings"]').classList.contains('on'), '重进后门窗按钮带 on 高亮');
  ok(d.querySelectorAll('#gEdit line[data-seg]').length > 0, '重进后直接画出门窗段线');
  d.querySelector('[data-edmode="blocks"]').click();
  d.querySelector('#edExit').click();
  d.querySelector('#editOpen').click();
  ok(w.eval('ED.mode') === 'blocks', '切回 blocks 后重进保持 blocks（记忆双向更新）');
  d.querySelector('#edExit').click();

  ok(winErrors.length === 0, '全程 window error 为 0' + (winErrors.length ? '：' + winErrors.join(' | ') : ''));
  ok(vcErrors.length === 0, '全程 virtualConsole 错误为 0' + (vcErrors.length ? '：' + vcErrors.join(' | ') : ''));
  dom.window.close();
}

console.log(`\n六期回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
