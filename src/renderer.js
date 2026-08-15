/**
 * renderer.js — 体素 → Three.js 渲染器。
 * - 单 BufferGeometry + 顶点色（每面 4 顶点同色，按朝向烘焙明暗），一次 draw call
 * - 暴露面剔除：6 邻有块（任意类型）的面不生成
 * - 灯笼单独 MeshBasicMaterial 组（自发光感）
 * - 黄昏氛围：渐变天空 CanvasTexture + 暖色平行光阴影 + 冷色半球光
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { PALETTE } from './buildings.js'

const FACE_DIRS = [
  { n: [0, 1, 0], shade: 1.18 },   // 顶
  { n: [0, -1, 0], shade: 0.62 },  // 底
  { n: [0, 0, 1], shade: 1.0 },    // 南（z+）
  { n: [0, 0, -1], shade: 0.82 },  // 北
  { n: [1, 0, 0], shade: 0.92 },   // 东
  { n: [-1, 0, 0], shade: 0.72 },  // 西
]

// 每面 4 顶点（从面外侧看逆时针，Three.js FrontSide 正面判定），相对块原点 (0,0,0)~(1,1,1)
// ⚠️ 绕序错误 = 面被背面剔除（此前顶/北/西面全黑、转视角消失的根因）。
//    不手工推演——直接采用官方 BoxGeometry 的顶点表（绕序经引擎验证），
//    面序映射：BoxGeometry 依次为 +x,-x,+y,-y,+z,-z。
function faceVertsFromBox() {
  const pos = new THREE.BoxGeometry(1, 1, 1).attributes.position.array
  const names = ['1,0,0', '-1,0,0', '0,1,0', '0,-1,0', '0,0,1', '0,0,-1']
  const out = {}
  names.forEach((n, i) => {
    out[n] = []
    for (let k = 0; k < 4; k++) {
      const o = (i * 4 + k) * 3
      out[n].push([pos[o], pos[o + 1], pos[o + 2]])
    }
  })
  return out
}
const FACE_VERTS = faceVertsFromBox()
export { FACE_VERTS }

// 四边形 → 2 个三角形的拆分（索引模式）。
// ⚠️ 必须与官方 BoxGeometry 的 index 完全一致：官方每面 6 索引 =
//    (0,2,1) + (2,3,1)（配合官方顶点顺序才是正面绕序）。
//    任何"看起来合理"的自创拆分（如 (0,1,2)+(0,2,3) 或 (0,1,2)+(2,3,0)）
//    都会让其中一个三角形变顺时针 → 被背面剔除 → 每面只剩一半、对角线空洞。
//    由 verify-geometry.js 对比官方 index 锁定。
export const QUAD_TRIS = [[0, 2, 1], [2, 3, 1]]

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function shadeColor(hex, f) {
  const [r, g, b] = hexToRgb(hex)
  return [Math.min(255, r * f), Math.min(255, g * f), Math.min(255, b * f)]
}

/**
 * 材质噪点纹理（64×64 灰阶 ±8%）：给纯色块加"贴图颗粒感"。
 * UV 用世界坐标 → 相邻块纹理连续平铺、无缝、无跳变（MC 同材质块融合观感）。
 */
let noiseTex = null
function makeNoiseTexture() {
  if (noiseTex) return noiseTex
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(64, 64)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + Math.round((Math.random() - 0.5) * 16)
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  noiseTex = new THREE.CanvasTexture(c)
  noiseTex.wrapS = THREE.RepeatWrapping
  noiseTex.wrapT = THREE.RepeatWrapping
  noiseTex.colorSpace = THREE.SRGBColorSpace
  return noiseTex
}

/** 灰度噪点叠加（±amp，纹理颗粒感） */
function grain(ctx, amp = 12) {
  const img = ctx.getImageData(0, 0, 64, 64)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.max(0, Math.min(255, img.data[i] + Math.round((Math.random() - 0.5) * amp * 2)))
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
  }
  ctx.putImageData(img, 0, 0)
}

/**
 * 程序化材质纹理（灰度，乘顶点色）：brick 砖缝 / wood 木纹 / blood 血迹 / noise 颗粒。
 * UV 世界坐标连续 → 相邻块纹理无缝（材质精细度提升，仍无碎片）。
 */
const texCache = new Map()
function makeTexture(kind = 'noise') {
  if (texCache.has(kind)) return texCache.get(kind)
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const ctx = c.getContext('2d')
  if (kind === 'brick') {
    // 砖缝：深缝底 + 错缝砖面
    ctx.fillStyle = '#5c5c5c'
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = '#d8d8d8'
    const bw = 21
    const bh = 10
    for (let row = 0; row < 7; row++) {
      const off = (row % 2) * (bw / 2)
      for (let bx = -1; bx < 4; bx++) {
        ctx.fillRect(bx * bw + off + 1, row * bh + 1, bw - 3, bh - 3)
      }
    }
    grain(ctx, 10)
  } else if (kind === 'wood') {
    // 木板条：竖条 + 深浅交替 + 年轮噪点
    ctx.fillStyle = '#c8c8c8'
    ctx.fillRect(0, 0, 64, 64)
    for (let x = 0; x < 64; x += 8) {
      ctx.fillStyle = (x / 8) % 2 ? 'rgba(60,60,60,0.35)' : 'rgba(255,255,255,0.12)'
      ctx.fillRect(x, 0, 8, 64)
      ctx.fillStyle = 'rgba(0,0,0,0.55)'
      ctx.fillRect(x, 0, 1, 64)
    }
    for (let i = 0; i < 26; i++) { // 木纹节疤
      ctx.fillStyle = `rgba(${90 + Math.random() * 40},${70 + Math.random() * 30},${50},${0.12 + Math.random() * 0.15})`
      ctx.beginPath()
      ctx.ellipse(Math.random() * 64, Math.random() * 64, 2 + Math.random() * 5, 1 + Math.random() * 3, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    grain(ctx, 8)
  } else if (kind === 'blood') {
    // 血迹：暗底 + 深红污渍
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, 64, 64)
    for (let i = 0; i < 50; i++) {
      ctx.fillStyle = `rgba(${50 + Math.random() * 40},${5 + Math.random() * 10},${5},${0.35 + Math.random() * 0.5})`
      ctx.beginPath()
      ctx.ellipse(Math.random() * 64, Math.random() * 64, 2 + Math.random() * 9, 1 + Math.random() * 6, Math.random() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
    grain(ctx, 14)
  } else {
    const img = ctx.createImageData(64, 64)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + Math.round((Math.random() - 0.5) * 16)
      img.data[i] = v
      img.data[i + 1] = v
      img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  texCache.set(kind, tex)
  return tex
}

/** 黄昏渐变天空 */
function makeSky() {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 256
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#23324f')
  g.addColorStop(0.45, '#5a4a6e')
  g.addColorStop(0.72, '#c07a52')
  g.addColorStop(1, '#e8b87e')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 4, 256)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createScene(worldSize = 16) {
  const scene = new THREE.Scene()
  scene.background = makeSky()
  scene.fog = new THREE.Fog(0x33415e, worldSize * 3.4, worldSize * 7.5)

  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300)
  camera.position.set(worldSize * 1.05, worldSize * 1.1, worldSize * 1.05)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(innerWidth, innerHeight)
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.2
  document.body.append(renderer.domElement)

  // PBR 环境光（IBL）：RoomEnvironment 提供全局反射/漫射基础，强度调低以保留场景自设氛围
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.28

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(worldSize / 2, worldSize * 0.32, worldSize / 2)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.autoRotate = true
  controls.autoRotateSpeed = 0.8
  controls.minDistance = worldSize * 0.5
  controls.maxDistance = worldSize * 4
  controls.maxPolarAngle = Math.PI / 2.05

  // 暖色主光（傍晚）+ 阴影
  const sun = new THREE.DirectionalLight(0xffd9a0, 2.8)
  sun.position.set(worldSize * 0.9, worldSize * 1.3, worldSize * 0.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const half = worldSize * 0.7
  sun.shadow.camera.left = -half
  sun.shadow.camera.right = half
  sun.shadow.camera.top = half
  sun.shadow.camera.bottom = -half
  sun.shadow.camera.far = worldSize * 4
  sun.shadow.bias = -0.001
  scene.add(sun)

  // 天空/地面半球光 + 环境兜底光（保证背光面不黑）
  const hemi = new THREE.HemisphereLight(0x8fa3d8, 0x665544, 0.95)
  scene.add(hemi)
  const ambient = new THREE.AmbientLight(0x8899bb, 0.4)
  scene.add(ambient)

  // 微弱补光（灯笼氛围）
  const fill = new THREE.DirectionalLight(0xff8866, 0.45)
  fill.position.set(-8, 6, -6)
  scene.add(fill)

  // 灯笼暖光点光源（主殿前 + 山门前，位置按世界尺寸参数化）
  const lampGlow = new THREE.PointLight(0xff7744, 1.6, worldSize * 0.7, 2)
  lampGlow.position.set(worldSize / 2, worldSize * 0.22, worldSize * 0.7)
  scene.add(lampGlow)
  const lampGlow2 = new THREE.PointLight(0xff7744, 1.2, worldSize * 0.7, 2)
  lampGlow2.position.set(worldSize / 2, worldSize * 0.19, worldSize * 0.94)
  scene.add(lampGlow2)

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
  })

  return { scene, camera, renderer, controls }
}

/**
 * 构建体素网格。
 * @param blocks [x,y,z,type][]（type 空串自动过滤）
 * @param palette 类型色表
 */
export function buildVoxelMesh(blocks, palette = PALETTE) {
  const occ = new Set()
  const solid = []
  for (const b of blocks) {
    if (!b || b.length < 3) continue
    const [x, y, z, t] = b
    if (!t) continue
    const key = `${x},${y},${z}`
    if (occ.has(key)) continue
    occ.add(key)
    solid.push({ x, y, z, t, key })
  }
  const pos = []
  const col = []
  const uvs = []
  for (const b of solid) {
    const base = palette[b.t]?.color ?? '#999'
    for (const fd of FACE_DIRS) {
      const nk = `${b.x + fd.n[0]},${b.y + fd.n[1]},${b.z + fd.n[2]}`
      if (occ.has(nk)) continue // 暴露面剔除
      const verts = FACE_VERTS[fd.n.join(',')]
      const rgb = shadeColor(base, fd.shade)
      // 每面直接推 2 个三角形（6 顶点，无索引流式安全）；UV=世界坐标 → 纹理连续平铺
      for (const [a, bb, cc] of QUAD_TRIS) {
        for (const idx of [a, bb, cc]) {
          const [vx, vy, vz] = verts[idx]
          pos.push(b.x + vx, b.y + vy, b.z + vz)
          col.push(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255)
          uvs.push(b.x + vx, b.z + vz)
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()

  const noise = makeNoiseTexture()
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: noise })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true

  // 灯笼组（自发光，每盏一个小立方体）
  const lampGroup = new THREE.Group()
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xff6655 })
  const lampGeo = new THREE.BoxGeometry(0.72, 0.72, 0.72)
  for (const b of solid) {
    if (b.t !== 'lamp') continue
    const lm = new THREE.Mesh(lampGeo, lampMat)
    lm.position.set(b.x + 0.5, b.y + 0.5, b.z + 0.5)
    lampGroup.add(lm)
  }

  return {
    mesh,
    lampGroup,
    stats: { blocks: solid.length, faces: pos.length / 3 / 3 },
  }
}

/**
 * PBR 体素网格：按类型分组，每组一个 MeshStandardMaterial
 * （vertexColors + 世界坐标连续 UV 噪点 + metalness/roughness/emissive）。
 * @param blocks [x,y,z,type][]
 * @param typeDefs { [type]: { color, metalness?, roughness?, emissive?, emissiveIntensity?, transparent?, opacity? } }
 * @returns { meshes: THREE.Mesh[], stats }
 */
export function buildPbrMesh(blocks, typeDefs) {
  const occ = new Set()
  const groups = new Map() // type -> solid[]
  for (const b of blocks) {
    if (!b || b.length < 3) continue
    const [x, y, z, t] = b
    if (!t) continue
    const key = `${x},${y},${z}`
    if (occ.has(key)) continue
    occ.add(key)
    if (!groups.has(t)) groups.set(t, [])
    groups.get(t).push({ x, y, z, t })
  }

  const meshes = []
  let totalFaces = 0
  for (const [type, solid] of groups) {
    const def = typeDefs[type] ?? {}
    const base = def.color ?? '#999'
    const pos = []
    const col = []
    const uvs = []
    for (const b of solid) {
      for (const fd of FACE_DIRS) {
        const nk = `${b.x + fd.n[0]},${b.y + fd.n[1]},${b.z + fd.n[2]}`
        if (occ.has(nk)) continue
        const verts = FACE_VERTS[fd.n.join(',')]
        const rgb = shadeColor(base, fd.shade)
        for (const [a, bb, cc] of QUAD_TRIS) {
          for (const idx of [a, bb, cc]) {
            const [vx, vy, vz] = verts[idx]
            pos.push(b.x + vx, b.y + vy, b.z + vz)
            col.push(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255)
            uvs.push(b.x + vx, b.z + vz)
          }
        }
        totalFaces += 2
      }
    }
    if (pos.length === 0) continue
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: makeTexture(def.texture ?? 'noise'),
      metalness: def.metalness ?? 0.05,
      roughness: def.roughness ?? 0.85,
      ...(def.emissive ? { emissive: new THREE.Color(def.emissive), emissiveIntensity: def.emissiveIntensity ?? 1 } : {}),
      transparent: def.transparent ?? false,
      opacity: def.opacity ?? 1,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.castShadow = true
    mesh.receiveShadow = true
    meshes.push(mesh)
  }
  return {
    meshes,
    stats: { blocks: occ.size, faces: totalFaces },
  }
}
