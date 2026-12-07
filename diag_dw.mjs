/* 门窗模式只读诊断探针：模式切换 / 段点击（mouse+touch）/ 状态依赖 / 入户段 / 异常捕获。
 * 不改源码。跑法：node diag_dw.mjs */
import {JSDOM, VirtualConsole} from 'jsdom';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond){ pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };
const info = msg => console.log('  · ' + msg);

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
  return {cx: ((x1 + x2) / 2 - v.x0) * v.s, cy: ((y1 + y2) / 2 - v.y0) * v.s};
};
const visColorOf = line => { const n = line.nextElementSibling; return n ? n.getAttribute('stroke') : null; };

/* ============ 主场景：样板起始积木，进编辑 → 门窗模式 → 点段 ============ */
console.log('主场景（mouse）：');
{
  const {dom, w, vcErrors, winErrors} = boot(); await tick(200);
  const d = w.document, svg = d.querySelector('#plan');
  d.querySelector('#editOpen').click();
  ok(w.eval('ED.on') === true, '进入编辑 ED.on=true');
  ok(w.eval('ED.blocks.length') === 5, '起始积木 5 块');

  /* --- 1. 模式切换本身 --- */
  const btnOp = d.querySelector('[data-edmode="openings"]');
  btnOp.click();
  ok(w.eval('ED.mode') === 'openings', '点「门窗」后 ED.mode=openings（实际 ' + w.eval('ED.mode') + '）');
  ok(btnOp.classList.contains('on'), '门窗按钮带 on 高亮');
  const segs = [...d.querySelectorAll('#gEdit [data-seg]')];
  const exSegs = segs.filter(el => el.dataset.kind === 'ex'), inSegs = segs.filter(el => el.dataset.kind === 'in');
  ok(segs.length > 0, `墙段命中线已渲染：共 ${segs.length}（外 ${exSegs.length} / 内 ${inSegs.length}）`);
  ok(segs.every(el => el.getAttribute('pointer-events') === 'stroke'), '命中线 pointer-events=stroke');
  const vs = w.eval('view.s'), sw0 = +segs[0].getAttribute('stroke-width');
  info(`view.s=${vs}，命中线 stroke-width=${sw0}mm → 屏幕 ${(sw0 * vs).toFixed(1)}px（jsdom 无布局，view 为默认值）`);
  // 模拟手机真实缩放：390px 宽看约 8.7m → s≈0.045，强制重绘后复查换算
  w.eval('view.s = 0.045; renderEdit();');
  const sw1 = +d.querySelector('#gEdit [data-seg]').getAttribute('stroke-width');
  info(`强制 view.s=0.045 重绘：stroke-width=${sw1}mm → 屏幕 ${(sw1 * 0.045).toFixed(1)}px`);
  ok(Math.abs(sw1 * 0.045 - 24) < 1.5, '非粗指针下命中带 ≈24 屏幕 px（换算正确）');
  w.eval('view.s = ' + vs + '; renderEdit();');

  /* --- 2. 点外墙段（mouse，事件直接派发到命中线元素） --- */
  const exLine = d.querySelector('#gEdit [data-seg][data-kind="ex"]');
  const exKey = exLine.dataset.seg;
  const before = w.eval('ED.openings[' + JSON.stringify(exKey) + ']') || '(默认 win)';
  const colBefore = visColorOf(exLine);
  const {cx, cy} = segMidClient(w, exLine);
  exLine.dispatchEvent(pev(w, 'pointerdown', 1, cx, cy));
  const after1 = w.eval('ED.openings[' + JSON.stringify(exKey) + ']');
  ok(after1 === 'door', `外墙段 pointerdown 后 openings[${exKey}] win→door（前=${before}，后=${after1}）`);
  const exLine2 = d.querySelector('#gEdit [data-seg][data-kind="ex"]');
  ok(visColorOf(exLine2) !== colBefore, `重绘后可见线颜色变化（${colBefore} → ${visColorOf(exLine2)}）`);
  info('重绘后首个外墙段 key = ' + exLine2.dataset.seg + '（原 key = ' + exKey + '）');
  svg.dispatchEvent(pev(w, 'pointerup', 1, cx, cy));
  // pointerup 会触发 edEndDrag→renderEdit 再次替换 innerHTML，必须重查元素（旧引用已脱离文档，事件不再冒泡到 svg）
  const exLine2b = [...d.querySelectorAll('#gEdit [data-seg]')].find(el => el.dataset.seg === exKey);
  exLine2b.dispatchEvent(pev(w, 'pointerdown', 1, cx, cy));
  info('第二次点击后该 key 值 = ' + w.eval('ED.openings[' + JSON.stringify(exKey) + ']'));
  ok(w.eval('ED.openings[' + JSON.stringify(exKey) + ']') === 'none', '第二次点击 door→none');
  svg.dispatchEvent(pev(w, 'pointerup', 1, cx, cy));

  /* --- 2b. 点共墙段（mouse） --- */
  const inLine = d.querySelector('#gEdit [data-seg][data-kind="in"]');
  const inKey = inLine.dataset.seg;
  const inBefore = w.eval('ED.openings[' + JSON.stringify(inKey) + ']') || '(默认)';
  const m2 = segMidClient(w, inLine);
  inLine.dispatchEvent(pev(w, 'pointerdown', 2, m2.cx, m2.cy));
  const inAfter = w.eval('ED.openings[' + JSON.stringify(inKey) + ']');
  info(`内墙段 ${inKey}：前=${inBefore} 后=${inAfter}`);
  ok(!!inAfter && inAfter !== inBefore, '内墙段点击后 openings 有变化');
  svg.dispatchEvent(pev(w, 'pointerup', 2, m2.cx, m2.cy));

  /* --- 2c. touch 指针类型点外墙段 --- */
  const exLine3 = [...d.querySelectorAll('#gEdit [data-seg][data-kind="ex"]')][1];
  const k3 = exLine3.dataset.seg, m3 = segMidClient(w, exLine3);
  exLine3.dispatchEvent(pev(w, 'pointerdown', 7, m3.cx, m3.cy, 'touch'));
  ok(w.eval('ED.openings[' + JSON.stringify(k3) + ']') === 'door', 'touch pointerdown 同样生效（win→door）');
  svg.dispatchEvent(pev(w, 'pointerup', 7, m3.cx, m3.cy, 'touch'));

  /* --- 5. 入户段（★）点击 --- */
  const ek = w.eval('edEntryKey()');
  info('当前入户段 key = ' + ek);
  const entryLine = [...d.querySelectorAll('#gEdit [data-seg]')].find(el => el.dataset.seg === ek);
  ok(!!entryLine, '入户段在画布上有对应命中线');
  if (entryLine){
    const me = segMidClient(w, entryLine);
    const eBefore = w.eval('ED.openings[' + JSON.stringify(ek) + ']') || '(默认 win)';
    entryLine.dispatchEvent(pev(w, 'pointerdown', 3, me.cx, me.cy));
    const eAfter = w.eval('ED.openings[' + JSON.stringify(ek) + ']');
    info(`入户段点击：前=${eBefore} 后=${eAfter}`);
    ok(!!eAfter, '入户段点击有响应（未被吞/未中断）');
    svg.dispatchEvent(pev(w, 'pointerup', 3, me.cx, me.cy));
  }

  /* --- 3a. 状态依赖：先在 blocks 模式拖动一块，再回门窗模式点段 --- */
  d.querySelector('[data-edmode="blocks"]').click();
  const blk = d.querySelector('#gEdit [data-block]');
  blk.dispatchEvent(pev(w, 'pointerdown', 4, 60, 50));
  svg.dispatchEvent(pev(w, 'pointermove', 4, 160, 50));
  svg.dispatchEvent(pev(w, 'pointerup', 4, 160, 50));
  d.querySelector('[data-edmode="openings"]').click();
  const segAfterDrag = d.querySelector('#gEdit [data-seg][data-kind="ex"]');
  const kAD = segAfterDrag.dataset.seg, mAD = segMidClient(w, segAfterDrag);
  const vBefore = w.eval('ED.openings[' + JSON.stringify(kAD) + ']');
  segAfterDrag.dispatchEvent(pev(w, 'pointerdown', 5, mAD.cx, mAD.cy));
  const vAfter = w.eval('ED.openings[' + JSON.stringify(kAD) + ']');
  ok(vAfter !== vBefore && !!vAfter, `拖块后点段仍生效（${vBefore} → ${vAfter}）`);
  svg.dispatchEvent(pev(w, 'pointerup', 5, mAD.cx, mAD.cy));

  /* --- 3b. 退出编辑再进入，点段 --- */
  d.querySelector('#edExit').click();
  d.querySelector('#editOpen').click();
  d.querySelector('[data-edmode="openings"]').click();
  const segRe = d.querySelector('#gEdit [data-seg][data-kind="in"]');
  const kRe = segRe.dataset.seg, mRe = segMidClient(w, segRe);
  const rBefore = w.eval('ED.openings[' + JSON.stringify(kRe) + ']');
  segRe.dispatchEvent(pev(w, 'pointerdown', 6, mRe.cx, mRe.cy));
  const rAfter = w.eval('ED.openings[' + JSON.stringify(kRe) + ']');
  ok(rAfter !== rBefore && !!rAfter, `退出重进后点段仍生效（${rBefore} → ${rAfter}）`);
  svg.dispatchEvent(pev(w, 'pointerup', 6, mRe.cx, mRe.cy));

  /* --- 4. key 一致性：渲染侧 key 集合 vs edSegs() 计算侧 --- */
  const domKeys = [...d.querySelectorAll('#gEdit [data-seg]')].map(el => el.dataset.seg).sort();
  const calcKeys = JSON.parse(w.eval('JSON.stringify([...edSegs().shared.map(inKey), ...edSegs().ext.map(exKey)])')).sort();
  ok(JSON.stringify(domKeys) === JSON.stringify(calcKeys), `渲染/计算两侧段 key 集合一致（${domKeys.length} 段）`);

  /* --- 6. 异常 --- */
  ok(winErrors.length === 0, '全程 window error 为 0' + (winErrors.length ? '：' + winErrors.join(' | ') : ''));
  ok(vcErrors.length === 0, '全程 virtualConsole 错误为 0' + (vcErrors.length ? '：' + vcErrors.join(' | ') : ''));
  dom.window.close();
}

/* ============ 对照：点在段旁（偏离中点）会发生什么——命中带外 = 平移 ============ */
console.log('对照场景（命中带外点击）：');
{
  const {dom, w} = boot(); await tick(200);
  const d = w.document, svg = d.querySelector('#plan');
  d.querySelector('#editOpen').click();
  d.querySelector('[data-edmode="openings"]').click();
  const line = d.querySelector('#gEdit [data-seg][data-kind="ex"]');
  const key = line.dataset.seg;
  const {cx, cy} = segMidClient(w, line);
  // 派发到 svg 本体（等价于真实浏览器中点落在命中带之外、命中背景/块面）→ 应走 pan 而非 cycleSeg
  const x0Before = w.eval('view.x0');
  svg.dispatchEvent(pev(w, 'pointerdown', 1, cx, cy + 40));
  ok(w.eval('ED.openings[' + JSON.stringify(key) + ']') === undefined, '命中带外 pointerdown 不改 openings（走平移分支）');
  svg.dispatchEvent(pev(w, 'pointermove', 1, cx + 30, cy + 40));
  svg.dispatchEvent(pev(w, 'pointerup', 1, cx + 30, cy + 40));
  info('平移后 view.x0: ' + x0Before + ' → ' + w.eval('view.x0'));
  dom.window.close();
}

console.log(`\n诊断探针：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
