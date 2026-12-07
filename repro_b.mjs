/* B 项复现探针（七期，修前）：阶梯轮廓布局——最长用户门段在凹口北边上。
 * 检查三件事：① 编辑器 edEntryKey 选中的段；② blocksToPlan 实际打 entry:true 的门；
 * ③ 主界面 renderOpenings 把入户箭头画在哪一侧。三者应指向同一物理段/同一侧。 */
import {JSDOM, VirtualConsole} from 'jsdom';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const vc = new VirtualConsole(); vc.on('jsdomError', () => {}); vc.on('error', () => {});
const dom = new JSDOM(html, {url: 'https://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(window){
    window.alert = () => {};
    window.matchMedia = q => ({matches: false, media: q, addEventListener(){}, removeEventListener(){}});
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.confirm = () => true;
    window.URL.createObjectURL = () => 'blob:x'; window.URL.revokeObjectURL = () => {};
    window.HTMLCanvasElement.prototype.getContext = () => null;
    window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 0);
    window.Element.prototype.setPointerCapture = function(){};
    window.Element.prototype.releasePointerCapture = function(){};
    window.SVGSVGElement.prototype.createSVGPoint = function(){ return {x: 0, y: 0, matrixTransform: function(){ return {x: this.x, y: this.y}; }}; };
    window.SVGSVGElement.prototype.getScreenCTM = function(){ return {inverse: () => ({})}; };
  }});
const w = dom.window;
await new Promise(r => setTimeout(r, 200));

// 阶梯布局：a=客厅2 在东北（顶到 y=0、东到 x=8000）；b=主卧2 在西，北边凹口在 y=1000
const blocks = [
  {id: 'a', type: 'living', name: '客厅2', x: 4000, y: 0, w: 4000, h: 5000},
  {id: 'b', type: 'master', name: '主卧2', x: 0, y: 1000, w: 4000, h: 3000},
];
const openings = {
  'ex|b|N|0|4000': 'door',      // 主卧2 顶边（北，凹口边）设为门，段长 4000 —— 最长用户门段
  'ex|b|W|1000|4000': 'door',   // 主卧2 西边也设门，段长 3000 —— 第二个用户门段
};
const r = JSON.parse(w.eval(`JSON.stringify((() => {
  const ek = (() => { ED.blocks = ${JSON.stringify(blocks)}; ED.openings = ${JSON.stringify(openings)}; return edEntryKey(); })();
  const plan = blocksToPlan(${JSON.stringify(blocks)}, ${JSON.stringify(openings)});
  const ed = plan.doors.find(d => d.entry);
  // 把生成的 plan 挂到主界面全局量上，真实跑一遍 renderOpenings，看箭头落点
  CUSTOM_PLAN = plan; GEN_PLAN = null;
  WALLS = plan.walls; WINS = plan.wins; DOORS = plan.doors; SLIDES = plan.slides; ROOMS = plan.rooms;
  renderOpenings();
  const g = document.querySelector('#gOpen').innerHTML;
  const txt = g.match(/<text x="(-?\\d+)" y="(-?\\d+)"[^>]*>入户<\\/text>/);
  const arrow = g.match(/<path d="(M[^"]*)" fill="none" stroke="#b5653a"/);
  return {ek, entryDoor: ed ? {name: ed.name, rect: ed.rect} : null, planW: plan.W, planH: plan.H,
          arrowText: txt ? {x: +txt[1], y: +txt[2]} : null, arrowPath: arrow ? arrow[1] : null};
})())`));
console.log(JSON.stringify(r, null, 2));
console.log('---');
console.log('编辑器 ★ 段 key        :', r.ek, '（期望 ex|b|N|0|4000 = 主卧2 北边）');
console.log('生成入户门 rect        :', JSON.stringify(r.entryDoor && r.entryDoor.rect), '（北墙门应为 [1550,760,2450,1000]，即压在主卧2 北边 y=1000 线上）');
console.log('主界面入户文字落点     :', JSON.stringify(r.arrowText), '—— 若 x≈9240 则箭头被画到了全图最东侧（误判东墙）');
