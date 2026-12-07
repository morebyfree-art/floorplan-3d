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

## 自定义户型编辑器（v2 / 二期）

一期生成器是固定模板（外形永远矩形、房间排法固定），Lin 实测后要求完全自定义。二期做成「搭积木」式编辑器：顶栏「✎ 自定义户型」进入编辑模式，在 2D 画布上拼矩形房间块，点「✓ 生成户型」后换算成与 planGen 同构的几何数据，走与一期完全相同的挂载路径（几何全局量替换 + BOUNDS 重算 + LINTELS 清空），2D/3D/拆墙/撤销/导出/造价/漫游全部原有功能直接在自定义户型上工作。

### 编辑器交互

- 底部浮动面板 `#editPanel`（模式切换「房间块 / 门窗」、类型调色板、选中块属性行）。编辑器图层是 SVG 的 `<g id="gEdit">`（在 `#gSel` 之后）；进入编辑时若在 3D 先切回 2D。
- 房间块模式：点类型按钮（客厅/主卧/次卧/厨房/卫生间/餐厅/阳台/书房/过道/储物间）添加默认尺寸块（自动找空位、同类型重名自动编号）；拖动移动、拖 8 个边角手柄改尺寸，实时显示尺寸（m）；移动/拉伸吸附 100mm 网格 + 与相邻块边对齐吸附（130mm 内）；块间不允许重叠——重叠的位置不生效（块停在上一个合法位置并红框提示，松手弹 toast）。选中块可改类型/改名、复制、删除（Delete 键亦可）。空白处拖动 = 平移画布，滚轮缩放照常。画布网格为 SVG pattern `#edgrid`（500mm 大格 + 100mm 小格，运行时注入 `#defs`）。
- 门窗模式：画布上每段墙以彩线显示（蓝=窗、橙=门、青=推拉门、灰虚线=无），点段循环切换：外墙段 窗→门→无；内墙（共享边）段 门→推拉门→无。当前入户段有 ★ 标记。
- 默认开洞规则：每段共享边默认一扇门（宽 800mm 居中；涉阳台的共享边段长 ≥1400 默认推拉门）；每段外墙默认一扇窗（宽 min(段长,1500mm) 居中）；入户门默认放在最长的南/西外墙段；用户把某段外墙设为「门」后，最长的门段即入户门（其余门段为普通外门）；某间房若没有任何门（共享边全设「无」等），其最长外墙段自动改作普通门兜底，保证每间房至少一个开口。
- 进入编辑时的数据来源（优先级）：当前生效的自定义户型的积木 → 当前生效的生成户型经「转成积木」导入 → 起始示例 5 块（主卧+卫生间+厨房+客厅+阳台）。生成户型房间导入走 `planRoomsToBlocks()`：矩形房间直接成块，非矩形（如带主卫的主卧 L 形）取最大内接矩形（略有损，导入后可再拼补）。

### 数据格式与存储

- 新键 `huxing-custom-v1`：`blocksToPlan()` 的完整输出——与 planGen 同构的 `{W,H,rooms,walls,wins,doors,slides,furniture,dims}`，另带 `blocks`（原始积木数组 `[{id,type,name,x,y,w,h}]`，编辑器坐标）与 `openings`（门窗覆盖设置）回显，供再次进入编辑器时恢复布局；`custom:true`、`layoutName:'自定义户型'`。
- 指针键 `huxing-active`（`'gen'` | `'custom'`）：一期生成、二期生成各自应用时写入；启动时指针为 `custom` 则自定义优先，无指针时保持一期行为（生成优先），无生成户型时有自定义就载入自定义。「恢复样板」（生成面板与编辑器内各一份）清掉 `huxing-genplan-v1`、`huxing-custom-v1`、`huxing-active`、`huxing-design-v1` 四键后重载。
- 门窗覆盖的键：共享段 `in|<idA>|<idB>|<axis>|<fixed>`、外墙段 `ex|<blockId>|<side>|<a0>|<a1>`，均基于原始块坐标，换算平移不影响；应用生成时只保留仍与当前段对得上的键（块删改后失效的自动丢弃）。

### 换算（纯函数块 `/*__CUSTOM_START__*/ … /*__CUSTOM_END__*/`）

- `sharedSegs(blocks)`：两两求贴合共享段（同线重叠区间 ≥100mm）；`exteriorSegs(blocks, shared)`：每块每边减去共享覆盖，剩余即外墙段（凹角处的边同样算外墙，L 形缺角能开窗）。
- `blocksToPlan(blocks, openings)`：整体平移到并集左上为原点；内墙按（轴,线）分组、连续段合并为 run 后按段开洞，墙体以共享线为中线 ±120（type `n`）；外墙按（轴,线,侧）分组、合并 run、按段开窗/门洞，墙带厚 240 向外，水平 run 在凸角处延长 240 补角（凸/凹由对角外侧采样点是否在并集内判定，凹角不延长、避免墙伸进邻房）；门扇方向向量按 planGen 既有约定（南/北/西/东四式）；窗按卫浴→其他→阳台/客厅排序输出（对齐 3D 窗台高度启发式：卫浴高窗、阳台/客厅低窗）；`dims` 由全部块坐标的唯一 x/y 断点差分生成，top/left 链求和恒等于 W/H。
- 家具：`furnishCustomRoom()` 按块类型在矩形内摆放（逻辑仿 planGen：床靠北墙、卫浴淋浴/浴室柜/马桶、厨房西墙台面+南墙水槽、客厅按长宽自动选横/竖布局等），每件都做放得下判定，放不下跳过。

### 编辑器挂载点（index.html 内的改动）

- 顶栏新增 `#editOpen` 按钮；SVG 新增 `<g id="gEdit">`；`#genMask` 样式块后新增 `#editPanel` HTML + 样式。
- 启动覆盖块：一期生成户型覆盖块之后新增自定义覆盖块（读 `huxing-custom-v1` + `huxing-active`，命中则整套替换几何、`GEN_PLAN=null`、`CUSTOM_PLAN=c`、`PLAN_DIMS=c.dims`、重算 BOUNDS）；`defaultState()` 的家具来源改为 `(GEN_PLAN || CUSTOM_PLAN)`。
- `updateHeader()` 副标题三分支（自定义 → 「自定义户型 W × H mm」）；品牌行新增 CUSTOM_PLAN 分支（「自定义户型 · 装修设计」）；`renderOpenings()` 入户箭头改为按入户门矩形位置判向（西墙沿用一期画法，另加南/北/东三向）。
- 编辑模式隔离：主画布的 pointerdown/pointermove/pointerup/dblclick 与文档 keydown 在 `ED.on` 时直接返回（编辑器有自己的 svg 指针处理与 Esc/Delete 处理）；家具库拖放的落点判定把 `#editPanel` 视为不可落区；切换语言时若在编辑中会刷新编辑器面板。
- 一期侧联动：`genGo` 应用时写 `huxing-active='gen'`；生成面板的「恢复样板」在自定义户型生效时也显示。

### 测试（均已真实运行）

- `node test_custom.mjs`：抽出 `__CUSTOM__` 纯函数块，5 组布局（L 形三块、两块相邻、孤立单块、客厅+阳台、坐标带偏移）+ 覆盖设置（共享段设「无」触发外墙兜底门、外墙段设「门」改放入户门）+ 生成户型导入，共 60 余项断言全过：房间面积和 = 并集面积（坐标压缩精确计算）、墙体不越界、非入户门只在共享边（或兜底外墙）、窗只在外墙段墙带内、每间房最大无墙连续段 ≥600、入户门位置正确、阳台推拉门骑在共享线上、尺寸链求和 = W/H、家具中心都在房间内、导入块两两不重叠且面积 ≥ 原房间总面积 85%。
- `node boot_custom.mjs`（jsdom，需 `npm i jsdom`）：6 个场景全过——仅自定义户型启动（房间/墙/家具数与数据一致、顶栏与副标题为自定义户型、南墙入户箭头、MIT 署名在）、指针 custom/gen 双向优先、无指针保持一期行为、编辑器进入/模式切换/退出零异常且能恢复已存积木、样板下进入编辑器得到 5 块起始布局。
- 回归：一期 `node test_gen.mjs`（14 组）与 `node boot_test.mjs` 全过；两个内联脚本 `node --check` 通过；页面零外链资源（importmap 仍为 `./vendor/three/` 本地路径，未动）。

### 已知局限（二期）

- 房间只能是矩形块：拼不出斜墙、弧形墙、圆角；非矩形房间（如 L 形卧室）要用两块拼；两块之间的共享边只有「门（800 洞）/推拉门（段长 70%、上限 2400 的洞）/实墙」三档，做不出整段无墙的完全开放口。
- 外墙段的窗/门位置固定居中、宽度固定规则（窗 min(段长,1500)、门 min(段长,900)、内门 800），不能逐段拖动改位置/宽度。
- 块的边必须严丝合缝贴合才算共享边（差 100mm 网格一格就会变成两堵外墙夹一条缝）；从生成户型导入的块坐标是 10mm 网格，拖动时靠 130mm 对齐吸附能吸回贴合，但大幅移动后要留意是否贴齐（贴齐时两块边重合、无缝隙线）。
- 3D 窗台高度仍走原版按窗序号的启发式：已按卫浴窗在前、阳台/客厅窗在后排序输出，中间房间的窗台高度（0.9m）为近似。
- 入户门只有一个：多个外墙段设为「门」时，最长的当入户门、其余为普通外门（无入户箭头标记）。
- index.html 体积：209,655 → 255,520 字节（+46KB，主要是 `__CUSTOM__` 换算块与编辑器 UI）。

### 已知局限

- 格局模板只有一种分区逻辑（北卧室带 + 过道 + 南餐厨客厅），不支持 L 形/错层等异形外框；长宽比极端（如很窄长）时房间会跟着变窄。
- 极端组合（如 60㎡ 四室两厅两卫）几何合法但房间很小，默认家具会从简（放不下的自动跳过）；主卧 <2900 宽时主卫是独立列、门开向过道，不是真套卫。
- 客厅与过道之间、厨房与餐厅之间是无门扇的开放洞口，3D 全高墙模式下洞口通到顶（没有过梁），2D 显示正常。
- 导出/导入方案 JSON 仍只含 state（家具/材料/拆墙），不含几何：导入的方案必须与当前户型（样板或同一套生成户型）配套，跨户型导入会错位——与原版「只有一个户型」的前提一致。
- 生成户型与方案 state 分别存 `huxing-genplan-v1` / `huxing-design-v1` 两个键；清浏览器数据会回到样板户型。
- index.html 体积：185,528 → 209,655 字节（+24KB，主要是 planGen 与面板代码）。

## Phase 3：编辑器可用性修复（2026-12-07）

Lin 实测二期后反馈两个问题，本轮修复：

### 问题 1：找不到"房子整体外围"怎么定义
- 原因：编辑器只逐块画方块，没有任何东西把"所有方块拼起来的外边 = 房子轮廓"这件事画出来，用户无从下手。
- 改法（`renderEdit()`）：两个模式下都复用 `edSegs()` 的外墙段（ext），拼成一条 `<path data-outline="1">`——深色（#2b2824）粗线（stroke-width 130、linejoin/linecap round、fill none），画在编辑网格之上、方块与墙段线之下；拖动/缩放方块时随 renderEdit 实时重画。轮廓上方另画整体尺寸文字 `<text data-outline-dims>`（并集包围盒 宽×进深，米，1 位小数）。0 个方块时不画轮廓。
- 配套说明：blocks 模式面板说明补一句"所有方块的外边连起来就是房子的外围轮廓，拖动方块轮廓会跟着变"；面板新增小结行 `#edSummary`（`data-ed-summary`）：整体宽 × 进深 + 占地面积（各块面积直接求和，块间不许重叠故即并集面积），随 `renderEdPanel()` 更新，门窗模式/无方块时隐藏。

### 问题 2：拖走方块后，底部还留着不能动的旧格局
- 原因：`enterEdit()` 从不隐藏底层户型图层，旧户型的墙/家具/标注完整垫在方块下面，看起来像"还有一层删不掉的格局"。
- 改法：CSS 新增 `#plan.editing #gRooms,#gFurn,#gWalls,#gOpen,#gLabels,#gDims,#gMeasure,#gSel{display:none}`；`enterEdit()` 给 `#plan`（svg）加 `editing` 类，`exitEdit()` 去掉。已核查所有结束编辑的路径：只有 `exitEdit()`（含 Esc）是原地退出；「生成户型」与「恢复样板」都走整页重载，类名随页面丢弃、无绕过路径。退出后旧图恢复显示。

### 从零开始
- 编辑面板头部新增「清空重来」按钮（`#edClear`，danger 样式，位置在「恢复样板」之前）：走 `armConfirm` 两步确认，清空 `ED.blocks/ED.openings/ED.sel`；画布已空时点它只 toast 提示。
- 0 个方块时 `renderEdit()` 在画布中央画两行提示文字（`data-empty-hint`）："画布是空的 / 点下方房间类型加上第一间房 · 方块拼出的外边就是房子轮廓"。

### 未动的部分
- 生成流程、门窗模式逻辑、恢复样板、生成户型转积木、localStorage 键（huxing-custom-v1 / huxing-genplan-v1 / huxing-active / huxing-design-v1）全部不变；无原生 confirm 新增（清空走 armConfirm）。

### 测试
- `boot_custom.mjs` 新增「场景七」10 条断言：enterEdit 后 #plan 带 editing 类、exitEdit 后去掉；有方块时含 data-outline / data-outline-dims / data-ed-summary；清空两步点击（第一下待确认方块还在、第二下方块为 0）后出现 data-empty-hint 且无 data-outline。
- 原有四套测试全过：test_custom.mjs、boot_custom.mjs、test_gen.mjs、boot_test.mjs；两个内联脚本过 node --check；全文无外部引用（jsdelivr/cdn 计数 0，Three.js 仍走本地 vendor）。
- index.html 体积：255,520 → 258,742 字节（+3.2KB）。

## Phase 4：审计修复（2026-12-07，仅源码，未发布）

按 AUDIT-20261207.md 的审计结论实施（任务书编号为准，审计原文小节号见 AUDIT 末尾「四期修复状态」表）。本轮只改 index.html + 新增测试 + 文档，未部署、未动 files/site、未推 GitHub。

### 数据安全（P0）
- **导入深校验** `validateDesign(s)`：`#fileIn` 导入先全量校验（家具 type 须在 LIB 中、cx/cy/w/d 有限数值且在范围、id 非空唯一；rooms 每项 name 为字符串且 mat 在 MATS 中；demolished 每项须匹配 `w<下标>` 且下标 < WALLS.length；measures 每项 a/b 坐标齐全），任一不合规整份拒绝、状态零变更、toast 带原因。通过后应用仍走 `sanitizeDesign()` 清洗（纵深防御）。
- **启动净化** `sanitizeDesign()`（并入原 fixState，设计存档逐项清洗、坏条目剔除）与 `sanitizePlan(g)`（genplan/custom 载荷：缺失的 wins/doors/slides 默认 []、doors 须 rect/h/c/o/len 齐全否则剔除、slides 须 rect 齐全、rooms/walls 剔空或非数组整份判废、blocks 逐项清洗）。判废时置 `BOOT_WARN`，初始化末尾统一 toast 回退提示，绝不死页。⚠️ sanitizePlan 在启动覆盖块里执行，只能引用当时已初始化的常量（MATS/WALLS 可以，ROOM_TYPES 在其后定义、不可用）；sanitizeFurnitureList 同理不可用后置的 norm()，角度归一化写成内联式。
- **导入指纹**：导出 JSON 增加 `_v: 2`、`_fp: planFingerprint()`（房间矩形集合 + 墙数量的 djb2 哈希，如 `fp1-xxxx-36w-10r`）。导入指纹相符直接应用；不符/缺失（旧文件）→ toast 警告 + 「导入 JSON」按钮 armConfirm 两步确认（pendingImport 暂存），超时不点即取消。指纹只比对几何（房间矩形+墙数），同户型的后续编辑不改变指纹。

### 编辑器（P1/P2，用户优先级最高）
- **草稿不丢失**：新 localStorage 键 `huxing-edit-draft` 存 {blocks, openings}。`ED.base` = 进入编辑器时的已应用方案快照；`edTouch()` 在每次变更（拖动结束/结构操作/门窗切换/撤销）后比对：与基线不同则写草稿、相同则删草稿。enterEdit 时草稿与基线不同 → 优先载入草稿 + toast「已恢复上次没拼完的草稿」。edApply 生成成功、edRestore/genRestore 恢复样板、genGo 生成新户型均 removeItem 清草稿。退出/Esc/刷新都不再丢改动。
- **编辑器撤销**：`ED.ustack`（{blocks, openings} JSON 快照，上限 50）。结构性操作改动前 `edPushUndo()`；拖动在 pointerdown 存 `ED.beforeSnap`，edEndDrag 时确有变化才入栈。Ctrl/Cmd+Z 与面板「撤销」按钮（`#edUndo`，栈空 disabled，由 renderEdPanel 同步）回退，回退后 edTouch 同步草稿。
- **触屏**：缩放手柄加透明热区 rect（半径 = 可见手柄半边 + (COARSE?24:8)/view.s），可见手柄 pointer-events:none。双指捏合：`edPts` Map 记录触点，第二指落下回退进行中的单指拖动（块恢复 orig）并转 pinch 拖动态（锚点法：指距比缩放 + 中点平移，共享 view，钳制 [.008, 1.2]）；编辑 pointermove 中捏合分支先于 toMM 处理（捏合只用客户区坐标）。单指行为不变。
- **适配扣面板**：fitEditView 用 #editPanel offsetHeight + 24 作为不可用高度，纵向按扣除后的可用高度适配。
- **块尺寸数值输入**：属性行新增 `#edW`/`#edD`（mm、step 10、与家具数值面板一致），`edSetBlockSize()` 校验 600–30000mm + edOverlap，非法 toast 并回退原值；原只读尺寸行改为面积显示。
- **门窗模式**：墙段命中线宽 `segHitW = clamp(360, (COARSE?36:24)/view.s, 1200)` 随缩放换算；面板门窗模式加常驻图例行（.ed-legend：窗 #7fb3d5 / 门 #f4a259 / 推拉 #8fbc94 / 无 #d8d3c3 色标）。

### 一致性与可见性（P1）
- **消灭原生 confirm**：clearLayout、#reset 改 armConfirm（注：armConfirm 确认窗口实际为 9 秒）。全文 `confirm(` 仅剩 `armConfirm(`。
- **保存状态**：页脚新增 `#saveState`，save() 成功显示「已保存 HH:MM」（paintSaveState，语言切换时随 applyStaticLang 刷新）；save() 失败 toast「保存失败，刷新后可能丢失修改」（10 秒节流）。
- **导出排除编辑层**：exportPNG 克隆清空 #gEdit（原只清 #gSel），并移除克隆 svg 的 editing 类（否则克隆按编辑 CSS 把底层户型隐藏、导出图缺户型）。

### 主模式历史（P2-16）
- 方向键微调合并：`nudgeHist {id, t}`，800ms 内同一家具连按只 commit 一次；commit/undo/redo 均重置 nudgeHist 断链。行为不变：单步仍可撤销，连按一组一次撤销。

### 存储键变化
- 新增 `huxing-edit-draft`（编辑器草稿）。其余键不变：huxing-design-v1 / huxing-genplan-v1 / huxing-custom-v1 / huxing-active。

### 测试
- 新增 `test_phase4.mjs`（52 条断言全过）：毒化导入 6 例被挡且状态零变更 + 合法导入；指纹不符未确认不变/超时取消不变/确认后应用；缺数组 genplan 可启动、损坏 genplan 回退 + BOOT_WARN、损坏设计存档净化；草稿存-退-进恢复、刷新恢复、生成后清除且重进为已生成方案；块数值输入合法/重叠回退/过小回退；编辑器撤销（结构入栈、拖动入栈、按钮禁用）；合成指针事件捏合（转捏合/放大/干净结束）；fitEditView 扣面板（桩高度断言）；exportPNG 序列化不含编辑层且无 editing 类；保存指示；微调合并。全程以抛错桩替换 window.confirm，原生 confirm 一旦被调用即失败。
- 原四套全过：test_custom / boot_custom / test_gen / boot_test；两个内联脚本过 node --check；外部引用（jsdelivr/cdn）计数 0。
- index.html 体积：258,862 → 279,348 字节（+20.5KB，含校验/草稿/撤销/捏合与双语文案）。

### 四期补记（2026-12-07 晚，线上实测后修复）
线上回归发现：编辑器撤销栈在退出编辑时被清空，草稿恢复后「撤销」不可用（加块明明入了栈）。已修：草稿（huxing-edit-draft）载荷增加 ustack 字段（edTouch 写入、edDraftLoad 逐条校验后恢复、enterEdit 恢复草稿时一并恢复栈；基线比较只比 blocks/openings）。test_phase4 新增 4 条跨会话撤销断言（共 56 条全过）。另：线上观察到的「整体尺寸 15.0×14.8 vs 13.0×12.8」经核对是加块前后两个状态的读数（+2.0m 为新块自动落位扩展包围盒、+9.9㎡ 为该块面积），非缺陷。

## Phase 5：第二轮审计整改（2026-12-07）

按第二轮审计（AUDIT2-20261207.md，缺陷 D1–D8）逐项修复，全部 S 级小改，未动其他逻辑：

- **pointercancel 分流（D1/D3/D4）**：三处拖动结束统一区分正常结束与系统打断——主模式 `endDrag(cancel)`：家具类 kind 在 cancel 时以 `d.before` 快照回滚 state、不 commit、不 save（拖动期间未落盘，盘上仍是拖前状态）；measure/pan 原语义不变。捏合开始处（第二指落下）对单指操作一律改传 `endDrag(true)`，与 measure/pan 原行为等价、家具不再误提交。编辑器 `edEndDrag` 读 `e.type`：pointercancel 时以 `ED.drag.orig` 恢复块矩形、不入 `ED.ustack`，恢复后 edTouch 同步草稿（move/resize 同一路径）。3D 画布 `endF` 同构处理（pointercancel 回滚、pointerup 才 commit）——WebGL 路径 jsdom 测不了，属代码级验证。
- **setView 健壮性（D2）**：`setView` 改 try/catch/finally——enter/exit 抛错时 viewMode 回滚到切换前、m3d 类按回滚后模式恢复、toast 失败提示；switching 与 body.busy 在 finally 必复位，不再永久锁死。3D `init()` 的 `inited = true` 挪到 WebGLRenderer 构造成功之后，构造失败可重试。
- **文案（D8）**：3D 失败提示改为「3D 模块加载失败，请刷新页面重试」（three.js 已本地 vendor，与联网无关），tr() 双语。
- **上下文丢失（D5）**：renderer.domElement 加 `webglcontextlost` 监听——preventDefault + toast + 在 3D 且非切换中时 `setView('2d')` 安全回退；不做 contextrestored 原地恢复。
- **灯具组泄漏（D6）**：`clearGroup(g, mats)` 增加可选材质 dispose；buildArch 中 lampG 改走 `clearGroup(lampG, true)`（灯罩几何与非缓存材质每次重建都新建，必须一并释放；其余组用缓存/共享材质，不传 mats 以免误伤）。
- **measures 上限（D7）**：validateDesign 对测量坐标补 |值| ≤ 1e8（与家具坐标同量级），超限整份拒绝；sanitizeDesign 的 measures 过滤同步加同上限，老存档恢复时超限测量被剔除而非带毒保留。

### 测试
- 新增 `test_round2.mjs`（40 条断言全过）：合成 pointercancel 复现并验证主模式回滚（坐标逐字一致 + 撤销栈不变）、pointerup 对照、捏合转场不提交；编辑器拖块与缩放手柄 cancel 回滚（块矩形恢复 + ustack 不变 + 草稿不含新位置）、pointerup 对照；以 reject 型 View3D 桩验证 setView 失败后 switching 复位、viewMode 回滚、再次切换可成功（enter/exit 双向）；新文案断言（不含「联网」）；measures ±1e308/刚超 1e8 被拒、上限内通过、sanitize 剔除超限保留合法。修复 3/6/7 在测试文件头与末尾静态检查中如实标注「代码级验证，未运行验证」。
- 原五套全过：test_gen / boot_test / test_custom / boot_custom / test_phase4（56 条）；两个内联脚本过 node --check；外部引用计数 0。
- index.html 体积：279,910 → 282,159 字节。

## Phase 6：门窗设置易用性（2026-12-07）

Lin 反馈自定义编辑器「门窗无法设置」。主会话诊断（探针 `diag_dw.mjs` 保留在仓库根）结论：核心逻辑无故障——模式切换、段渲染、mouse/touch 点段循环、渲染/计算两侧 key 一致性均实测正常；问题在命中容差、静默失败与 iOS 透明 stroke 命中嫌疑。本轮针对这三点做易用性修复，门窗循环规则（外墙 窗→门→无、共墙 门→推拉门→无、入户段行为）不变。

- **命中带放宽**：`renderEdit()` 门窗分支的命中线宽目标像素由 粗指针 36 / 普通 24 提升到 48 / 32（仍走 `(COARSE ? 48 : 32) / view.s` 换算与 360–1200mm 钳制）。
- **就近吸附**：新增 `edSegDist()`（点到段距离）与 `edNearestSeg()`。门窗模式 pointerdown 未直接命中段时，在指针约 40 屏幕 px（经 view.s 换算成 mm）半径内找最近段（外墙/共墙都算），找到按点中处理、走同一条 `cycleSeg` 路径；找不到才走原 pan 逻辑。手指点偏一点不再无声无息。
- **点空反馈**：落空的 pan 拖动态带 `tapHint` 标记；pointerup 时若 down→up 位移 < 6 屏幕 px（轻点而非拖动）且非 pointercancel，节流（5 秒）toast「点彩色的墙段来切换门窗类型」（tr() 双语）。位移大的拖动平移行为不变、不弹提示。
- **双保险命中**：可见彩线本身也挂 `data-seg`/`data-kind` + `pointer-events="stroke"`，不再只依赖 `rgba(0,0,0,0)` 透明命中线（iOS WebKit 对 alpha=0 stroke 的命中可能失效，属嫌疑项、无头环境无法实测）。双重触发核查结论：两条线同点重叠时，pointerdown 只派发给最上层的一个元素，svg 处理器经 `closest('[data-seg]')` 只调一次 `cycleSeg`，天然不会双循环——test_dw 有「连点两次 door→none、一次一格」的断言佐证。
- **可见线加粗 + 颜色统一**：可见线宽改随缩放换算（约 8 屏幕 px、粗指针 10px，钳制 12–500mm），不再写死 110mm；段颜色与面板图例统一为图例现值：窗 `#7fb3d5` / 门 `#f4a259` / 推拉 `#8fbc94` / 无 `#d8d3c3`（「无」仍为虚线、★入户标记与外轮廓不受影响）。
- **模式保持**：新增会话级 `edLastMode`（默认 `'blocks'`）。`enterEdit()` 不再无条件重置为 blocks，改为恢复上次模式（模式按钮切换时同步更新记忆、按钮高亮按当前模式渲染）；草稿恢复路径同样经 enterEdit，一并受益。首次进入仍默认 blocks。既有六套测试无一断言「进入即 blocks」，本项未改动任何既有断言。

### 测试
- 新增 `test_dw.mjs`（30 条断言全过）：命中带换算 ≈32px、可见线 ≈8px 且与图例同色、每段双线（透明命中线 + 带 data-seg 的可见线、均为 pointer-events=stroke）；正中点击循环（一次一格）、点可见线本身生效、touch 点段、入户段；吸附——偏离约 20px（外墙）与约 35px（共墙，40px 半径内）派发到 svg 本体均被吸附循环且不平移；远离所有段轻点弹提示且 openings/视图不变、拖动则正常平移不弹提示；拖块后点段；退出重进保持 openings（及切回 blocks 后保持 blocks）；全程零异常。注：jsdom 启动视图 x0/y0 为 NaN（无布局），测试中先把视图设为已知值再做坐标类断言。
- 原六套全过：test_gen / boot_test / test_custom / boot_custom / test_phase4（56 条）/ test_round2（40 条）；两个内联脚本过 node --check；外部引用计数 0。
- `diag_dw.mjs` 按要求保留未改：其 3 条断言已被六期行为取代而不再适用——命中带期望 24px（现 32px）、按位置索引取段（现每段两条线、索引位移）、DOM/计算 key 多重集精确一致（现每段双线、key 各出现两次）；等价场景已由 test_dw 以新期望复跑通过。
- index.html 体积：282,159 → 285,073 字节。

## Phase 7：复制失效修复 + 入户箭头判侧修复（2026-12-07，仅源码，未发布）

六期（v3.10）线上真实浏览器实测的后续：核心流程全过，但测出 1 个明确缺陷（复制系统性失效）、1 个疑似缺陷（入户箭头位置与编辑器 ★ 不一致）与 2 个小问题（生成后模式被重置、点空提示 toast 被底部面板遮挡）。逐项如下。

- **A 复制房间块系统性失效（明确缺陷）**：根因——`#edDup` 旧逻辑用 9 个固定偏移试落点（最大 1200mm），而普通房间块宽/深 3000mm+，每个候选位置都与原块自身重叠（`edOverlap(null, …)` 不排除原块），复制对任何大于 1200mm 的块数学上不可能成功，线上实测 4 次全弹「附近没有空位放复制块」。修法：落点搜索改为按块尺寸缩放——先试紧贴四边（右/下/左/上，间隔 100mm 与拼接网格一致）与四角对角共 8 个位置；仍无位则在「现有块包围盒外扩一块」的范围内按 100mm 网格扫描、按到原块距离由近及远取第一个不重叠位置；确实全满才弹原提示。成功后仍走原路径（edPushUndo → 入列 → selectBlock 选中新块 → edTouch → renderEdit），撤销可撤掉复制。
- **B 入户门不一致（疑似缺陷，复现后定位：选段无分歧，分歧在主界面箭头判侧）**：先写 jsdom 复现（探针 `repro_b.mjs` 保留在仓库根）：阶梯轮廓——客厅2（4000×5000）在东北顶到 y=0，主卧2（4000×3000）在西、北边凹口在 y=1000；外墙设两个用户门段：主卧2 北边 4000（最长）、主卧2 西边 3000。修前实测三点：① `edEntryKey()` = `ex|b|N|0|4000`；② `blocksToPlan` 打 `entry:true` 的门 rect = [1550,760,2450,1000]，正压在主卧2 北边 y=1000 线上——**编辑器选段与生成选段完全一致，「同口径」属实，openings 的 key 在转换中没有丢失/错位，段长口径也相同**；③ 但主界面 `renderOpenings()` 把入户箭头画到了全图最东侧（文字 x=9240、路径 `M9470 880H8470…`），即线上所见「客厅2 东墙外侧」。根因：箭头判侧按门矩形与**总包围盒**的关系（`rx0<0` 西 / `ry0>=H` 南 / `ry1<=0` 北 / 其余东），凹口北边的门 rect 的 ry1=1000>0，前三条全不中、一律落入「东」分支，且箭头横坐标取全图最东 `P.W+1470`，与门本身无关。凡入户门落在非极值边（阶梯/凹凸轮廓的常态）都会中招；西墙凹口门在 f≤240 时还会因 rx0≤0 蒙对、更隐蔽。修法：判侧改实测——门带两侧各取一点（偏 60mm），哪侧不在任何房间多边形内即室外侧（横向门带判南/北、纵向判西/东），两侧同判时回退旧规则；箭头坐标一律相对门矩形外缘（尾距 1230、尖距 230），极值边时与旧坐标逐像素一致（有回归断言钉住）。结论：与简报预设的「段切分/key 丢失」方向不同——分歧不在编辑器与生成之间，而在生成结果的主界面标注环节；旧草稿 openings 残留与本问题无关（复现用的是全新 openings）。
- **C 生成后模式被重置（小问题）**：根因——六期的 `edLastMode` 只是内存变量，而 `#edApply` 成功后走 `location.reload()` 整页重载，变量回默认 `'blocks'`；普通退出重进不重载所以不受影响。修法：模式切换时同步写 `sessionStorage['huxing-edmode']`，启动时读回（同标签页会话内跨重载有效；新开标签页仍默认 blocks，与六期「会话记忆」语义一致）。`enterEdit()` 恢复模式的原路径不变。
- **D 点空提示 toast 被底部面板遮挡（小问题，样式级）**：根因——`#toast` 为 `bottom:110px; z-index:10`，编辑器底部面板 `z-index:160` 且高度随行数变化（手机上常 >200px），toast 下半截被面板盖住。修法在 `toast()` 内：编辑器打开时（`ED.on` 或面板可见）按面板实测 `offsetHeight + 24` 抬升 toast 并提 z-index 到 170；面板尚未展开时（enterEdit 内的草稿恢复提示）给 300px 缺省抬升；主界面下清除内联样式、完全走默认 CSS，普通 toast 不受影响。

### 测试
- 新增 `test_phase7.mjs`（20 条断言全过）：A——样板密集布局复制 4000×3300 主卧成功（同尺寸同类型、不重叠、选中新块）、撤销撤掉复制、孤立块复制紧贴右侧落点 (3400,0)、3×3 密铺复制中心块走网格扫描兜底成功；B——阶梯场景三方一致（★ key、生成入户门 rect、主界面箭头回到门正上方 `M2000 -470V530…`）、极值南边入户坐标与旧版逐像素一致（`M2500 5470V4470…`）、凹口南边场景（★/入户门/箭头三方一致，旧版同样误判东墙）；C——切模式后 sessionStorage 同步、新窗口带会话记录重载后 `edLastMode` 恢复 openings 且进入编辑器直接停在门窗模式（按钮高亮同步）、无记录时默认 blocks；D——面板桩高 200 时 toast bottom=224px / zIndex=170、退出编辑器后内联样式清除。B 的修前证据由 `repro_b.mjs` 复跑留档（同一脚本修前箭头 x=9240、修后 x=2030）。
- 原有全部套件全过：test_gen / boot_test / test_custom / boot_custom / test_phase4（56 条）/ test_round2（40 条）/ test_dw（30 条）；两个内联脚本过 node --check；外部引用计数 0。
- index.html 体积：285,073 → 288,749 字节。
