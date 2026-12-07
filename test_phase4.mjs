/* 四期优化回归测试（jsdom 无头）：
 *  P0-1 毒化导入 6 例被挡（整份拒绝、状态零变更） + 合法导入可应用
 *  P0-2 缺数组 genplan 可启动 / 损坏存档回退样板不死页
 *  P1-3 编辑器草稿：改一块→退出→重进还在；刷新（新窗口同存储）后还在；生成后草稿清除
 *  P1-6 指纹不符导入需两步确认，取消（超时解除）后状态不变
 *  P1-8 保存状态指示出现
 *  P2-10 块尺寸数值输入：合法应用 / 过小回退 / 重叠回退
 *  P2-12 编辑器撤销：结构操作入栈、拖动结束入栈、Ctrl+Z 等价按钮
 *  P2-16 方向键微调连按合并为一条撤销记录
 *  P2-17 exportPNG 序列化结果不含编辑层内容、且克隆不带 editing 类
 * 全程 window.confirm 被替换为抛错桩：任何原生 confirm 调用都会让对应用例失败。 */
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
      if (!window.Blob.prototype.text)
        window.Blob.prototype.text = function(){ return new Promise((res, rej) => { const r = new window.FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(this); }); };
      window.__svgSer = [];
      const xsProto = window.XMLSerializer.prototype, xsOrig = xsProto.serializeToString;
      xsProto.serializeToString = function(node){ const s = xsOrig.call(this, node); if (node && node.tagName === 'svg') window.__svgSer.push(s); return s; };
      for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
    }});
}
function dumpStorage(w){
  const out = {}, ls = w.localStorage;
  for (let i = 0; i < ls.length; i++){ const k = ls.key(i); out[k] = ls.getItem(k); }
  return out;
}
async function importJSON(w, obj){
  const input = w.document.querySelector('#fileIn');
  const file = new w.File([typeof obj === 'string' ? obj : JSON.stringify(obj)], 'plan.json', {type: 'application/json'});
  Object.defineProperty(input, 'files', {value: [file], configurable: true});
  input.dispatchEvent(new w.Event('change'));
  await tick(120);
}

/* ---------- P0-1 毒化导入 ---------- */
console.log('P0-1 导入深校验：');
{
  const dom = boot(); const w = dom.window; await tick(150);
  const base = JSON.parse(w.eval('JSON.stringify(state)'));
  const before = w.eval('JSON.stringify(state)');
  const cases = {
    'demolished 越界 id': {...base, demolished: ['w99999']},
    'demolished 是字符串': {...base, demolished: 'w1'},
    '房间材料名不存在': {...base, rooms: {...base.rooms, living: {name: '客厅', mat: 'bogus-mat'}}},
    '房间条目为 null': {...base, rooms: {...base.rooms, living: null}},
    'measures 是数字 42': {...base, measures: 42},
    'measures 含 null 元素': {...base, measures: [null]},
  };
  for (const [name, obj] of Object.entries(cases)){
    await importJSON(w, obj);
    ok(w.eval('JSON.stringify(state)') === before, `毒化导入被挡且状态零变更：${name}`);
    ok(w.document.querySelector('#toast').textContent.includes('不正确'), `  └ toast 说明原因：${name}`);
  }
  // 合法导入（带正确指纹）应直接应用
  const extra = JSON.parse(before);
  extra.furniture = [...extra.furniture, {id: 'fx-p4', type: 'sofa', name: '沙发', cx: 1000, cy: 1000, w: 2000, d: 900, rot: 0, color: '#a89a83'}];
  extra._v = 2; extra._fp = w.eval('planFingerprint()');
  await importJSON(w, extra);
  ok(w.eval('state.furniture.some(f => f.id === "fx-p4")'), '合法且指纹相符的导入直接应用');
  dom.window.close();
}

/* ---------- P1-6 指纹不符：需确认、可取消 ---------- */
console.log('P1-6 导入指纹：');
{
  const dom = boot(); const w = dom.window; await tick(150);
  const before = w.eval('JSON.stringify(state)');
  const other = JSON.parse(before);
  other.furniture = [...other.furniture, {id: 'fx-other', type: 'sofa', name: '沙发', cx: 1000, cy: 1000, w: 2000, d: 900, rot: 0, color: '#a89a83'}];
  other._v = 2; other._fp = 'fp1-zzzz-0w-0r';
  await importJSON(w, other);
  ok(w.eval('JSON.stringify(state)') === before, '指纹不符：未确认前状态不变');
  ok(w.document.querySelector('#toast').textContent.includes('别的户型'), '指纹不符：toast 警告来自别的户型');
  // 取消路径：armConfirm 的确认窗口为 9 秒，超时自动解除 = 取消；之后再点只重新置位确认，仍不应用
  await tick(9300);
  w.document.querySelector('#importJson').click(); await tick(60);
  ok(w.eval('JSON.stringify(state)') === before, '指纹不符：超时取消后点击不导入');
  // 确认路径：在确认窗口内再点一次 → 应用
  w.document.querySelector('#importJson').click(); await tick(60);
  ok(w.eval('state.furniture.some(f => f.id === "fx-other")'), '指纹不符：两步确认后导入应用');
  dom.window.close();
}

/* ---------- P0-2 启动净化 ---------- */
console.log('P0-2 启动净化：');
{
  // 取一份真实生成户型，删掉 wins/doors/slides（老版本/损坏存档形态）
  const d0 = boot(); const w0 = d0.window; await tick(150);
  const gen = JSON.parse(w0.eval("JSON.stringify(planGen({area: 100, ...GEN_LAYOUTS[0], layoutIndex: 0, length: null, width: null}))"));
  d0.window.close();
  delete gen.wins; delete gen.doors; delete gen.slides;
  const dom = boot({'huxing-genplan-v1': JSON.stringify(gen), 'huxing-active': 'gen'});
  const w = dom.window; await tick(200);
  ok(!!w.eval('GEN_PLAN'), '缺 wins/doors/slides 的 genplan 仍被载入');
  ok(w.eval('Array.isArray(WINS) && Array.isArray(DOORS) && Array.isArray(SLIDES)'), '缺失的开洞数组启动时默认空数组');
  ok(w.eval('Array.isArray(state.furniture)'), '缺数组 genplan 启动后页面可用');
  dom.window.close();
}
{
  const dom = boot({'huxing-genplan-v1': '{"rooms":42,"walls":"x"}'});
  const w = dom.window; await tick(200);
  ok(w.eval('GEN_PLAN') === null, '结构损坏的 genplan 被判废');
  ok(!!w.eval('BOOT_WARN'), '损坏存档回退时记录了提示（BOOT_WARN）');
  ok(w.eval('Array.isArray(state.furniture) && ROOMS.length > 0'), '回退样板户型，页面不死');
  dom.window.close();
}
{
  const dom = boot({'huxing-design-v1': '{"furniture":[{"type":"sofa","cx":"x","cy":0,"w":100,"d":100}],"rooms":null,"demolished":"w1","measures":42}'});
  const w = dom.window; await tick(200);
  ok(w.eval('state.furniture.length') === 0, '损坏的设计存档：坏家具被剔除、页面可用');
  ok(w.eval('Array.isArray(state.measures) && Array.isArray(state.demolished)'), '损坏的设计存档：measures/demolished 回退空数组');
  dom.window.close();
}

/* ---------- P1-3 草稿 + P2-10 数值输入 + P2-12 撤销 + P2-17 导出 ---------- */
console.log('P1-3/P2-10/P2-12/P2-17 编辑器：');
let savedStorage = null;
{
  const dom = boot(); const w = dom.window; await tick(200);
  w.eval('enterEdit()');
  const n0 = w.eval('ED.blocks.length');
  w.eval("addBlock('bedroom')");
  ok(w.eval('ED.blocks.length') === n0 + 1, '加块成功');
  // P2-12：结构操作入栈 + 撤销
  ok(w.eval('ED.ustack.length') === 1, '加块入撤销栈');
  w.eval('edUndo()');
  ok(w.eval('ED.blocks.length') === n0, '撤销后块数恢复');
  ok(w.document.querySelector('#edUndo').disabled === true, '栈空时撤销按钮禁用');
  w.eval("addBlock('bedroom')");
  // P1-3：退出后草稿存在；重进恢复
  w.eval('exitEdit()');
  const draftRaw = w.localStorage.getItem('huxing-edit-draft');
  ok(!!draftRaw && JSON.parse(draftRaw).blocks.length === n0 + 1, '退出编辑后草稿已存（含新加的块）');
  w.eval('enterEdit()');
  ok(w.eval('ED.blocks.length') === n0 + 1, '重进编辑器恢复草稿');
  ok(w.document.querySelector('#toast').textContent.includes('草稿'), '恢复草稿有 toast 提示');
  // P2-12 补（线上实测发现）：撤销栈随草稿一起恢复，重进后仍可撤销上次会话的加块
  ok(w.eval('ED.ustack.length') >= 1, '重进后撤销栈随草稿恢复');
  ok(w.document.querySelector('#edUndo').disabled === false, '重进后撤销按钮可用');
  w.eval('edUndo()');
  ok(w.eval('ED.blocks.length') === n0, '重进后撤销：上次会话新加的块被撤掉');
  w.eval("addBlock('bedroom')");
  ok(w.eval('ED.blocks.length') === n0 + 1, '撤销验证后重新加块，继续后续场景');
  // P2-10：数值输入（s1 主卧 4000×3300；右侧 s2 在 x=4000）
  w.eval("selectBlock('s1')");
  const edW = w.document.querySelector('#edW'), edD = w.document.querySelector('#edD');
  edW.value = '3500'; edW.dispatchEvent(new w.Event('change')); await tick(30);
  ok(w.eval("edBlock('s1').w") === 3500, '数值输入合法值应用（宽 4000→3500）');
  edW.value = '4500'; edW.dispatchEvent(new w.Event('change')); await tick(30);
  ok(w.eval("edBlock('s1').w") === 3500, '数值输入重叠值被拒并回退（4500 会压到邻块）');
  edD.value = '100'; edD.dispatchEvent(new w.Event('change')); await tick(30);
  ok(w.eval("edBlock('s1').h") === 3300, '数值输入过小值被拒并回退（最小 600mm）');
  // P2-12：拖动结束入栈（直接驱动 edEndDrag 的既定路径）
  w.eval(`ED.beforeSnap = JSON.stringify({blocks: ED.blocks, openings: ED.openings});
          ED.drag = {kind: 'move', id: 's1'}; ED.blocks.find(b => b.id === 's1').x += 500; edEndDrag({pointerId: 7});`);
  const ux = w.eval('ED.ustack.length');
  w.eval('edUndo()');
  ok(w.eval("edBlock('s1').x") === 0 && w.eval('ED.ustack.length') === ux - 1, '拖动结束入栈，撤销恢复拖前位置');
  // P2-17：编辑模式下导出 PNG，序列化 SVG 不含编辑层
  w.eval('exportPNG()'); await tick(30);
  const svgBlob = w.__svgSer[w.__svgSer.length - 1];
  ok(!!svgBlob, 'exportPNG 产生了 SVG 序列化');
  ok(svgBlob && !svgBlob.includes('data-block=') && !svgBlob.includes('data-outline'), '导出图不含编辑层方块/轮廓');
  ok(svgBlob && !/class="[^"]*editing/.test(svgBlob), '导出克隆不带 editing 类（底层户型不会被隐藏）');
  savedStorage = dumpStorage(w);
  dom.window.close();
}
{
  // 刷新场景：新窗口 + 同一份 localStorage → 草稿仍在
  const dom = boot(savedStorage); const w = dom.window; await tick(200);
  w.eval('enterEdit()');
  ok(w.eval('ED.blocks.length') === 6, '刷新后重进编辑器，草稿仍恢复（6 块）');
  // 生成成功 → 草稿清除
  w.document.querySelector('#edApply').click(); await tick(60);
  w.document.querySelector('#edApply').click(); await tick(120);
  ok(w.localStorage.getItem('huxing-edit-draft') === null, '生成成功后草稿清除');
  ok(!!w.localStorage.getItem('huxing-custom-v1'), '生成成功写入自定义户型');
  savedStorage = dumpStorage(w);
  dom.window.close();
}
{
  // 生成后重进：载入的是已生成方案的块，且无草稿恢复提示
  const dom = boot(savedStorage); const w = dom.window; await tick(200);
  w.eval('enterEdit()');
  ok(w.eval('ED.blocks.length') === 6, '生成后重进：是已生成方案的块');
  ok(!w.document.querySelector('#toast').textContent.includes('没拼完'), '生成后重进：不再提示恢复草稿');
  dom.window.close();
}

/* ---------- P1-4 编辑器双指捏合 + P1-5 适配扣面板 ---------- */
console.log('P1-4/P1-5 编辑器触屏与适配：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  const svgEl = w.document.querySelector('#plan');
  const pev = (type, id, x, y) => {
    const ev = new w.MouseEvent(type, {bubbles: true, clientX: x, clientY: y});
    Object.defineProperties(ev, {pointerId: {value: id}, pointerType: {value: 'touch'}});
    return ev;
  };
  w.eval('enterEdit()');
  w.eval('view.s = .06; view.x0 = 0; view.y0 = 0;');   // jsdom 无布局时 view.s 为 0，模拟真实浏览器的适配结果
  const s0 = w.eval('view.s');
  svgEl.dispatchEvent(pev('pointerdown', 1, 100, 100));
  svgEl.dispatchEvent(pev('pointerdown', 2, 200, 100));   // 第二指 → 转捏合
  ok(w.eval('ED.drag && ED.drag.kind') === 'pinch', '第二指落下转入捏合手势');
  svgEl.dispatchEvent(pev('pointermove', 2, 320, 100));   // 拉开指距 → 放大
  ok(w.eval('view.s') > s0, '捏合拉开指距后视图放大（共享视图变换）');
  svgEl.dispatchEvent(pev('pointerup', 2, 320, 100));
  svgEl.dispatchEvent(pev('pointerup', 1, 100, 100));
  ok(w.eval('ED.drag') === null, '双指抬起后拖动态干净结束');
  dom.window.close();
}
{
  // fitEditView 扣面板：同一批块，面板越高适配缩放越小（块不会被排到面板背后）
  const fitS = async panelH => {
    const dom = boot(); const w = dom.window; await tick(200);
    const svgEl = w.document.querySelector('#plan'), panel = w.document.querySelector('#editPanel');
    Object.defineProperty(svgEl, 'clientWidth', {value: 800, configurable: true});
    Object.defineProperty(svgEl, 'clientHeight', {value: 600, configurable: true});
    Object.defineProperty(panel, 'offsetHeight', {value: panelH, configurable: true});
    w.eval('enterEdit()');
    const s = w.eval('view.s');
    dom.window.close();
    return s;
  };
  const sNoPanel = await fitS(0), sTallPanel = await fitS(260);
  ok(sTallPanel < sNoPanel, 'fitEditView 扣除面板高度后面板越高缩放越小');
}

/* ---------- P1-8 保存指示 + P2-16 微调合并 ---------- */
console.log('P1-8/P2-16 主模式：');
{
  const dom = boot(); const w = dom.window; await tick(200);
  w.eval('mutate(() => {})');
  ok(/已保存 \d{2}:\d{2}/.test(w.document.querySelector('#saveState').textContent), '保存成功后显示「已保存 HH:MM」');
  const id = w.eval('state.furniture[0].id');
  w.eval(`select({kind: 'furn', id: '${id}'})`);
  const cx0 = w.eval('state.furniture[0].cx'), u0 = w.eval('undoStack.length');
  for (let i = 0; i < 5; i++)
    w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
  ok(w.eval('state.furniture[0].cx') === cx0 + 50, '方向键连按 5 次共移动 50mm');
  ok(w.eval('undoStack.length') === u0 + 1, '连按只入一条撤销记录（合并）');
  w.eval('undo()');
  ok(w.eval('state.furniture[0].cx') === cx0, '一次撤销回到连按前的位置');
  dom.window.close();
}

console.log(`\n四期回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
