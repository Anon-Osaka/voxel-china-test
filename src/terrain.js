/**
 * terrain.js — 32×32 体素地形沙盘生成器。
 *
 * 做法（联网参考标准 MC 地形管线）：
 * - 噪声高度图（确定性 value noise：双层正弦叠加 + 伪随机扰动，无外部依赖）
 * - 分层材质：水面固定高度 / 水边沙 / 地表草 / 山下泥土 / 山体石
 * - 地表装饰：树（高地稀疏）、石板小路（动线）
 * 输出：blocks = [x, y, z, type][]（type 见 PALETTE）。
 */

export const PALETTE = {
  grass: { color: '#4a7c3f', name: '草地' },
  dirt:  { color: '#6b4a2f', name: '泥土' },
  stone: { color: '#7d848c', name: '山石' },
  sand:  { color: '#d9c98a', name: '沙地' },
  water: { color: '#3f7fb5', name: '水面' },
  road:  { color: '#9a8f7a', name: '石板路' },
  trunk: { color: '#5a3d22', name: '树干' },
  leaf:  { color: '#2c5e2c', name: '树冠' },
}

export const SIZE = 32
export const WATER_Y = 2 // 水面高度（水面块占 y=2）

/** 确定性伪随机（mulberry32 种子流，保证每次生成一致） */
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 平滑噪声：双线性插值的网格伪随机（value noise），octaves 叠加 */
function makeNoise(seed, octaves = 4) {
  const rand = mulberry32(seed)
  const grid = new Map()
  const at = (gx, gy) => {
    const k = `${gx},${gy}`
    let v = grid.get(k)
    if (v === undefined) {
      v = rand()
      grid.set(k, v)
    }
    return v
  }
  return (x, y) => {
    let sum = 0
    let amp = 1
    let freq = 1
    let norm = 0
    for (let o = 0; o < octaves; o++) {
      const fx = x * freq
      const fy = y * freq
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const tx = fx - x0
      const ty = fy - y0
      const sx = tx * tx * (3 - 2 * tx)
      const sy = ty * ty * (3 - 2 * ty)
      const v00 = at(x0, y0)
      const v10 = at(x0 + 1, y0)
      const v01 = at(x0, y0 + 1)
      const v11 = at(x0 + 1, y0 + 1)
      const v = v00 * (1 - sx) + v10 * sx + (v01 * (1 - sx) + v11 * sx - (v00 * (1 - sx) + v10 * sx)) * sy
      sum += v * amp
      norm += amp
      amp *= 0.5
      freq *= 2
    }
    return sum / norm
  }
}

const blocks = []
const has = new Set()

/** force=true 时覆盖已有块（道路/水边沙覆盖地表草） */
function put(x, y, z, type, force = false) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || z < 0 || z >= SIZE) return
  const k = `${x},${y},${z}`
  if (!force && has.has(k)) return
  if (force && has.has(k)) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]
      if (b[0] === x && b[1] === y && b[2] === z) { blocks.splice(i, 1); break }
    }
  }
  has.add(k)
  blocks.push([x, y, z, type])
}

function box(x0, x1, y0, y1, z0, z1, type) {
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++) put(x, y, z, type)
}

/** 生成 32×32 地形沙盘（高度 0..9，水面 y=2，山体最高 ~9） */
export function generateTerrain(seed = 20260815) {
  blocks.length = 0
  has.clear()

  const noise = makeNoise(seed, 4)
  const valley = makeNoise(seed ^ 0x5f3759df, 3)

  // 高度图：h ∈ [0, 9]（中心高地，四角低洼成水）
  const height = []
  for (let x = 0; x < SIZE; x++) {
    height.push([])
    for (let z = 0; z < SIZE; z++) {
      const cx = SIZE / 2
      const dist = Math.hypot(x - cx, z - cx) / (SIZE / 2)      // 0(中心)..1(四角)
      const centerBoost = Math.pow(1 - dist, 2) * 7             // 中心隆起成山
      const v = valley(x / 6, z / 6) * 3.2                      // 低洼噪声
      let h = Math.round(2 + noise(x / 7, z / 7) * 3 + centerBoost - v)
      h = Math.max(0, Math.min(9, h))
      height[x][z] = h
    }
  }

  // 分层填充：草 → 下 3 层土 → 再下石；水面固定 y=2，水边沙
  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const h = height[x][z]
      if (h <= 1) {
        put(x, 1, z, 'sand')
        put(x, 2, z, 'water')
        if (h === 1) put(x, 3, z, 'sand')
      } else {
        put(x, h, z, 'grass')
        for (let y = h - 1; y >= 1; y--) {
          put(x, y, z, y >= h - 3 ? 'dirt' : 'stone')
        }
        const nearWater =
          (x > 0 && height[x - 1][z] <= 1) || (x < SIZE - 1 && height[x + 1][z] <= 1) ||
          (z > 0 && height[x][z - 1] <= 1) || (z < SIZE - 1 && height[x][z + 1] <= 1)
        if (nearWater && h <= 3) put(x, h, z, 'sand', true)
      }
    }
  }

  // 石板小路：对角线动线（覆盖地表草）
  for (let i = 2; i < SIZE - 2; i++) {
    const x = i
    const z = SIZE - 1 - i
    const h = Math.max(height[x][z], height[x][z - 1] ?? 1, 1)
    put(x, h, z, 'road', true)
  }
  // 中央横路
  for (let x = 12; x <= 20; x++) {
    const h = Math.max(height[x][16], 1)
    put(x, h, 16, 'road', true)
  }

  // 树：高地稀疏点缀（确定性随机）
  const rand = mulberry32(seed + 7)
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rand() * SIZE)
    const z = Math.floor(rand() * SIZE)
    const h = height[x][z]
    if (h >= 4 && h <= 7 && x > 1 && z > 1 && x < SIZE - 2 && z < SIZE - 2) {
      put(x, h + 1, z, 'trunk')
      put(x, h + 2, z, 'trunk')
      box(x - 1, x + 1, h + 2, h + 3, z - 1, z + 1, 'leaf')
      put(x, h + 4, z, 'leaf')
    }
  }

  return blocks
}

/** 统计（验证用） */
export function terrainStats(blocksList) {
  const byType = {}
  let minY = Infinity
  let maxY = -Infinity
  let water = 0
  for (const b of blocksList) {
    byType[b[3]] = (byType[b[3]] ?? 0) + 1
    if (b[1] < minY) minY = b[1]
    if (b[1] > maxY) maxY = b[1]
    if (b[3] === 'water') water++
  }
  return { total: blocksList.length, byType, minY, maxY, water }
}
