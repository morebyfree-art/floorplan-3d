/* jsdom 冒烟测试：真实启动 index.html 的经典脚本（含生成户型覆盖路径），只验 2D 侧 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync('/home/hatch/workspace/floorplan-3d/index.html', 'utf8');
const classic = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];
const genBlock = html.match(/\/\*__PLANGEN_START__\*\/([\s\S]*?)\/\*__PLANGEN_END__\*\//)[1];
const planGen = new Function(genBlock + '\nreturn planGen;')();

function boot(seed){
  const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true});
  const w = dom.window;
  w.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLCanvasElement.prototype.getContext = () => null;
  if (seed) w.localStorage.setItem('huxing-genplan-v1', JSON.stringify(seed));
  const errors = [];
  w.addEventListener('error', e => errors.push(String(e.message)));
  try { w.eval(classic); } catch (e) { errors.push('EVAL: ' + e.message); }
  return {w, errors};
}

let fail = 0;
const expect = (cond, msg) => { console.log((cond ? '✓ ' : '✗ ') + msg); if (!cond) fail++; };

// 场景一：原版样板户型启动
{
  const {w, errors} = boot(null);
  expect(errors.length === 0, '样板户型启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(w.document.querySelectorAll('#gRooms polygon').length === 13, `样板房间多边形 13 个（实际 ${w.document.querySelectorAll('#gRooms polygon').length}）`);
  expect(w.document.title === '户型装修设计 · MORE9', `标题 = ${w.document.title}`);
  expect(w.document.querySelector('#subtitle').textContent.includes('原图比例 1:60'), '样板副标题为原图比例');
  expect(w.document.querySelector('#gDims').innerHTML.includes('10270'), '样板尺寸链含 10270 总宽');
  expect(w.document.querySelector('#credit').textContent.includes('wy51ai/floorplan-3d'), '页脚署名存在');
}

// 场景二：生成户型（三室两厅两卫 89㎡）启动，走覆盖路径
{
  const plan = planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4});
  const {w, errors} = boot(plan);
  const d = w.document;
  expect(errors.length === 0, '生成户型启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gRooms polygon').length === plan.rooms.length, `生成房间多边形 ${plan.rooms.length} 个（实际 ${d.querySelectorAll('#gRooms polygon').length}）`);
  expect(d.querySelectorAll('#gWalls rect').length === plan.walls.length, `墙体 rect ${plan.walls.length} 个（实际 ${d.querySelectorAll('#gWalls rect').length}）`);
  expect(d.querySelectorAll('#gFurn .furn').length === plan.furniture.length, `家具 ${plan.furniture.length} 件已摆（实际 ${d.querySelectorAll('#gFurn .furn').length}）`);
  expect(d.querySelector('.brand b').textContent.includes('三室两厅两卫'), `顶栏格局名 = ${d.querySelector('.brand b').textContent}`);
  expect(d.querySelector('#subtitle').textContent.includes('生成户型 10120 × 8790'), `副标题 = ${d.querySelector('#subtitle').textContent}`);
  expect(d.querySelector('#gDims').innerHTML.includes('>10120<'), '生成尺寸链含总宽 10120');
  expect(d.querySelector('#gOpen').innerHTML.includes('入户'), '入户标识已按门位绘制');
  const saved = JSON.parse(w.localStorage.getItem('huxing-genplan-v1'));
  expect(saved && saved.W === 10120, 'genplan 仍在 localStorage');
  // 面板元素齐全
  expect(!!d.querySelector('#genOpen') && !!d.querySelector('#genGo') && !!d.querySelector('#genRestore'), '生成面板元素齐全');
}

console.log(fail ? `\n${fail} 项未通过` : '\n冒烟测试全部通过');
process.exit(fail ? 1 : 0);
