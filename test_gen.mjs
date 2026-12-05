/* planGen 无头测试：从 index.html 抽出生成器纯函数，逐格局 × 面积断言几何有效性 */
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const m = html.match(/\/\*__PLANGEN_START__\*\/([\s\S]*?)\/\*__PLANGEN_END__\*\//);
if (!m) { console.error('FAIL: planGen block not found in index.html'); process.exit(1); }
const planGen = new Function(m[1] + '\nreturn planGen;')();

const LAYOUTS = [
  {beds:1, halls:1, baths:1, label:'一室一厅一卫'},
  {beds:2, halls:1, baths:1, label:'两室一厅一卫'},
  {beds:2, halls:2, baths:1, label:'两室两厅一卫'},
  {beds:3, halls:2, baths:1, label:'三室两厅一卫'},
  {beds:3, halls:2, baths:2, label:'三室两厅两卫'},
  {beds:4, halls:2, baths:2, label:'四室两厅两卫'},
];

const shoelace = p => Math.abs(p.reduce((a, [x, y], i) => { const [nx, ny] = p[(i + 1) % p.length]; return a + x * ny - nx * y; }, 0)) / 2;
function inPoly([px, py], poly){
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++){
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inRect = (px, py, [x0, y0, x1, y1], pad = 0) => px >= x0 - pad && px <= x1 + pad && py >= y0 - pad && py <= y1 + pad;

/* 房间在内部分界边上的最大无墙连续段（=门洞/开放口宽度） */
function maxOpening(room, plan){
  const {poly} = room, {W, H, walls} = plan;
  let best = 0;
  for (let i = 0; i < poly.length; i++){
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const horiz = ay === by, len = Math.abs(horiz ? bx - ax : by - ay);
    if (!horiz && ay === by) continue;
    if (horiz && (ay === 0 || ay === H)) continue;          // 外边（有窗无门）不计
    if (!horiz && (ax === 0 || ax === W)) continue;
    if (len < 100) continue;
    let run = 0;
    for (let t = 25; t < len; t += 50){
      const px = horiz ? ax + Math.sign(bx - ax) * t : ax;
      const py = horiz ? ay : ay + Math.sign(by - ay) * t;
      const blocked = walls.some(w => inRect(px, py, w, 2));
      run = blocked ? 0 : run + 50;
      if (run > best) best = run;
    }
  }
  return best;
}

let failures = 0;
function check(plan, tag){
  const errs = [];
  const {W, H, rooms, walls, wins, doors, furniture} = plan;
  // 1) 面积比
  const tot = rooms.reduce((a, r) => a + shoelace(r.poly), 0);
  const ratio = tot / (W * H);
  if (!(ratio >= 0.85 && ratio <= 1.0001)) errs.push(`面积比 ${ratio.toFixed(3)} 不在 0.85–1.0`);
  // 2) 越界
  rooms.forEach(r => r.poly.forEach(([x, y]) => { if (x < 0 || x > W || y < 0 || y > H) errs.push(`${r.id} 顶点 (${x},${y}) 越界`); }));
  // 3) 重叠 + 覆盖（100mm 网格采样，偏移避开网格线）
  let overlap = 0, covered = 0, cells = 0;
  for (let gx = 37; gx < W; gx += 100) for (let gy = 53; gy < H; gy += 100){
    cells++;
    const n = rooms.filter(r => inPoly([gx, gy], r.poly)).length;
    if (n > 1) overlap++;
    if (n >= 1) covered++;
  }
  if (overlap) errs.push(`房间重叠采样点 ${overlap} 个`);
  if (covered / cells < 0.99) errs.push(`房间覆盖率 ${(covered / cells * 100).toFixed(1)}% < 99%`);
  // 4) 每间房有门洞 + 入户门存在
  if (!doors.some(d => d.entry)) errs.push('缺少入户门');
  rooms.forEach(r => { const op = maxOpening(r, plan); if (op < 600) errs.push(`${r.id}(${r.name}) 最大开口 ${op}mm < 600`); });
  // 5) 窗只在外墙带
  wins.forEach(w => {
    const ok = (w[1] >= -240 && w[3] <= 0) || (w[1] >= H && w[3] <= H + 240) || (w[0] >= -240 && w[2] <= 0) || (w[0] >= W && w[2] <= W + 240);
    if (!ok) errs.push(`窗 ${w} 不在外墙带`);
  });
  // 6) 门洞处无墙（门矩形中心未被墙覆盖）
  doors.forEach(d => {
    const cx = (d.rect[0] + d.rect[2]) / 2, cy = (d.rect[1] + d.rect[3]) / 2;
    if (walls.some(w => inRect(cx, cy, w, -2))) errs.push(`门 ${d.name} 洞口被墙覆盖`);
  });
  // 7) 家具中心落在某个房间内
  furniture.forEach(f => { if (!rooms.some(r => inPoly([f.cx, f.cy], r.poly))) errs.push(`家具 ${f.name}@(${f.cx},${f.cy}) 不在任何房间内`); });

  const areas = rooms.map(r => `${r.name} ${(shoelace(r.poly) / 1e6).toFixed(1)}`).join(' · ');
  if (errs.length){ failures++; console.log(`✗ ${tag}  ${W}×${H}  ratio=${ratio.toFixed(3)}\n    ${errs.join('\n    ')}`); }
  else console.log(`✓ ${tag}  ${W}×${H}mm  面积比=${ratio.toFixed(3)}  房间${rooms.length} 墙${walls.length} 窗${wins.length} 门${doors.length} 家具${furniture.length}\n    ${areas}`);
}

for (const area of [60, 120])
  LAYOUTS.forEach((l, i) => check(planGen({area, ...l, layoutIndex: i}), `${l.label} ${area}㎡`));
check(planGen({area: 89, beds: 3, halls: 2, baths: 2, layoutIndex: 4}), '三室两厅两卫 89㎡（默认）');
check(planGen({area: 100, beds: 3, halls: 2, baths: 2, length: 11, width: 9.1, layoutIndex: 4}), '三室两厅两卫 指定长宽 11×9.1');

console.log(failures ? `\n${failures} 组未通过` : '\n全部通过');
process.exit(failures ? 1 : 0);
