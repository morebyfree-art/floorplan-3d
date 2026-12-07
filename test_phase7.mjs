/* 七期回归：复制落点 / 入户门一致性 / 模式跨重载保持 / toast 不被面板遮挡。
 * A：复制旧版 9 个固定偏移（最大 1200mm）对 3000mm+ 的块必然与原块自重叠 → 系统性失败；
 *    新版按块尺寸缩放试紧贴四边四角 + 全画布网格扫描兜底。
 * B：复现六期线上现象——阶梯轮廓、最长用户门段在凹口北边：edEntryKey 与 blocksToPlan
 *    选段一致（同口径属实），分歧在主界面 renderOpenings 的箭头判侧（按门矩形与总包围盒
 *    关系判侧，非极值边一律误判东墙）。修复后按门带两侧点入室检测判侧、箭头相对门矩形定位。
 * C：「生成户型」整页重载会丢内存里的 edLastMode → 同步存 sessionStorage 后跨重载保持。
 * D：样式级——编辑器打开时 toast() 按面板实测高度抬升并提层级（jsdom 无布局，用桩高度验证逻辑）。
 * 跑法：node test_phase7.mjs */
import {JSDOM, VirtualConsole} from 'jsdom';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond){ pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };

function boot(sessionSeed){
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
      for (const [k, v] of Object.entries(sessionSeed || {})) window.sessionStorage.setItem(k, v);
    }});
  const w = dom.window;
  const winErrors = [];
  w.addEventListener('error', e => winErrors.push(String(e.message)));
  return {dom, w, vcErrors, winErrors};
}
const J = (w, expr) => JSON.parse(w.eval(`JSON.stringify((${expr}))`));

console.log('七期回归：');
/* ================= A. 复制落点 ================= */
{
  const {dom, w, vcErrors, winErrors} = boot(); await tick(200);
  const d = w.document;
  d.querySelector('#editOpen').click();
  ok(J(w, 'ED.blocks.length') === 5, 'A0 进入编辑器载入样板 5 块');

  // A1：样板密集布局中复制主卧 s1（4000×3300，四周全被邻块包围）——旧偏移必失败的场景
  w.eval(`selectBlock('s1')`);
  d.querySelector('#edDup').click();
  const a1 = J(w, `(() => { const n = ED.blocks.find(b => b.id === ED.sel);
    return {cnt: ED.blocks.length, w: n && n.w, h: n && n.h, type: n && n.type,
            overlap: n ? edOverlap(n.id, n.x, n.y, n.w, n.h) : null}; })()`);
  ok(a1.cnt === 6 && a1.w === 4000 && a1.h === 3300 && a1.type === 'master' && a1.overlap === false,
     `A1 密集布局复制 4000×3300 主卧成功：块数 ${a1.cnt}、同尺寸同类型、不重叠`);

  // A2：撤销能撤掉复制
  w.eval('edUndo()');
  ok(J(w, 'ED.blocks.length') === 5, 'A2 撤销后块数回到 5（复制被撤掉）');

  // A3：孤立块复制——紧贴右侧落点
  w.eval(`ED.blocks = [{id: 'solo', type: 'study', name: '书房', x: 0, y: 0, w: 3300, h: 3000}];
          ED.openings = {}; selectBlock('solo'); renderEdit();`);
  d.querySelector('#edDup').click();
  const a3 = J(w, `(() => { const n = ED.blocks.find(b => b.id === ED.sel);
    return {cnt: ED.blocks.length, x: n && n.x, y: n && n.y, w: n && n.w, h: n && n.h, type: n && n.type}; })()`);
  ok(a3.cnt === 2 && a3.x === 3400 && a3.y === 0 && a3.w === 3300 && a3.h === 3000 && a3.type === 'study',
     `A3 孤立块复制成功，紧贴右侧落点 (${a3.x},${a3.y})、同尺寸同类型`);

  // A4：3×3 密铺、复制中心块——四边四角全被占，必须走全画布网格扫描兜底
  w.eval(`ED.blocks = []; ED.openings = {};
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
      ED.blocks.push({id: 'g' + r + c, type: 'bedroom', name: '卧室', x: c * 3300, y: r * 3000, w: 3300, h: 3000});
    selectBlock('g11'); renderEdit();`);
  d.querySelector('#edDup').click();
  const a4 = J(w, `(() => { const n = ED.blocks.find(b => b.id === ED.sel);
    return {cnt: ED.blocks.length, overlap: n ? edOverlap(n.id, n.x, n.y, n.w, n.h) : null,
            same: n ? (n.w === 3300 && n.h === 3000) : false}; })()`);
  ok(a4.cnt === 10 && a4.overlap === false && a4.same,
     `A4 密铺中心块复制成功（网格扫描兜底）：块数 ${a4.cnt}、不重叠、同尺寸`);
  ok(vcErrors.length === 0 && winErrors.length === 0, 'A 全程零异常' + (vcErrors.concat(winErrors).length ? '：' + vcErrors.concat(winErrors).join(' | ') : ''));
  dom.window.close();
}

/* ================= B. 入户门一致性 ================= */
{
  const {dom, w, vcErrors, winErrors} = boot(); await tick(200);
  // B1：阶梯轮廓（线上实测场景）——客厅2 在东北顶到 y=0，主卧2 北边凹口在 y=1000；
  // 两个用户门段：主卧2 北边 4000（最长）、主卧2 西边 3000
  const blocks = [
    {id: 'a', type: 'living', name: '客厅2', x: 4000, y: 0, w: 4000, h: 5000},
    {id: 'b', type: 'master', name: '主卧2', x: 0, y: 1000, w: 4000, h: 3000},
  ];
  const openings = {'ex|b|N|0|4000': 'door', 'ex|b|W|1000|4000': 'door'};
  const b1 = J(w, `(() => {
    ED.blocks = ${JSON.stringify(blocks)}; ED.openings = ${JSON.stringify(openings)};
    const ek = edEntryKey();
    const plan = blocksToPlan(ED.blocks, ED.openings);
    const ed = plan.doors.find(x => x.entry);
    CUSTOM_PLAN = plan; GEN_PLAN = null;
    WALLS = plan.walls; WINS = plan.wins; DOORS = plan.doors; SLIDES = plan.slides; ROOMS = plan.rooms;
    renderOpenings();
    const g = document.querySelector('#gOpen').innerHTML;
    const txt = g.match(/<text x="(-?\\d+)" y="(-?\\d+)"[^>]*>入户<\\/text>/);
    const arrow = g.match(/<path d="(M[^"]*)" fill="none" stroke="#b5653a"/);
    return {ek, entryRect: ed ? ed.rect : null, entryName: ed ? ed.name : null,
            txt: txt ? {x: +txt[1], y: +txt[2]} : null, arrow: arrow ? arrow[1] : null};
  })()`);
  ok(b1.ek === 'ex|b|N|0|4000', `B1 编辑器 ★ 选段 = ${b1.ek}（主卧2 北边，最长用户门段）`);
  ok(b1.entryName === '入户门' && JSON.stringify(b1.entryRect) === '[1550,760,2450,1000]',
     `B1 生成入户门与 ★ 同一物理段：rect=${JSON.stringify(b1.entryRect)}（压在主卧2 北边 y=1000 线上）`);
  ok(b1.arrow && b1.arrow.startsWith('M2000 ') && b1.txt && b1.txt.x === 2030,
     `B1 主界面箭头回到门正上方（北侧）：path=${b1.arrow}，文字 x=${b1.txt && b1.txt.x}（旧版误判东墙 x=9240）`);

  // B2：极值边回归——整矩形单块、无用户门 → 兜底取最长南段，箭头坐标与旧版完全一致
  const b2 = J(w, `(() => {
    const bl = [{id: 'r', type: 'living', name: '客厅', x: 0, y: 0, w: 5000, h: 4000}];
    const plan = blocksToPlan(bl, {});
    const ed = plan.doors.find(x => x.entry);
    CUSTOM_PLAN = plan; GEN_PLAN = null;
    WALLS = plan.walls; WINS = plan.wins; DOORS = plan.doors; SLIDES = plan.slides; ROOMS = plan.rooms;
    renderOpenings();
    const g = document.querySelector('#gOpen').innerHTML;
    const txt = g.match(/<text x="(-?\\d+)" y="(-?\\d+)"[^>]*>入户<\\/text>/);
    const arrow = g.match(/<path d="(M[^"]*)" fill="none" stroke="#b5653a"/);
    return {entryRect: ed ? ed.rect : null, txt: txt ? {x: +txt[1], y: +txt[2]} : null, arrow: arrow ? arrow[1] : null};
  })()`);
  ok(JSON.stringify(b2.entryRect) === '[2050,4000,2950,4240]' && b2.arrow && b2.arrow.startsWith('M2500 5470V4470') && b2.txt && b2.txt.y === 5530,
     `B2 极值南边入户与旧版一致：rect=${JSON.stringify(b2.entryRect)}，箭头 ${b2.arrow}`);

  // B3：凹口南边——西块更高、南边凹口在 b 的 y=3000（总高 6000）；a 西段设 none 后兜底选中 b 南段
  const b3 = J(w, `(() => {
    const bl = [
      {id: 'a', type: 'living', name: '客厅', x: 0, y: 0, w: 2000, h: 6000},
      {id: 'b', type: 'master', name: '主卧', x: 2000, y: 0, w: 5000, h: 3000},
    ];
    const ops = {'ex|a|W|0|6000': 'none'};
    ED.blocks = bl; ED.openings = ops;
    const ek = edEntryKey();
    const plan = blocksToPlan(bl, ops);
    const ed = plan.doors.find(x => x.entry);
    CUSTOM_PLAN = plan; GEN_PLAN = null;
    WALLS = plan.walls; WINS = plan.wins; DOORS = plan.doors; SLIDES = plan.slides; ROOMS = plan.rooms;
    renderOpenings();
    const g = document.querySelector('#gOpen').innerHTML;
    const arrow = g.match(/<path d="(M[^"]*)" fill="none" stroke="#b5653a"/);
    return {ek, entryRect: ed ? ed.rect : null, arrow: arrow ? arrow[1] : null};
  })()`);
  ok(b3.ek === 'ex|b|S|2000|7000' && JSON.stringify(b3.entryRect) === '[4050,3000,4950,3240]' && b3.arrow && b3.arrow.startsWith('M4500 4470V3470'),
     `B3 凹口南边：★=${b3.ek}、入户门 rect=${JSON.stringify(b3.entryRect)}、箭头 ${b3.arrow}（旧版误判东墙）`);
  ok(vcErrors.length === 0 && winErrors.length === 0, 'B 全程零异常' + (vcErrors.concat(winErrors).length ? '：' + vcErrors.concat(winErrors).join(' | ') : ''));
  dom.window.close();
}

/* ================= C. 模式跨重载保持 ================= */
{
  const s1 = boot(); await tick(200);
  const d1 = s1.w.document;
  ok(J(s1.w, 'edLastMode') === 'blocks', 'C0 无会话记录时默认 blocks');
  d1.querySelector('#editOpen').click();
  d1.querySelector('[data-edmode="openings"]').click();
  ok(J(s1.w, 'edLastMode') === 'openings' && s1.w.sessionStorage.getItem('huxing-edmode') === 'openings',
     'C1 切到门窗模式后 edLastMode 与 sessionStorage 同步为 openings');
  const seed = {'huxing-edmode': s1.w.sessionStorage.getItem('huxing-edmode')};
  s1.dom.window.close();

  // 模拟「生成户型」后的整页重载：新窗口 + 带过来的 sessionStorage
  const s2 = boot(seed); await tick(200);
  const d2 = s2.w.document;
  ok(J(s2.w, 'edLastMode') === 'openings', 'C2 重载后 edLastMode 从 sessionStorage 恢复为 openings');
  d2.querySelector('#editOpen').click();
  ok(J(s2.w, 'ED.mode') === 'openings' && d2.querySelector('[data-edmode="openings"]').classList.contains('on'),
     'C3 重载后进入编辑器直接停在门窗模式（按钮高亮同步）');
  ok(s2.vcErrors.length === 0 && s2.winErrors.length === 0, 'C 全程零异常');
  s2.dom.window.close();
}

/* ================= D. toast 不被面板遮挡（代码级） ================= */
{
  const {dom, w, vcErrors, winErrors} = boot(); await tick(200);
  const d = w.document;
  d.querySelector('#editOpen').click();
  const ep = d.querySelector('#editPanel');
  Object.defineProperty(ep, 'offsetHeight', {value: 200, configurable: true});
  w.eval(`toast('点彩色的墙段来切换门窗类型')`);
  const t = d.querySelector('#toast');
  ok(t.style.bottom === '224px' && t.style.zIndex === '170',
     `D1 编辑器打开时 toast 抬到面板上方：bottom=${t.style.bottom}（面板桩高 200 + 24）、zIndex=${t.style.zIndex}`);
  d.querySelector('#edExit').click();
  w.eval(`toast('普通提示')`);
  ok(t.style.bottom === '' && t.style.zIndex === '', 'D2 退出编辑器后 toast 恢复默认定位（主界面不受影响）');
  ok(vcErrors.length === 0 && winErrors.length === 0, 'D 全程零异常');
  dom.window.close();
}

console.log(`\n七期回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
