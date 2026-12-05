# floorplan-3d 二次开发集成说明

基于开源项目 wy51ai/floorplan-3d（MIT 协议）二次开发。原版单文件保底副本：`upstream_index.html`。

## Three.js 本地化（解决国内 jsDelivr CDN 加载慢）

原版通过 importmap 从 `https://cdn.jsdelivr.net/npm/three@0.160.0/` 加载 Three.js，
国内访客首次打开 3D 场景时经常卡在 CDN。现已把代码实际用到的文件全部下载到本地
`vendor/three/`，目录结构与 npm 包 `three@0.160.0` 保持一致，访客浏览器不再请求 jsDelivr。

### Vendor 的文件（来源均为 jsDelivr 上 three@0.160.0 的对应路径）

| 本地路径 | 大小（字节） | 被谁引用 |
|---|---|---|
| `vendor/three/build/three.module.js` | 1,272,972 | importmap 的 `three` |
| `vendor/three/examples/jsm/controls/OrbitControls.js` | 29,868 | `three/addons/controls/OrbitControls.js` |
| `vendor/three/examples/jsm/controls/PointerLockControls.js` | 3,347 | `three/addons/controls/PointerLockControls.js` |
| `vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js` | 4,625 | `three/addons/geometries/RoundedBoxGeometry.js` |
| `vendor/three/examples/jsm/environments/RoomEnvironment.js` | 3,735 | `three/addons/environments/RoomEnvironment.js` |
| `vendor/three/examples/jsm/renderers/CSS2DRenderer.js` | 4,407 | `three/addons/renderers/CSS2DRenderer.js` |

这 6 个就是全部依赖：5 个插件模块内部只 `import ... from 'three'`（裸标识符，由 importmap 解析），
没有任何其他传递依赖。`three.module.js` 头部确认 `REVISION = '160'`，与原 CDN 版本一致。

完整性校验：6 个文件均已逐个通过 `node --check`（按 .mjs 解析）语法检查，大小非零、首尾完整。

### importmap 改法（index.html 第 217–222 行）

改前：

```html
<script type="importmap">
{"imports":{
  "three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
  "three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
}}
</script>
```

改后（相对路径，部署在任意子路径下都能工作）：

```html
<script type="importmap">
{"imports":{
  "three":"vendor/three/build/three.module.js",
  "three/addons/":"vendor/three/examples/jsm/"
}}
</script>
```

改后 index.html 全文已无 `cdn` / `jsdelivr` 字样（grep 验证）。页面代码里的 5 条
`import ... from 'three/addons/...'` 一行未动，仍按原路径解析到本地文件。

### 部署注意

部署时必须把 `vendor/` 整个目录跟 index.html 一起上传，并保持相对位置
（index.html 与 vendor/ 同级）。只传 index.html 会导致 3D 场景加载失败（2D 不受影响）。

## 户型生成器（v1 核心功能）

顶栏新增「✦ 生成户型」按钮：填总面积（㎡）、选格局（六种）、可选长/宽（m），
一键生成一套完整户型（房间、墙、窗、门、推拉门 + 一套默认家具），生成后原版的
拖家具、拆改墙、量尺寸、3D 鸟瞰/漫游、面积与地面造价统计全部照常工作。
面板里另有「恢复样板户型」按钮（仅在生成户型生效时出现）。

### 原版数据格式要点（读源码确认）

- 几何是第一个经典脚本里的顶层全局量，单位 mm，原点 = 左上外墙内皮，x 右、y 下（南）：
  - `WALLS`：`[x0,y0,x1,y1,类型]` 轴对齐矩形，类型 `b` 承重 / `e` 外墙 / `n` 可拆非承重 / `low` 矮墙。门窗洞口靠把墙段切开实现，没有单独的洞口数据。
  - `WINS`：`[x0,y0,x1,y1]` 窗矩形，嵌在外墙带内。3D 窗台高按下标写死启发式：第 0 个窗 1.4m（隐私窗）、第 ≥6 个 0.45m、其余 0.9m——生成器按此安排了窗序（客卫窗排第一、阳台窗排最后）。
  - `DOORS`：`{name, rect, h:[铰点], c:[关闭方向], o:[开启方向], len, entry?}`，2D 画门扇与开启弧、3D 做可开关的门扇动画。
  - `SLIDES`：`{rect, v}` 推拉门。`ROOMS`：`{id, name, poly:[[x,y]…], mat, at:[标签位置], counted?}`。
  - 另有写死样板坐标的 3D 飘窗过梁，已抽成全局量 `LINTELS`（样板为两个飘窗矩形，生成户型置空）。
- 方案状态只存 localStorage `huxing-design-v1`：`{furniture, rooms:{id:{name,mat}}, demolished:['w'+墙下标], measures}`；家具对象 `{id,type,name,cx,cy,w,d,rot,color}`（cx,cy 为中心点）。几何不进 state——原版假设户型永不变，这正是生成器的切入点。
- 所有渲染（2D SVG、右侧面板、顶栏统计）与 3D 的 `buildArch()` 都在调用时读几何全局量；`renderAll()` 末尾会调 `window.View3D?.sync()`，3D 按 state 签名自动重建。

### 生成器挂载点（index.html 内的改动）

1. `WALLS/WINS/DOORS/SLIDES/ROOMS/BOUNDS` 由 `const` 改 `let`（值不变）。
2. BOUNDS 之后插入启动覆盖块：若 localStorage `huxing-genplan-v1` 有合法生成户型，进页面先整套替换几何、`LINTELS=[]`、按墙体范围重算 BOUNDS——发生在 `state` 加载之前，之后全走原版路径。
3. `planGen`（源码中 `/*__PLANGEN_START__*/`…`/*__PLANGEN_END__*/` 之间）：纯函数，无 DOM/localStorage 依赖。输入 `{area, beds, halls, baths, length, width, layoutIndex}`，输出与原版同构的 `{W,H,rooms,walls,wins,doors,slides,furniture,dims,layoutName,…}`。分区模板：北排 `[客卫 | (主卫列) | 次卧… | 主卧]`（主卧宽 ≥2900 时主卫挖进主卧西北角，否则主卫独立成列）、中部过道带（1150）、南排 `[厨房 | 餐厅 | 客厅+阳台]`；入户门在西墙过道带；房间多边形恰好铺满外框（内墙以分界线为中线厚 240），面积统计因此等于 W×H。默认家具按房间矩形程序化摆放（床/衣柜/书桌、卫浴三件、厨房 L 形台面、餐桌椅、电视柜+沙发+地毯茶几、阳台休闲椅等，尺寸与配色取自原版 LIB）。
4. 生成动作 = 把 planGen 结果写入 `huxing-genplan-v1`、清掉方案 state、`location.reload()`（不做运行时热替换，保证 2D/3D/面板所有初始化路径一致）。「重置为默认方案」经 `defaultState()` 的一处分支自动适配生成户型（家具换成生成户型的默认套装）。
5. 顺带适配的三处样板写死量：`renderDims()` 生成户型改用 `PLAN_DIMS`（北/南/西三边分段链 + 四边总尺寸，样板仍走原写死链）；`renderOpenings()` 的入户箭头改为按入户门 rect 计算（样板保留原坐标）；顶栏格局名与副标题在生成户型下显示格局与 W×H。
6. 标题改为「户型装修设计 · MORE9」，页脚加一行署名「基于开源项目 wy51ai/floorplan-3d（MIT 协议）二次开发」；原 LICENSE 与源码内版权声明未动。

### 测试（均已真实运行）

- `node test_gen.mjs`（仓库根目录）：从 index.html 抽出 planGen 无头运行，6 格局 × {60㎡, 120㎡} + 89㎡ 默认 + 指定长宽 11×9.1，共 14 组全过。断言：房间面积和/外框面积 ∈ 0.85–1.0（实测恒为 1.000）、100mm 网格采样无重叠且覆盖 ≥99%（实测 100%）、顶点不越界、每间房内部分界边上最大无墙连续段 ≥600mm（门洞/开放口）、入户门存在且每个门洞中心未被墙覆盖、所有窗落在外墙带内、所有家具中心落在某房间内。
- 语法检查：两个内联脚本（经典脚本、type=module 脚本）抽出后 `node --check` 均通过；importmap JSON 解析通过。
- jsdom 冒烟（`boot_test.mjs`，需另行 `npm i jsdom`）：用真实 DOM 启动经典脚本两遍——样板户型（13 个房间多边形、原尺寸链、原副标题）与生成户型（三室两厅两卫 89㎡：10 房间 / 33 墙 / 32 家具全部渲染，顶栏格局名、生成副标题、动态尺寸链、入户箭头均正确），零异常。WebGL 部分无法在无头环境验证，3D 沿用原版 `buildArch()` 读同一套几何全局量，逻辑上与样板户型同路径。

### 已知局限

- 格局模板只有一种分区逻辑（北卧室带 + 过道 + 南餐厨客厅），不支持 L 形/错层等异形外框；长宽比极端（如很窄长）时房间会跟着变窄。
- 极端组合（如 60㎡ 四室两厅两卫）几何合法但房间很小，默认家具会从简（放不下的自动跳过）；主卧 <2900 宽时主卫是独立列、门开向过道，不是真套卫。
- 客厅与过道之间、厨房与餐厅之间是无门扇的开放洞口，3D 全高墙模式下洞口通到顶（没有过梁），2D 显示正常。
- 导出/导入方案 JSON 仍只含 state（家具/材料/拆墙），不含几何：导入的方案必须与当前户型（样板或同一套生成户型）配套，跨户型导入会错位——与原版「只有一个户型」的前提一致。
- 生成户型与方案 state 分别存 `huxing-genplan-v1` / `huxing-design-v1` 两个键；清浏览器数据会回到样板户型。
- index.html 体积：185,528 → 209,655 字节（+24KB，主要是 planGen 与面板代码）。
