// 自定义户型（二期）几何换算单元测试：从 index.html 抽出 __CUSTOM__ 纯函数块，
// 断言面积守恒、墙体不越界、门只在共享边、窗只在外墙、每间房至少一个开口。
// 跑法：node test_custom.mjs
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const m = html.match(/\/\*__CUSTOM_START__\*\/([\s\S]*?)\/\*__CUSTOM_END__\*\//);
if (!m){ console.error('FAIL: CUSTOM block not found'); process.exit(1); }
const C = new Function(m[1] + '\nreturn {blocksToPlan, sharedSegs, exteriorSegs, planRoomsToBlocks, ROOM_TYPES, inKey, exKey};')();
const {blocksToPlan, sharedSegs, exteriorSegs, inKey, exKey} = C;

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log('  ✓', msg); else { fails++; console.log('  ✗ FAIL:', msg); } };

const shoelace = poly => { let a = 0; for (let i = 0; i < poly.length; i++){ const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; };
const inRect = (px, py, r) => px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3];
/* 并集面积：坐标压缩后逐格判定（对矩形并集精确） */
function unionArea(blocks){
  const xs = [...new Set(blocks.flatMap(b => [b.x, b.x + b.w]))].sort((a, b) => a - b);
  const ys = [...new Set(blocks.flatMap(b => [b.y, b.y + b.h]))].sort((a, b) => a - b);
  let a = 0;
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++){
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    if (blocks.some(b => cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h)) a += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
  }
  return a;
}
/* 房间某条内边（不在并集外框上的边）被墙挡住后剩下的最大连续无墙长度——开口宽度的近似（同 test_gen 口径） */
function maxOpening(plan, room){
  const edges = [];
  const p = room.poly;
  for (let i = 0; i < p.length; i++){
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    if (ax === bx && (ax === 0 || ax === plan.W)) continue;
    if (ay === by && (ay === 0 || ay === plan.H)) continue;
    edges.push([ax, ay, bx, by]);
  }
  let best = 0;
  for (const [ax, ay, bx, by] of edges){
    const vert = ax === bx, L = vert ? Math.abs(by - ay) : Math.abs(bx - ax);
    const cuts = [[0, L]];
    let segs = cuts;
    for (const wl of plan.walls){
      const [wx0, wy0, wx1, wy1] = wl;
      let s0, s1;
      if (vert){ if (wx0 > ax || wx1 < ax) continue; s0 = Math.max(Math.min(wy0, wy1), Math.min(ay, by)); s1 = Math.min(Math.max(wy0, wy1), Math.max(ay, by)); }
      else { if (wy0 > ay || wy1 < ay) continue; s0 = Math.max(Math.min(wx0, wx1), Math.min(ax, bx)); s1 = Math.min(Math.max(wx0, wx1), Math.max(ax, bx)); }
      if (s1 <= s0) continue;
      const o0 = vert ? s0 - Math.min(ay, by) : s0 - Math.min(ax, bx), o1 = vert ? s1 - Math.min(ay, by) : s1 - Math.min(ax, bx);
      const ns = [];
      for (const [p, q] of segs){ if (o1 <= p || o0 >= q){ ns.push([p, q]); continue; } if (o0 > p) ns.push([p, o0]); if (o1 < q) ns.push([o1, q]); }
      segs = ns;
    }
    for (const [p, q] of segs) best = Math.max(best, q - p);
  }
  return best;
}

function commonChecks(label, blocks, plan){
  console.log(label);
  ok(plan !== null, 'blocksToPlan 返回了方案');
  ok(plan.rooms.length === blocks.length, `房间数 = 块数 (${plan.rooms.length}/${blocks.length})`);
  const roomArea = plan.rooms.reduce((a, r) => a + shoelace(r.poly), 0);
  const uni = unionArea(blocks);
  ok(Math.abs(roomArea - uni) < 1, `房间面积之和 = 并集面积 (${(roomArea / 1e6).toFixed(2)} m²)`);
  ok(plan.walls.every(w => w[0] >= -240 && w[1] >= -240 && w[2] <= plan.W + 240 && w[3] <= plan.H + 240), '墙体不越界（[-240, W/H+240] 内）');
  const shared = sharedSegs(blocks);   // 测试布局原点都在 (0,0)，换算平移量为 0
  const ext = exteriorSegs(blocks, shared);
  /* 门只在共享边：非入户门的矩形中心必须落在某条共享段上 */
  let doorsOk = true;
  for (const d of plan.doors){
    if (d.entry) continue;
    const cx = (d.rect[0] + d.rect[2]) / 2, cy = (d.rect[1] + d.rect[3]) / 2;
    const onShared = shared.some(s => s.axis === 'v' ? (cx === s.fixed && cy > s.a0 && cy < s.a1) : (cy === s.fixed && cx > s.a0 && cx < s.a1));
    const onOwnExterior = ext.some(s => s.axis === 'h' ? (d.rect[1] === (s.side === 'N' ? s.fixed - 240 : s.fixed)) : (d.rect[0] === (s.side === 'W' ? s.fixed - 240 : s.fixed)));
    if (!onShared && !onOwnExterior) doorsOk = false;
  }
  ok(doorsOk, '每扇非入户门都在共享边上（或无门房间的外墙兜底门）');
  /* 窗只在外墙：窗带必须与某段外墙段的带完全同线且区间被包含 */
  let winsOk = true;
  for (const wn of plan.wins){
    const horiz = (wn[3] - wn[1]) === 240;
    const match = ext.some(s => horiz
      ? (s.axis === 'h' && wn[1] === (s.side === 'N' ? s.fixed - 240 : s.fixed) && wn[0] >= s.a0 && wn[2] <= s.a1)
      : (s.axis === 'v' && wn[0] === (s.side === 'W' ? s.fixed - 240 : s.fixed) && wn[1] >= s.a0 && wn[3] <= s.a1));
    if (!match) winsOk = false;
  }
  ok(winsOk, '每扇窗都落在外墙段的墙带内');
  ok(plan.doors.some(d => d.entry), '有入户门');
  /* 家具中心点都落在某个房间内 */
  const inRoom = f => plan.rooms.some(r => { const xs = r.poly.map(p => p[0]), ys = r.poly.map(p => p[1]); return f.cx >= Math.min(...xs) && f.cx <= Math.max(...xs) && f.cy >= Math.min(...ys) && f.cy <= Math.max(...ys); });
  ok(plan.furniture.length > 0 && plan.furniture.every(inRoom), `家具 ${plan.furniture.length} 件，中心点都在房间内`);
  const dxs = plan.dims.top.reduce((a, b) => a + b, 0), dys = plan.dims.left.reduce((a, b) => a + b, 0);
  ok(dxs === plan.W && dys === plan.H, '尺寸链 top/left 分别求和 = W/H');
}

/* ---------- 布局 1：L 形（三块拼出非矩形外形，东南缺角） ---------- */
{
  const blocks = [
    {id: 'a', type: 'master', name: '主卧', x: 0, y: 0, w: 4200, h: 3200},
    {id: 'b', type: 'kitchen', name: '厨房', x: 4200, y: 0, w: 2600, h: 3200},
    {id: 'c', type: 'living', name: '客厅', x: 0, y: 3200, w: 4200, h: 2800},
  ];
  const plan = blocksToPlan(blocks, {});
  commonChecks('布局1 L 形（主卧+厨房+客厅）:', blocks, plan);
  ok(plan.W === 6800 && plan.H === 6000, `外框 ${plan.W}×${plan.H} = 6800×6000`);
  for (const r of plan.rooms) ok(maxOpening(plan, r) >= 600, `房间 ${r.name} 有 ≥600 的开口 (${Math.round(maxOpening(plan, r))})`);
  const ed = plan.doors.find(d => d.entry);
  ok(ed.rect[1] === 6000, '入户门在南墙（客厅南段最长）');
  ok(plan.wins.some(w => w[1] === 3200 && w[3] === 3440), '缺角处厨房南墙（凹角外墙）也开了窗');
}

/* ---------- 布局 2：两块相邻 ---------- */
{
  const blocks = [
    {id: 'a', type: 'master', name: '主卧', x: 0, y: 0, w: 4000, h: 3300},
    {id: 'b', type: 'living', name: '客厅', x: 4000, y: 0, w: 5000, h: 3300},
  ];
  const plan = blocksToPlan(blocks, {});
  commonChecks('布局2 两块相邻（主卧+客厅）:', blocks, plan);
  const inDoors = plan.doors.filter(d => !d.entry);
  ok(inDoors.length === 1 && inDoors[0].rect[0] === 4000 - 120, '共享边上恰好一扇内门');
  ok(plan.slides.length === 0, '无推拉门');
  for (const r of plan.rooms) ok(maxOpening(plan, r) >= 600, `房间 ${r.name} 有 ≥600 的开口`);

  /* 覆盖设置：共享段设为 none → 主卧靠外墙兜底门 */
  const sg = sharedSegs(blocks)[0];
  const plan2 = blocksToPlan(blocks, {[inKey(sg)]: 'none'});
  console.log('布局2b 共享段设为「无」:');
  ok(!plan2.doors.some(d => !d.entry && d.rect[0] === 4000 - 120 && d.rect[1] >= 0), '共享边上不再有内门');
  const fb = plan2.doors.filter(d => !d.entry);
  ok(fb.length === 1 && fb[0].rect[1] === -240, '主卧改由北外墙兜底门进出');
  /* 覆盖设置：某外墙段设为 door → 成为入户门 */
  const ext = exteriorSegs(blocks, sharedSegs(blocks));
  const northMaster = ext.find(s => s.block === 'a' && s.side === 'N');
  const plan3 = blocksToPlan(blocks, {[exKey(northMaster)]: 'door'});
  const ed3 = plan3.doors.find(d => d.entry);
  ok(ed3 && ed3.rect[1] === -240, '布局2c 外墙段设为门后，入户门改到北墙');
}

/* ---------- 布局 3：孤立单块 ---------- */
{
  const blocks = [{id: 'a', type: 'living', name: '客厅', x: 0, y: 0, w: 4500, h: 3600}];
  const plan = blocksToPlan(blocks, {});
  commonChecks('布局3 孤立单块（客厅）:', blocks, plan);
  const ed = plan.doors.find(d => d.entry);
  ok(plan.doors.length === 1 && ed.rect[1] === 3600, '只有一扇门 = 南墙入户门');
  ok(plan.wins.length === 3, `其余三面各一扇窗 (${plan.wins.length})`);
}

/* ---------- 布局 4：客厅 + 阳台（共享边默认推拉门） ---------- */
{
  const blocks = [
    {id: 'a', type: 'living', name: '客厅', x: 0, y: 1500, w: 5400, h: 3300},
    {id: 'b', type: 'balcony', name: '阳台', x: 0, y: 0, w: 5400, h: 1500},
  ];
  const plan = blocksToPlan(blocks, {});
  commonChecks('布局4 客厅+阳台:', blocks, plan);
  ok(plan.slides.length === 1, '共享边生成一扇推拉门');
  const sl = plan.slides[0];
  ok(sl.v === false && sl.rect[1] === 1500 - 120 && sl.rect[3] === 1500 + 120, '推拉门骑在共享线 y=1500 上');
  const bal = plan.rooms.find(r => r.id === 'b');
  ok(maxOpening(plan, bal) >= 600, `阳台经推拉门洞与客厅连通 (${Math.round(maxOpening(plan, bal))})`);
  const ed = plan.doors.find(d => d.entry);
  ok(ed.rect[1] === 4800, '入户门在客厅南墙');
}

/* ---------- 布局 5：平移不变性（块坐标带偏移） ---------- */
{
  const blocks = [
    {id: 'a', type: 'bedroom', name: '次卧', x: 3000, y: 2500, w: 3600, h: 3300},
    {id: 'b', type: 'bath', name: '卫生间', x: 6600, y: 2500, w: 2200, h: 1800},
  ];
  const plan = blocksToPlan(blocks, {});
  console.log('布局5 坐标带偏移:');
  ok(plan.W === 5800 && plan.H === 3300, '换算后平移到原点，W/H 只取决于块布局');
  ok(plan.rooms[0].poly[0][0] === 0 && plan.rooms[0].poly[0][1] === 0, '首间房左上角 = (0,0)');
}

/* ---------- planRoomsToBlocks：生成户型房间导入 ---------- */
{
  const pg = html.match(/\/\*__PLANGEN_START__\*\/([\s\S]*?)\/\*__PLANGEN_END__\*\//);
  const planGen = new Function(pg[1] + '\nreturn planGen;')();
  const gen = planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4});
  const blocks = C.planRoomsToBlocks(gen.rooms);
  console.log('导入生成户型:');
  ok(blocks.length >= 8, `导入得到 ${blocks.length} 块（≥8）`);
  let overlap = false;
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++){
    const A = blocks[i], B = blocks[j];
    if (A.x < B.x + B.w && A.x + A.w > B.x && A.y < B.y + B.h && A.y + A.h > B.y) overlap = true;
  }
  ok(!overlap, '导入的块两两不重叠');
  const tot = gen.rooms.filter(r => r.counted !== false).reduce((a, r) => a + shoelace(r.poly), 0);
  const got = blocks.reduce((a, b) => a + b.w * b.h, 0);
  ok(got >= tot * 0.85, `导入块面积 ${(got / 1e6).toFixed(1)} m² ≥ 房间总面积的 85%（${(tot / 1e6).toFixed(1)} m²，非矩形房间取内接矩形有损）`);
  const replan = blocksToPlan(blocks, {});
  ok(replan && replan.rooms.length === blocks.length && replan.doors.some(d => d.entry), '导入的块能再次换算成完整户型');
}

console.log(fails ? `\n${fails} 项断言失败` : '\n全部断言通过');
process.exit(fails ? 1 : 0);
