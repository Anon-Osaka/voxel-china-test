/**
 * candle-main.js — 程序化精细 3D 蜡烛（参考：融蜡顶 + 滴蜡 + 烧焦烛芯 + 三层火焰）。
 *
 * 组成：
 * - 蜡体：柱形 + 顶面融蜡凹陷（中心下沉 + 边缘正弦起伏）+ 侧面 4 条蜡滴（串珠垂下）
 * - 蜡材质：MeshPhysicalMaterial（半透明次表面 transmission + 乳白蜡色）
 * - 烛芯：深色细柱 + 烧焦黑端
 * - 火焰三层：蓝焰根（底部小锥）/ 橙焰（主体）/ 白亮芯（核心），Additive 叠加
 * - 烛光：PointLight 橙色 flicker 脉动 + 径向渐变光晕 Sprite
 * - 底座：黄铜烛台（高金属度）+ 深木展示台
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

// ── 场景 ─────────────────────────────────────────────────────
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x0b0d14)
scene.fog = new THREE.Fog(0x0b0d14, 8, 22)

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 50)
camera.position.set(2.6, 1.7, 2.6)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setSize(innerWidth, innerHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.15
document.body.append(renderer.domElement)

const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = 0.22

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0.65, 0)
controls.enableDamping = true
controls.dampingFactor = 0.07
controls.minDistance = 0.8
controls.maxDistance = 8
controls.autoRotate = true
controls.autoRotateSpeed = 1.2

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// ── 环境光（微弱冷色，衬托烛光） ─────────────────────────────
scene.add(new THREE.HemisphereLight(0x33415e, 0x120d08, 0.35))
const rim = new THREE.DirectionalLight(0x2a3a5e, 0.5)
rim.position.set(-3, 2, -3)
scene.add(rim)

// ── 程序化贴图（蜡面凹凸纹路 / 真实纹理） ────────────────────
/** 确定性噪声 */
function hashNoise(x, y, seed = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453
  return n - Math.floor(n)
}

/** 蜡面反照率：奶白 + 纵向半透明蜡痕 + 顶部烧灼渐变 + 杂质点 */
function makeWaxAlbedo() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#f2e6c8'
  ctx.fillRect(0, 0, 256, 256)
  // 纵向蜡痕（使用痕迹）
  for (let i = 0; i < 26; i++) {
    const x = hashNoise(i, 1, 7) * 256
    const w = 1.5 + hashNoise(i, 2, 9) * 5
    const alpha = 0.06 + hashNoise(i, 3, 11) * 0.12
    ctx.fillStyle = `rgba(180,150,105,${alpha})`
    ctx.fillRect(x, 0, w, 256)
  }
  // 顶部烧灼渐变（烛芯周围焦黄）
  const burn = ctx.createLinearGradient(0, 150, 0, 60)
  burn.addColorStop(0, 'rgba(0,0,0,0)')
  burn.addColorStop(1, 'rgba(120,85,40,0.5)')
  ctx.fillStyle = burn
  ctx.fillRect(0, 0, 256, 256)
  // 杂质点
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${120 + hashNoise(i, 4, 13) * 60},${90 + hashNoise(i, 5, 17) * 40},${60},${0.05 + hashNoise(i, 6, 19) * 0.1})`
    ctx.beginPath()
    ctx.arc(hashNoise(i, 7, 23) * 256, hashNoise(i, 8, 29) * 256, 0.6 + hashNoise(i, 9, 31) * 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** 蜡面法线贴图：纵向蜡痕波纹 + 微颗粒凹凸（高度场 → 中心差分法线） */
function makeWaxNormal() {
  const w = 256
  const h = 256
  const img = new ImageData(w, h)
  const height = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w
      const v = y / h
      let hh = 0
      // 纵向蜡痕（低频弯曲 + 中频条纹 + 微颗粒）
      hh += 0.5 + 0.5 * Math.sin(u * 14 + Math.sin(v * 6.2) * 1.6)
      hh += 0.5 + 0.5 * Math.sin(u * 37 + v * 9 + Math.sin(u * 5) * 0.8)
      hh += hashNoise(x, y, 3) * 0.5
      // 顶部更不平（融蜡区）
      if (v > 0.75) hh += (v - 0.75) * 2.2 * (0.5 + 0.5 * Math.sin(u * 60 + v * 30))
      height[y * w + x] = hh
    }
  }
  const strength = 2.6
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const x0 = height[y * w + ((x + w - 1) % w)]
      const x1 = height[y * w + ((x + 1) % w)]
      const y0 = height[Math.max(0, y - 1) * w + x]
      const y1 = height[Math.min(h - 1, y + 1) * w + x]
      let nx = -(x1 - x0) * strength
      let ny = -(y1 - y0) * strength
      let nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len
      ny /= len
      nz /= len
      const o = (y * w + x) * 4
      img.data[o] = (nx * 0.5 + 0.5) * 255
      img.data[o + 1] = (ny * 0.5 + 0.5) * 255
      img.data[o + 2] = (nz * 0.5 + 0.5) * 255
      img.data[o + 3] = 255
    }
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** 蜡面粗糙度图：整体中粗 + 局部光滑点（蜡滴处） + 顶部粗糙 */
function makeWaxRoughness() {
  const w = 256
  const h = 256
  const img = new ImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = y / h
      let r = 138 + hashNoise(x, y, 41) * 24
      // 顶部融蜡区更粗糙
      if (v > 0.8) r += (v - 0.8) * 120
      // 光滑点（蜡滴）
      for (const [sx, sy] of [[0.15, 0.25], [0.5, 0.4], [0.82, 0.3], [0.3, 0.62]]) {
        const d = Math.hypot(x / w - sx, y / h - sy)
        if (d < 0.07) r = Math.min(r, 60 + d * 600)
      }
      const o = (y * w + x) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.max(0, Math.min(255, r))
      img.data[o + 3] = 255
    }
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').putImageData(img, 0, 0)
  return new THREE.CanvasTexture(c)
}

/** 黄铜烛台雕刻 bump：同心环纹 + 放射纹 */
function makeBrassBump() {
  const w = 256
  const h = 256
  const img = new ImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w
      const v = y / h
      // 同心环（v 方向）+ 微放射（u）
      let hh = 0.5 + 0.5 * Math.sin(v * 48 + Math.sin(u * 8) * 0.5)
      hh += 0.5 + 0.5 * Math.sin(u * 24)
      const o = (y * w + x) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = hh * 255
      img.data[o + 3] = 255
    }
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').putImageData(img, 0, 0)
  return new THREE.CanvasTexture(c)
}

// ── 展示台（深木圆盘） ───────────────────────────────────────
const table = new THREE.Mesh(
  new THREE.CylinderGeometry(1.7, 1.9, 0.1, 48),
  new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.65, metalness: 0.05 }),
)
table.position.y = -0.05
table.receiveShadow = true
scene.add(table)

// ── 黄铜烛台（+ 雕刻 bump） ─────────────────────────────────
const brass = new THREE.MeshStandardMaterial({
  color: 0xc9962e, metalness: 0.92, roughness: 0.3,
  bumpMap: makeBrassBump(),
  bumpScale: 0.012,
})
const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.56, 0.05, 40), brass)
saucer.position.y = 0.025
saucer.castShadow = true
scene.add(saucer)
const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 0.12, 32), brass)
foot.position.y = -0.06
scene.add(foot)

// ── 蜡体（融蜡顶 + 侧面蜡滴 + 凹凸纹路贴图） ────────────────
const WAX_H = 0.95
const waxGeo = new THREE.CylinderGeometry(0.3, 0.34, WAX_H, 64, 12)
const waxPos = waxGeo.attributes.position
const topY = WAX_H / 2
for (let i = 0; i < waxPos.count; i++) {
  const x = waxPos.getX(i)
  const y = waxPos.getY(i)
  const z = waxPos.getZ(i)
  if (y > topY - 0.001) {
    // 顶面：中心下沉（融蜡坑）+ 边缘正弦起伏（不规则融边）
    const r = Math.hypot(x, z)
    const a = Math.atan2(z, x)
    const dip = r < 0.12 ? -0.09 * (1 - r / 0.12) : 0 // 中心凹坑
    const edge = Math.sin(a * 3 + 1.7) * 0.018 + Math.sin(a * 7 + 0.4) * 0.008
    const lift = r > 0.26 ? edge : edge * (r / 0.26) // 边缘起伏向中心衰减
    waxPos.setY(i, topY + dip + lift)
  }
}
waxGeo.computeVertexNormals()
const wax = new THREE.Mesh(
  waxGeo,
  new THREE.MeshPhysicalMaterial({
    color: 0xf2e6c8,
    roughness: 0.34,
    metalness: 0.0,
    transmission: 0.32,        // 蜡的次表面半透明
    thickness: 0.6,
    clearcoat: 0.15,
    clearcoatRoughness: 0.4,
    map: makeWaxAlbedo(),              // 奶白蜡色 + 使用痕迹 + 顶部烧灼
    normalMap: makeWaxNormal(),        // 纵向蜡痕凹凸纹路
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: makeWaxRoughness(),  // 滴蜡处光滑 / 顶部粗糙
  }),
)
wax.position.y = 0.1 + WAX_H / 2
wax.castShadow = true
scene.add(wax)

// 蜡滴：从融蜡顶缘垂下的串珠（3 条，角度/长度各异）
const dripMat = new THREE.MeshPhysicalMaterial({
  color: 0xf5ead0, roughness: 0.35, transmission: 0.25, thickness: 0.4,
})
for (const [da, len] of [[0.4, 5], [2.4, 4], [4.2, 6]]) {
  const dir = { x: Math.cos(da), z: Math.sin(da) }
  const edgeR = 0.29
  const topWaxY = wax.position.y + topY
  for (let i = 0; i < len; i++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.032 - i * 0.0035, 10, 8), dripMat)
    drop.position.set(dir.x * (edgeR - i * 0.016), topWaxY - 0.015 - i * 0.052, dir.z * (edgeR - i * 0.016))
    drop.scale.y = 1.35
    scene.add(drop)
  }
}

// ── 烛芯（深色 + 烧焦端） ────────────────────────────────────
const wickMat = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.9 })
const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.09, 8), wickMat)
wick.position.y = wax.position.y + topY + 0.045
scene.add(wick)
const burnt = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 1 }))
burnt.position.y = wax.position.y + topY + 0.092
scene.add(burnt)

// ── 火焰（三层：蓝根 / 橙焰 / 白芯，Additive 叠加） ──────────
const flameGroup = new THREE.Group()
flameGroup.position.y = wax.position.y + topY + 0.1
const flameMat = (color, intensity, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
})
const blueBase = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.11, 14), flameMat(0x3a5fe0, 1, 0.9))
blueBase.position.y = 0.02
const outerFlame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 16), flameMat(0xff7a2a, 1, 0.85))
outerFlame.position.y = 0.18
const coreFlame = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.2, 12), flameMat(0xfff2cc, 1, 0.95))
coreFlame.position.y = 0.16
flameGroup.add(blueBase, outerFlame, coreFlame)
scene.add(flameGroup)

// ── 光晕 Sprite（径向渐变） ──────────────────────────────────
function makeGlowTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,180,90,0.9)')
  g.addColorStop(0.35, 'rgba(255,130,50,0.35)')
  g.addColorStop(1, 'rgba(255,100,30,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}
const glow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeGlowTexture(), blending: THREE.AdditiveBlending, depthWrite: false,
  transparent: true, opacity: 0.85,
}))
glow.scale.set(1.3, 1.3, 1)
glow.position.y = flameGroup.position.y + 0.2
scene.add(glow)

// ── 烛光（flicker 脉动） ─────────────────────────────────────
const candleLight = new THREE.PointLight(0xff9a3c, 2.4, 7, 1.8)
candleLight.position.set(0, flameGroup.position.y + 0.1, 0)
scene.add(candleLight)
const bounceLight = new THREE.PointLight(0xff6a1a, 0.8, 3, 2)
bounceLight.position.set(0, wax.position.y, 0)
scene.add(bounceLight)

// ── 微尘粒子（烛光里漂浮） ───────────────────────────────────
const dustCount = 120
const dustGeo = new THREE.BufferGeometry()
const dustPos = new Float32Array(dustCount * 3)
const dustSeed = []
for (let i = 0; i < dustCount; i++) {
  dustPos[i * 3] = (Math.random() - 0.5) * 1.4
  dustPos[i * 3 + 1] = Math.random() * 1.8
  dustPos[i * 3 + 2] = (Math.random() - 0.5) * 1.4
  dustSeed.push(Math.random() * 10)
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0xffc890, size: 0.008, transparent: true, opacity: 0.55,
  blending: THREE.AdditiveBlending, depthWrite: false,
}))
scene.add(dust)

// ── 动画 ─────────────────────────────────────────────────────
const btnAuto = document.getElementById('btn-auto')
const btnFlame = document.getElementById('btn-flame')
let flameOn = true
btnAuto.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate
  btnAuto.textContent = `⏱️ 自动旋转: ${controls.autoRotate ? '开' : '关'}`
  btnAuto.classList.toggle('active', controls.autoRotate)
})
btnFlame.addEventListener('click', () => {
  flameOn = !flameOn
  btnFlame.textContent = `🔥 火焰: ${flameOn ? '开' : '关'}`
  btnFlame.classList.toggle('active', flameOn)
  flameGroup.visible = flameOn
  glow.visible = flameOn
  candleLight.visible = flameOn
  bounceLight.visible = flameOn
})

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime()
  // 火焰脉动：纵向呼吸 + 轻微摆动
  if (flameOn) {
    const pulse = 1 + Math.sin(t * 7.3) * 0.055 + Math.sin(t * 13.7 + 1.3) * 0.03
    const sway = Math.sin(t * 3.1) * 0.035
    flameGroup.scale.set(1 + sway * 0.4, pulse, 1 - sway * 0.3)
    flameGroup.rotation.z = sway * 0.5
    // 烛光 flicker：强度随机脉动
    const flick = 2.2 + Math.sin(t * 11.2) * 0.32 + Math.sin(t * 23.7 + 2.1) * 0.14
    candleLight.intensity = flick
    bounceLight.intensity = 0.5 + flick * 0.16
    glow.material.opacity = 0.72 + Math.sin(t * 9.4) * 0.13
    // 微尘缓慢上浮
    const dp = dust.geometry.attributes.position
    for (let i = 0; i < dustCount; i++) {
      let y = dp.getY(i) + 0.0016
      if (y > 1.8) y = 0
      dp.setY(i, y)
      dp.setX(i, dp.getX(i) + Math.sin(t * 0.8 + dustSeed[i]) * 0.0004)
      dp.setZ(i, dp.getZ(i) + Math.cos(t * 0.7 + dustSeed[i]) * 0.0004)
    }
    dp.needsUpdate = true
  }
  controls.update()
  renderer.render(scene, camera)
})
