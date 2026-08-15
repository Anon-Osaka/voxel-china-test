/**
 * haunted.js — 伪随机恐怖房间生成器（无限变换：任意 seed → 任意房间布局）。
 *
 * 布局：外墙 + 内部分隔墙（随机迷宫化房间）+ 门洞/窗洞（铁栏/裂纹）
 * 恐怖元素：血迹（地板/墙随机）、蜡烛（发光 emissive）、蜘蛛网、暗色调
 * 输出：blocks = [x, y, z, type][]，配合 PBR 材质表渲染。
 */

export const SIZE = { w: 32, h: 12, d: 32 }

/** PBR 材质表（MeshStandardMaterial 参数：metalness/roughness/emissive + 程序化纹理） */
export const HAUNTED_MATERIALS = {
  dark_wall: { color: '#26282e', roughness: 0.92, metalness: 0.04, texture: 'brick' },
  wall:      { color: '#3a3e46', roughness: 0.95, metalness: 0.03, texture: 'brick' },
  floor:     { color: '#33281f', roughness: 0.78, metalness: 0.06, texture: 'wood' },
  ceiling:   { color: '#232329', roughness: 0.95, metalness: 0.02 },
  door:      { color: '#4c3823', roughness: 0.85, metalness: 0.05, texture: 'wood' },
  blood:     { color: '#541010', roughness: 0.55, metalness: 0.02, emissive: '#2a0000', emissiveIntensity: 0.5, texture: 'blood' },
  candle:    { color: '#e8d9b0', roughness: 0.6, metalness: 0.02, emissive: '#ff9a3c', emissiveIntensity: 2.6 },
  bars:      { color: '#3f444b', roughness: 0.32, metalness: 0.85 },
  web:       { color: '#9a9ea6', roughness: 1.0, metalness: 0.0 },
  crack:     { color: '#101216', roughness: 0.95, metalness: 0.0, texture: 'blood' },
}

/** 确定性伪随机（mulberry32） */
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

const blocks = []
const has = new Set()

function put(x, y, z, type, force = false) {
  if (x < 0 || x >= SIZE.w || y < 0 || y >= SIZE.h || z < 0 || z >= SIZE.d) return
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

/** 空心墙（skip 挖洞） */
function hollowWall(x0, x1, y0, y1, z0, z1, type, skip = []) {
  const s = new Set(skip)
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue
        if (s.has(`${x},${y},${z}`)) continue
        put(x, y, z, type)
      }
}

/**
 * 生成一个伪随机恐怖房间（无限变换：seed 任意整数 → 布局不同）。
 * 结构：外墙 2 格厚 + 内部 4~6 个房间（尺寸/门位随机）+ 走廊 + 窗洞铁栏。
 */
export function generateHauntedRoom(seed = 1) {
  blocks.length = 0
  has.clear()
  const rand = mulberry32(seed)

  const W = SIZE.w
  const H = SIZE.h
  const D = SIZE.d
  const wallH = H - 2 // 墙高（y1..wallH），天花板在 wallH+1

  // 地板 + 天花板（外墙内范围）
  box(0, W - 1, 0, 0, 0, D - 1, 'floor')
  box(0, W - 1, H - 1, H - 1, 0, D - 1, 'ceiling')

  // 外墙（2 格厚，随机开窗洞）
  const winSkips = []
  const nWin = 3 + Math.floor(rand() * 4)
  for (let i = 0; i < nWin; i++) {
    const side = Math.floor(rand() * 4)
    const pos = 2 + Math.floor(rand() * (W - 4))
    const wy = 2 + Math.floor(rand() * (wallH - 3))
    if (side === 0) winSkips.push(`${pos},${wy},0`, `${pos},${wy + 1},0`)
    if (side === 1) winSkips.push(`${pos},${wy},${D - 1}`, `${pos},${wy + 1},${D - 1}`)
    if (side === 2) winSkips.push(`0,${wy},${pos}`, `0,${wy + 1},${pos}`)
    if (side === 3) winSkips.push(`${W - 1},${wy},${pos}`, `${W - 1},${wy + 1},${pos}`)
  }
  hollowWall(0, W - 1, 1, wallH, 0, D - 1, 'dark_wall', winSkips)
  // 窗洞铁栏 + 裂纹
  for (const s of winSkips) {
    const p = s.split(',').map(Number)
    if (p[0] === 0 || p[0] === W - 1) { put(p[0], p[1], p[2], 'bars'); put(p[0], p[1] + 1, p[2], 'bars') }
    else { put(p[0], p[1], p[2], 'bars'); put(p[0], p[1] + 1, p[2], 'bars') }
  }

  // 内部隔墙：把内部 (2..W-3, 2..D-3) 随机切成 4~6 个房间
  const nRoom = 4 + Math.floor(rand() * 3)
  const rooms = []
  let prevZ = 2
  for (let r = 0; r < nRoom; r++) {
    const last = r === nRoom - 1
    const z1 = last ? D - 3 : prevZ + 3 + Math.floor(rand() * 4)
    const x1 = 2 + Math.floor(rand() * (W - 7)) // 房间深度随机
    rooms.push({ z0: prevZ, z1: Math.min(z1, D - 3), x0: 2, x1: Math.max(x1, 5) })
    prevZ = Math.min(z1, D - 3) + 1
  }
  // 隔墙：房间之间的横墙（z = 房间边界）+ 随机竖墙片段
  const wallType = () => (rand() < 0.35 ? 'wall' : 'dark_wall')
  for (const room of rooms) {
    if (room.z1 < D - 3) {
      // 门洞位置随机
      const doorX = room.x0 + 1 + Math.floor(rand() * (room.x1 - room.x0 - 2))
      const skips = []
      for (let yy = 1; yy <= wallH; yy++) skips.push(`${doorX},${yy},${room.z1}`)
      if (rand() < 0.4) skips.push(`${doorX + 1},1,${room.z1}`, `${doorX + 1},2,${room.z1}`)
      hollowWall(room.x0, room.x1, 1, wallH, room.z1, room.z1, wallType(), skips)
      // 门扇
      put(doorX, 1, room.z1, 'door')
      put(doorX, 2, room.z1, 'door')
      // 墙裂纹（假墙标记：覆盖墙块，保证多数房间有）
      if (rand() < 0.8) {
        const cx = room.x0 + Math.floor(rand() * (room.x1 - room.x0))
        put(cx, 1 + Math.floor(rand() * (wallH - 2)), room.z1, 'crack', true)
      }
    }
  }

  // 转角走廊：一条 L 形隔墙（随机位置，中段留门洞）——生化危机式转角/迷宫感
  if (rand() < 0.75) {
    const lx = 3 + Math.floor(rand() * (W - 10))
    const lz = 3 + Math.floor(rand() * (D - 10))
    const leg = 4 + Math.floor(rand() * 4)
    const gap = 1 + Math.floor(rand() * (leg - 2))
    const wt = wallType()
    for (let i = 0; i < leg; i++) {
      if (i === gap) continue
      for (let y = 1; y <= wallH; y++) {
        put(lx + i, y, lz, wt)
        put(lx + leg, y, lz + i, wt)
      }
    }
    // 死胡同：L 墙末端封闭一段（拐角后 1-2 格封死 → 假路）
    if (rand() < 0.5) {
      const deadEnd = 1 + Math.floor(rand() * 2)
      for (let i = 1; i <= deadEnd; i++)
        for (let y = 1; y <= wallH; y++) put(lx + leg - i, y, lz + leg, wt)
    }
  }

  // 恐怖元素
  const nBlood = 8 + Math.floor(rand() * 14)
  for (let i = 0; i < nBlood; i++) {
    const bx = 1 + Math.floor(rand() * (W - 2))
    const bz = 1 + Math.floor(rand() * (D - 2))
    put(bx, 1, bz, 'blood')
    if (rand() < 0.5) put(bx, 2, bz, 'blood')
  }
  const nCandle = 4 + Math.floor(rand() * 6)
  const candles = []
  for (let i = 0; i < nCandle; i++) {
    const cx = 1 + Math.floor(rand() * (W - 2))
    const cz = 1 + Math.floor(rand() * (D - 2))
    put(cx, 1, cz, 'candle')
    candles.push({ x: cx, z: cz })
  }
  const nWeb = 3 + Math.floor(rand() * 4)
  for (let i = 0; i < nWeb; i++) {
    const wx = 1 + Math.floor(rand() * (W - 2))
    const wz = 1 + Math.floor(rand() * (D - 2))
    put(wx, wallH - 1, wz, 'web')
  }

  // 出生点：第一个房间中心（必为地板，安全）
  const r0 = rooms[0]
  const spawn = { x: Math.floor((r0.x0 + r0.x1) / 2), z: Math.floor((r0.z0 + r0.z1) / 2) }

  return { blocks, meta: { seed, rooms: rooms.length, candles, windows: winSkips.length / 2, blood: nBlood, spawn } }
}

/** 房间统计数据（验证用） */
export function hauntedStats(blocksList) {
  const byType = {}
  for (const b of blocksList) byType[b[3]] = (byType[b[3]] ?? 0) + 1
  return { total: blocksList.length, byType }
}
