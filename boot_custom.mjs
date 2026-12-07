/* jsdom 冒烟测试（二期）：自定义户型的启动覆盖路径 + 指针优先级 + 编辑器进出 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync('/home/hatch/workspace/floorplan-3d/index.html', 'utf8');
const classic = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];
const genBlock = html.match(/\/\*__PLANGEN_START__\*\/([\s\S]*?)\/\*__PLANGEN_END__\*\//)[1];
const planGen = new Function(genBlock + '\nreturn planGen;')();
const cusBlock = html.match(/\/\*__CUSTOM_START__\*\/([\s\S]*?)\/\*__CUSTOM_END__\*\//)[1];
const blocksToPlan = new Function(cusBlock + '\nreturn blocksToPlan;')();

const L_BLOCKS = [
  {id: 'a', type: 'master', name: '主卧', x: 0, y: 0, w: 4200, h: 3200},
  {id: 'b', type: 'kitchen', name: '厨房', x: 4200, y: 0, w: 2600, h: 3200},
  {id: 'c', type: 'living', name: '客厅', x: 0, y: 3200, w: 4200, h: 2800},
];
const customPlan = blocksToPlan(L_BLOCKS, {});

function boot(seeds){
  const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true});
  const w = dom.window;
  w.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLCanvasElement.prototype.getContext = () => null;
  for (const [k, v] of Object.entries(seeds || {})) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const errors = [];
  w.addEventListener('error', e => errors.push(String(e.message)));
  try { w.eval(classic); } catch (e) { errors.push('EVAL: ' + e.message); }
  return {w, errors};
}

let fail = 0;
const expect = (cond, msg) => { console.log((cond ? '✓ ' : '✗ ') + msg); if (!cond) fail++; };

// 场景一：只有自定义户型（无指针）→ 载入自定义户型
{
  const {w, errors} = boot({'huxing-custom-v1': customPlan});
  const d = w.document;
  expect(errors.length === 0, '自定义户型启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gRooms polygon').length === customPlan.rooms.length, `房间多边形 ${customPlan.rooms.length} 个（实际 ${d.querySelectorAll('#gRooms polygon').length}）`);
  expect(d.querySelectorAll('#gWalls rect').length === customPlan.walls.length, `墙体 rect ${customPlan.walls.length} 个（实际 ${d.querySelectorAll('#gWalls rect').length}）`);
  expect(d.querySelectorAll('#gFurn .furn').length === customPlan.furniture.length, `家具 ${customPlan.furniture.length} 件已摆（实际 ${d.querySelectorAll('#gFurn .furn').length}）`);
  expect(d.querySelector('.brand b').textContent.includes('自定义户型'), `顶栏 = ${d.querySelector('.brand b').textContent}`);
  expect(d.querySelector('#subtitle').textContent.includes('自定义户型 6800 × 6000'), `副标题 = ${d.querySelector('#subtitle').textContent}`);
  expect(d.querySelector('#gOpen').innerHTML.includes('入户'), '入户标识已绘制（南墙入户）');
  expect(!!d.querySelector('#editOpen') && !!d.querySelector('#editPanel') && !!d.querySelector('#edApply'), '编辑器元素齐全');
  expect(d.querySelector('#credit').textContent.includes('wy51ai/floorplan-3d'), '页脚 MIT 署名仍在');
}

// 场景二：生成 + 自定义都在，指针 = custom → 自定义优先
{
  const gen = planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4});
  const {w, errors} = boot({'huxing-genplan-v1': gen, 'huxing-custom-v1': customPlan, 'huxing-active': 'custom'});
  const d = w.document;
  expect(errors.length === 0, '指针=custom 启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gRooms polygon').length === customPlan.rooms.length, '指针=custom 时载入自定义户型');
  expect(d.querySelector('#subtitle').textContent.includes('自定义户型'), '副标题为自定义户型');
}

// 场景三：生成 + 自定义都在，指针 = gen → 生成优先
{
  const gen = planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4});
  const {w, errors} = boot({'huxing-genplan-v1': gen, 'huxing-custom-v1': customPlan, 'huxing-active': 'gen'});
  const d = w.document;
  expect(errors.length === 0, '指针=gen 启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gRooms polygon').length === gen.rooms.length, '指针=gen 时载入生成户型');
  expect(d.querySelector('.brand b').textContent.includes('三室两厅两卫'), '顶栏为生成户型格局名');
}

// 场景四：无指针、两者都在 → 保持一期行为（生成优先）
{
  const gen = planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4});
  const {w, errors} = boot({'huxing-genplan-v1': gen, 'huxing-custom-v1': customPlan});
  const d = w.document;
  expect(errors.length === 0, '无指针启动无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gRooms polygon').length === gen.rooms.length, '无指针时生成户型优先（一期行为不变）');
}

// 场景五：进入/退出编辑器（自定义户型生效中，应恢复其积木）
{
  const {w, errors} = boot({'huxing-custom-v1': customPlan, 'huxing-active': 'custom'});
  const d = w.document;
  d.querySelector('#editOpen').click();
  expect(errors.length === 0, '进入编辑器无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelector('#editPanel').hidden === false, '编辑面板已显示');
  expect(d.querySelectorAll('#gEdit [data-block]').length === L_BLOCKS.length, `画布恢复 ${L_BLOCKS.length} 个积木（实际 ${d.querySelectorAll('#gEdit [data-block]').length}）`);
  expect(d.querySelectorAll('#edPalette [data-add]').length === 10, '类型面板 10 个按钮齐全');
  expect(d.querySelector('#edRestore').hidden === false, '编辑器内「恢复样板」可见（有生效户型）');
  // 切到门窗模式
  d.querySelector('[data-edmode="openings"]').click();
  expect(d.querySelectorAll('#gEdit [data-seg]').length > 0, '门窗模式画出了可点墙段');
  expect(d.querySelector('#gEdit').innerHTML.includes('入户'), '门窗模式标出了入户段');
  d.querySelector('[data-edmode="blocks"]').click();
  d.querySelector('#edExit').click();
  expect(d.querySelector('#editPanel').hidden === true, '退出编辑后面板隐藏');
  expect(errors.length === 0, '编辑器全程无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
}

// 场景六：样板户型下进入编辑器 → 起始积木；生成面板的恢复按钮也应可见性正确
{
  const {w, errors} = boot(null);
  const d = w.document;
  d.querySelector('#editOpen').click();
  expect(errors.length === 0, '样板下进入编辑器无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
  expect(d.querySelectorAll('#gEdit [data-block]').length === 5, `起始积木 5 块（实际 ${d.querySelectorAll('#gEdit [data-block]').length}）`);
  expect(d.querySelector('#edRestore').hidden === true, '无生效户型时「恢复样板」隐藏');
  d.querySelector('#edExit').click();
}

// 场景七：三期修复——编辑时干净画布（editing 类）、实时外轮廓、清空重来
{
  const {w, errors} = boot({'huxing-custom-v1': customPlan, 'huxing-active': 'custom'});
  const d = w.document;
  d.querySelector('#editOpen').click();
  expect(d.querySelector('#plan').classList.contains('editing'), '进入编辑后 #plan 带 editing 类（旧户型图层由 CSS 隐藏）');
  expect(!!d.querySelector('#gEdit [data-outline]'), '有方块时编辑层画出了整体外轮廓');
  expect(!!d.querySelector('#gEdit [data-outline-dims]'), '外轮廓上方有整体尺寸文字');
  expect(!!d.querySelector('[data-ed-summary]'), '面板有整体小结（宽×进深 + 占地面积）');
  // 清空重来：armConfirm 两步确认
  d.querySelector('#edClear').click();
  expect(d.querySelectorAll('#gEdit [data-block]').length === L_BLOCKS.length, '清空第一下只是待确认，方块还在');
  d.querySelector('#edClear').click();
  expect(d.querySelectorAll('#gEdit [data-block]').length === 0, '清空第二下确认后方块为 0');
  expect(!!d.querySelector('#gEdit [data-empty-hint]'), '清空后画布出现空画布提示');
  expect(!d.querySelector('#gEdit [data-outline]'), '无方块时不再画外轮廓');
  d.querySelector('#edExit').click();
  expect(!d.querySelector('#plan').classList.contains('editing'), '退出编辑后 editing 类去掉（旧户型恢复显示）');
  expect(errors.length === 0, '三期修复场景全程无异常' + (errors.length ? '：' + errors.join(' | ') : ''));
}

console.log(fail ? `\n${fail} 项未通过` : '\n冒烟测试全部通过');
process.exit(fail ? 1 : 0);
