/**
 * buildings.js — 体素中国古典建筑群规格生成器（中轴对称院落）。
 *
 * 世界：16×16×16（x∈[0,15], z∈[0,15] 南为入口方向 z 大, y 向上）。
 * 布局（对称轴 x=7.5）：
 *   宝塔（中轴后部 z=0..2）→ 主殿（z=4..8, 8 宽, 歇山顶）
 *   → 配殿×2（z=7..9 两侧）→ 钟鼓楼×2（z=11..12 两侧, 攒尖顶）
 *   → 庭院 → 山门（z=13..14, 庑殿顶）→ 石狮×2 / 灯笼 / 树
 * 输出：blocks = [x, y, z, type][]（type 见 PALETTE）。
 */

export const PALETTE = {
  grass:      { color: '#3e6b35', name: '草地' },
  road:       { color: '#8a8a8a', name: '石板路' },
  base:       { color: '#b0a894', name: '台基/台阶' },
  wall:       { color: '#a0362a', name: '红墙' },
  wood:       { color: '#7a4e24', name: '木柱/斗拱' },
  door:       { color: '#6e2418', name: '大门' },
  roof_green: { color: '#2f7a4a', name: '琉璃绿瓦（主殿）' },
  roof_gray:  { color: '#5f6672', name: '青瓦（配殿/山门/塔）' },
  roof_gold:  { color: '#d4a017', name: '金顶/脊饰' },
  lamp:       { color: '#ff5544', name: '灯笼' },
  lion:       { color: '#b8b8b8', name: '石狮' },
  trunk:      { color: '#5a3d22', name: '树干' },
  leaf:       { color: '#2c5e2c', name: '树冠' },
}

/** 世界尺寸（与插件 16³ 对齐） */
export const SIZE = 16

const blocks = []
const has = new Set()

function put(x, y, z, type) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || z < 0 || z >= SIZE) return
  if (type === '') { carve(x, y, z); return }
  const k = `${x},${y},${z}`
  if (has.has(k)) return
  has.add(k)
  blocks.push([x, y, z, type])
}

/** 挖洞：移除已有块 */
function carve(x, y, z) {
  const k = `${x},${y},${z}`
  if (!has.has(k)) return
  has.delete(k)
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b[0] === x && b[1] === y && b[2] === z) { blocks.splice(i, 1); return }
  }
}

/** 实心棱柱 */
function box(x0, x1, y0, y1, z0, z1, type) {
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++) put(x, y, z, type)
}

/** 空心墙框（四壁，skip 挖门洞/窗洞） */
function hollowWalls(x0, x1, y0, y1, z0, z1, type, skip = []) {
  const s = new Set(skip)
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue
        if (s.has(`${x},${y},${z}`)) continue
        put(x, y, z, type)
      }
}

/** 柱列（建筑正面檐柱，凸出墙外可见；xs 为显式 x 坐标，保证中轴对称） */
function frontColumns(xs, zFront, y0, y1, type) {
  for (const x of xs)
    for (let y = y0; y <= y1; y++) put(x, y, zFront, type)
}

/** 中式屋顶 v2（MC 楼梯瓦手法体素化）：
 *  双层出檐（檐口挑出 exX/exZ 格）→ 檐下椽条（木色圈）→ 四角翘角曲线（3 级上扬）
 *  → 45° 瓦面逐级内收，每级外沿叠压 1 圈（鳞片感）→ 正脊 + 金顶脊饰。
 *  opts: exX/exZ 出檐格数（默认 1）；exNegX/exPosX/exNegZ/exPosZ 叠瓦圈方向开关
 *  （贴邻建筑侧关掉，避免屋顶搭接重叠）。
 */
function roof(x0, x1, z0, z1, yBase, type, opts = {}) {
  const exX = opts.exX ?? 1
  const exNegZ = opts.exNegZ ?? opts.exZ ?? 1
  const exPosZ = opts.exPosZ ?? opts.exZ ?? 1
  const keep = {
    nX: opts.exNegX !== false,
    pX: opts.exPosX !== false,
    nZ: opts.exNegZ !== false,
    pZ: opts.exPosZ !== false,
  }
  // 出檐两层（贴邻侧不出檐）
  if (keep.nX || keep.pX || keep.nZ || keep.pZ) {
    const xa = keep.nX ? x0 - exX : x0
    const xb = keep.pX ? x1 + exX : x1
    const za = keep.nZ ? z0 - exNegZ : z0
    const zb = keep.pZ ? z1 + exPosZ : z1
    box(xa, xb, yBase, yBase, za, zb, type)
    const xa2 = keep.nX ? x0 - exX + 1 : x0
    const xb2 = keep.pX ? x1 + exX - 1 : x1
    const za2 = keep.nZ ? z0 - exNegZ + 1 : z0
    const zb2 = keep.pZ ? z1 + exPosZ - 1 : z1
    box(xa2, xb2, yBase + 1, yBase + 1, za2, zb2, type)
  }
  // 椽条：檐口下缘一圈木色（贴邻侧不出）
  const rY = yBase - 1
  const rx0 = keep.nX ? x0 - exX : x0
  const rx1 = keep.pX ? x1 + exX : x1
  const rz0 = keep.nZ ? z0 - exNegZ : z0
  const rz1 = keep.pZ ? z1 + exPosZ : z1
  if (keep.nZ) for (let x = rx0; x <= rx1; x++) put(x, rY, rz0, 'wood')
  if (keep.pZ) for (let x = rx0; x <= rx1; x++) put(x, rY, rz1, 'wood')
  if (keep.nX) for (let z = rz0; z <= rz1; z++) put(rx0, rY, z, 'wood')
  if (keep.pX) for (let z = rz0; z <= rz1; z++) put(rx1, rY, z, 'wood')
  // 翘角曲线：四角 3 级阶梯上扬（只在不贴邻的角）
  const corners = []
  if (keep.nX && keep.nZ) corners.push([rx0, rz0])
  if (keep.nX && keep.pZ) corners.push([rx0, rz1])
  if (keep.pX && keep.nZ) corners.push([rx1, rz0])
  if (keep.pX && keep.pZ) corners.push([rx1, rz1])
  for (const [cx, cz] of corners) {
    put(cx, yBase + 2, cz, type)
    put(cx, yBase + 3, cz, type)
    put(cx, yBase + 4, cz, type)
  }
  // 45° 瓦面：逐级内收，每级 = 坡面整块 + 外沿叠压圈（鳞片，贴邻侧不扩）
  let wx0 = x0, wx1 = x1, wz0 = z0, wz1 = z1
  let y = yBase + 2
  while (wx1 - wx0 > 0 || wz1 - wz0 > 0) {
    box(wx0, wx1, y, y, wz0, wz1, type)                    // 坡面级
    if (wx1 - wx0 > 0 || wz1 - wz0 > 0) {
      const a = keep.nX ? wx0 - 1 : wx0
      const b = keep.pX ? wx1 + 1 : wx1
      const c = keep.nZ ? wz0 - 1 : wz0
      const d = keep.pZ ? wz1 + 1 : wz1
      box(a, b, y, y, c, d, type)                          // 叠压圈
    }
    if (wx1 - wx0 > 0) { wx0++; wx1-- }
    if (wz1 - wz0 > 0) { wz0++; wz1-- }
    y++
  }
  // 脊 + 金顶
  const midX = Math.round((x0 + x1) / 2)
  const midZ = Math.round((z0 + z1) / 2)
  put(midX, y, midZ, type)
  put(midX, y + 1, midZ, 'roof_gold')
}

/** 攒尖顶（逐层内收至 1 块 + 宝顶） */
function spireBox(x0, x1, z0, z1, yBase, type) {
  let y = yBase
  while (x1 - x0 > 0 || z1 - z0 > 0) {
    box(x0, x1, y, y, z0, z1, type)
    if (x1 - x0 > 0) { x0++; x1-- }
    if (z1 - z0 > 0) { z0++; z1-- }
    y++
  }
  put(x0, y, z0, type)
  put(x0, y + 1, z0, 'roof_gold')
}

/** 台阶（南向逐级外扩；x0..x1 显式整数范围，保证中轴对称） */
function stairs(x0, x1, zFront, y0, levels, type) {
  for (let i = 0; i < levels; i++)
    for (let x = x0; x <= x1; x++) put(x, y0 + i, zFront + i, type)
}

/** 檐下斗拱一排 */
function dougong(x0, x1, y, z, type) {
  for (let x = x0; x <= x1; x += 2) put(x, y, z, type)
}

/** 灯笼（两格：挂绳 + 灯） */
function lantern(x, y, z) {
  put(x, y - 1, z, 'lamp')
  put(x, y, z, 'lamp')
}

/** 灯柱（柱 + 灯笼，放在建筑檐下外沿，避免被屋顶吞） */
function lampPost(x, z) {
  put(x, 1, z, 'wood')
  put(x, 2, z, 'wood')
  lantern(x, 3, z)
}

/** 树 */
function tree(x, z) {
  put(x, 1, z, 'trunk')
  put(x, 2, z, 'trunk')
  box(x - 1, x + 1, 2, 3, z - 1, z + 1, 'leaf')
  put(x, 4, z, 'leaf')
}

/** 石狮（2×2×2） */
function lion(x, z) {
  box(x, x + 1, 1, 2, z, z + 1, 'lion')
  put(x, 3, z, 'lion')
  put(x + 1, 3, z, 'lion')
}

/** 生成完整建筑群（中轴对称，主轴 x=7.5） */
export function generateChinaComplex() {
  blocks.length = 0
  has.clear()

  // ── 地面：草地 + 中轴石板路 + 月台 ─────────────────────────
  box(0, SIZE - 1, 0, 0, 0, SIZE - 1, 'grass')
  box(7, 8, 0, 0, 3, 14, 'road')       // 中轴主路（宝塔→山门）
  box(4, 11, 0, 0, 13, 13, 'road')     // 山门前横路
  box(3, 12, 0, 0, 8, 8, 'road')       // 主殿前月台

  // ── 宝塔（中轴后部 z=0..2，3×3，4 层密檐 + 塔刹） ──────────
  for (let lv = 0; lv < 4; lv++) {
    const yBody = 1 + lv * 3
    const yEave = yBody + 2
    box(6, 8, yBody, yBody + 1, 0, 2, lv % 2 === 0 ? 'wall' : 'wood')  // 塔身（红/木交替）
    put(7, yBody, 2, '')                                               // 南向门洞
    box(5, 9, yEave, yEave, -1, 3, 'roof_gray')                       // 密檐（北侧贴墙，越界自动忽略）
  }
  // 塔刹：3×3 → 2×2 → 1×1 + 金顶
  box(6, 8, 13, 13, 0, 2, 'roof_gray')
  box(7, 7, 14, 14, 1, 1, 'roof_gray')
  put(7, 15, 1, 'roof_gold')

  // ── 主殿（z=4..8，x=4..11，8 宽 5 深，歇山顶） ─────────────
  box(3, 12, 0, 1, 3, 9, 'base')                    // 两层台基
  box(4, 11, 2, 4, 4, 8, 'wall')                    // 墙身
  // 门洞：正面 z=8 三间门，背面 z=4 一门
  for (const zz of [4, 8]) for (const xx of [6, 7, 8]) for (let y = 2; y <= 4; y++) carve(xx, y, zz)
  // 窗洞：两侧山墙各两窗
  for (const [wx, wz] of [[4, 5], [4, 7], [11, 5], [11, 7]]) carve(wx, 3, wz)
  // 檐柱（正面 z=9，凸出墙外可见，4 柱 5 开间）
  frontColumns([5, 6, 8, 9], 9, 2, 4, 'wood')
  // 歇山顶（琉璃绿瓦，正面深出檐 2 格，背面 1 格避宝塔，山面 1 格）
  roof(4, 11, 4, 8, 5, 'roof_green', { exNegZ: 1, exPosZ: 2 })
  // 台阶（三级，宽 8 居中于 x=4..11）
  stairs(4, 11, 9, 1, 3, 'base')
  // 灯柱（檐下两侧）
  lampPost(3, 11)
  lampPost(12, 11)

  // ── 配殿 ×2（左 x=0..2 / 右 x=13..15，中轴对称，z=7..9，单檐青瓦） ──
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 0 : 13
    const x1 = side < 0 ? 2 : 15
    const doorX = side < 0 ? x0 + 1 : x1 - 1
    box(x0, x1, 0, 0, 6, 10, 'base')                            // 台基（不扩 x，避开钟鼓楼）
    hollowWalls(x0, x1, 1, 2, 7, 9, 'wall', [`${doorX},1,9`, `${doorX},2,9`])
    frontColumns([x0, x1], 10, 1, 2, 'wood')
    // 贴主殿侧不出檐、不叠瓦（避免屋顶搭接）
    roof(x0, x1, 7, 9, 3, 'roof_gray', side < 0 ? { exPosX: false } : { exNegX: false })
    stairs(x0, x1, 10, 1, 1, 'base')
  }

  // ── 钟鼓楼 ×2（2×2，攒尖顶，z=11..12） ─────────────────────
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 1 : 13
    const doorX = side < 0 ? x0 : x0 + 1
    box(x0 - 1, x0 + 2, 0, 1, 11, 13, 'base')      // 台基（z 避开配殿台基）
    hollowWalls(x0, x0 + 1, 2, 3, 11, 12, 'wall', [`${doorX},2,12`, `${doorX},3,12`])
    spireBox(x0, x0 + 1, 11, 12, 4, 'roof_gray')
  }

  // ── 山门（z=13..14，6 宽 2 深，庑殿顶青瓦） ─────────────────
  box(5, 10, 0, 0, 12, 14, 'base')
  hollowWalls(5, 10, 1, 2, 13, 14, 'wall', ['7,1,14', '8,1,14', '7,2,14', '8,2,14'])
  frontColumns([5, 10], 15, 1, 2, 'wood')
  roof(5, 10, 13, 14, 3, 'roof_gray')
  // 门扇
  put(7, 1, 14, 'door')
  put(8, 1, 14, 'door')
  put(7, 1, 13, 'door')
  put(8, 1, 13, 'door')
  stairs(5, 10, 15, 1, 1, 'base')
  // 石狮 ×2（避开山门出檐）
  lion(2, 13)
  lion(12, 13)
  // 山门灯柱
  lampPost(3, 15)
  lampPost(12, 15)

  // ── 树（庭院两侧对称，避开建筑） ────────────────────────────
  tree(0, 4)
  tree(15, 4)

  return blocks
}

/** 按层转插件 grid（B 表示法：行从上到下 z 递减，列 x 递增） */
export function blocksToSlices(blocksList, size = SIZE) {
  const grid = new Set(blocksList.map((b) => `${b[0]},${b[1]},${b[2]}`))
  const layers = []
  for (let y = 0; y < size; y++) {
    const rows = []
    for (let ri = 0; ri < size; ri++) {
      const z = size - 1 - ri
      let row = ''
      for (let x = 0; x < size; x++) row += grid.has(`${x},${y},${z}`) ? '#' : '.'
      rows.push(row)
    }
    layers.push({ y, rows })
  }
  return layers
}
