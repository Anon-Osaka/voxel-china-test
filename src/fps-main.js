/**
 * fps-main.js — 第一人称恐怖房间：
 * - PointerLockControls（WASD + 鼠标视角）+ 重力 + AABB 体素碰撞（逐轴分解）
 * - 触碰 door（门）/ crack（假墙）→ 黑屏过渡 → 自动换房（seed 随机跳变，无限变换）
 * - PBR 材质（砖纹/木纹/血迹程序纹理）+ 暗夜 + 蜡烛点光 + 手电跟随
 */
import * as THREE from 'three'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { generateHauntedRoom, HAUNTED_MATERIALS, SIZE } from './haunted.js'
import { createScene, buildPbrMesh } from './renderer.js'

// ── 启动错误捕获：任何初始化异常直接显示在开始界面（不再静默卡死） ──
window.addEventListener('error', (e) => {
  const ov = document.getElementById('fps-overlay')
  if (ov) {
    ov.innerHTML = `<h2 style="color:#ff5555">❌ 初始化失败</h2><pre style="color:#ff9999;font-size:12px;white-space:pre-wrap;max-width:70vw">${e.message || e}\n${(e.error?.stack ?? '').slice(0, 1200)}</pre><p style="opacity:.6">把这段错误发给我</p>`
    ov.style.pointerEvents = 'auto'
  }
})

const W = SIZE.w
const H = SIZE.h
const D = SIZE.d
const { scene, camera, renderer, controls: orbit } = createScene(W)
scene.background = new THREE.Color(0x07090f)
scene.fog = new THREE.Fog(0x07090f, 26, 70)
for (const obj of scene.children) {
  if (obj.isDirectionalLight) { obj.color.set(0x9db8e8); obj.intensity = 0.4 }
  if (obj.isHemisphereLight) obj.intensity = 0.13
  if (obj.isAmbientLight) obj.intensity = 0.08
  if (obj.isPointLight) scene.remove(obj)
}
// 移除 OrbitControls（第一人称不用；dispose 掉事件监听，避免干扰 PointerLock）
orbit.dispose()
camera.position.set(W / 2, 1.6, D / 2)

const controls = new PointerLockControls(camera, renderer.domElement)
scene.add(controls.getObject())

const hud = document.getElementById('fps-hud')
const overlay = document.getElementById('fps-overlay')
const fade = document.getElementById('fps-fade')
const triggerEl = document.getElementById('fps-trigger')

// ── 玩家状态 ────────────────────────────────────────────────
const PLAYER = { r: 0.28, h: 1.7, eye: 1.6 }
const pos = { x: W / 2, y: 1, z: D / 2 }
const vel = { x: 0, y: 0, z: 0 }
const keys = {}
let currentSeed = 1337
let world = null // { solid:Set, triggers:Set, meshes:[], lights:[] }
let switching = false
let started = false

// ── 房间构建 ────────────────────────────────────────────────
function disposeWorld() {
  if (!world) return
  for (const m of world.meshes) { scene.remove(m); m.geometry?.dispose?.(); m.material?.dispose?.() }
  for (const l of world.lights) {
    // 手电挂在 camera 上，蜡烛挂 scene 上——分别移除（防换房后灯光泄漏叠加）
    if (l.parent === camera) camera.remove(l)
    else scene.remove(l)
  }
  world = null
}

function buildRoom(seed) {
  disposeWorld()
  const { blocks, meta } = generateHauntedRoom(seed)
  const solid = new Set()
  const triggers = new Set()
  for (const [x, y, z, t] of blocks) {
    solid.add(`${x},${y},${z}`)
    if (t === 'door' || t === 'crack') triggers.add(`${x},${y},${z}`)
  }
  const { meshes, stats } = buildPbrMesh(blocks, HAUNTED_MATERIALS)
  for (const m of meshes) scene.add(m)
  const lights = []
  const candles = blocks.filter((b) => b[3] === 'candle').slice(0, 6)
  for (const [x, y, z] of candles) {
    const pl = new THREE.PointLight(0xff7744, 2.4, 9, 2)
    pl.position.set(x + 0.5, y + 1, z + 0.5)
    scene.add(pl)
    lights.push(pl)
  }
  // 手电：跟随相机的暖白点光
  const torch = new THREE.PointLight(0xffe8c8, 1.1, 14, 1.8)
  camera.add(torch)
  lights.push(torch)
  world = { solid, triggers, meshes, lights, meta, stats }
  // 出生点（脚底贴地板顶 y=1.0）
  pos.x = meta.spawn.x + 0.5
  pos.z = meta.spawn.z + 0.5
  pos.y = 1.05
  vel.x = vel.y = vel.z = 0
  camera.position.set(pos.x, pos.y + PLAYER.eye, pos.z)
  hud.innerHTML = `seed <b>${seed}</b> · 房间 ${meta.rooms} 间 · 蜡烛 ${meta.candles.length} · 窗 ${meta.windows}<br/>触碰门 / 裂纹墙换房 · <span style="opacity:.6">WASD 移动 · Shift 奔跑</span>`
}

// ── AABB 体素碰撞 ───────────────────────────────────────────
function boxHits(px, py, pz, solid) {
  const x0 = Math.floor(px - PLAYER.r)
  const x1 = Math.floor(px + PLAYER.r)
  const y0 = Math.floor(py)
  const y1 = Math.floor(py + PLAYER.h)
  const z0 = Math.floor(pz - PLAYER.r)
  const z1 = Math.floor(pz + PLAYER.r)
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        if (solid.has(`${x},${y},${z}`)) return { hit: true, x, y, z }
  return { hit: false }
}

function moveAxis(axis, delta) {
  if (delta === 0) return false
  const next = { ...pos }
  next[axis] += delta
  if (!boxHits(next.x, next.y, next.z, world.solid).hit) {
    pos[axis] = next[axis]
    return false
  }
  // 步进回退到不碰撞（返回 true = 该轴被挡住）
  const step = Math.sign(delta) * 0.04
  for (let i = 0; i < 30; i++) {
    const tryPos = { ...pos }
    tryPos[axis] += step
    if (!boxHits(tryPos.x, tryPos.y, tryPos.z, world.solid).hit) {
      pos[axis] = tryPos[axis]
      return true
    }
  }
  return true
}

function checkTrigger() {
  if (!world || switching) return
  const x0 = Math.floor(pos.x - PLAYER.r)
  const x1 = Math.floor(pos.x + PLAYER.r)
  const y0 = Math.floor(pos.y)
  const y1 = Math.floor(pos.y + PLAYER.h)
  const z0 = Math.floor(pos.z - PLAYER.r)
  const z1 = Math.floor(pos.z + PLAYER.r)
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        if (world.triggers.has(`${x},${y},${z}`)) return { x, y, z }
  return null
}

function switchRoom() {
  if (switching) return
  switching = true
  triggerEl.style.display = 'none'
  fade.classList.add('on')
  setTimeout(() => {
    currentSeed = Math.floor(Math.random() * 1000000)
    buildRoom(currentSeed)
    fade.classList.remove('on')
    switching = false
  }, 520)
}

// ── 输入 ────────────────────────────────────────────────────
addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'KeyE' || e.code === 'Space') e.preventDefault() })
addEventListener('keyup', (e) => { keys[e.code] = false })

// overlay 隐藏跟随真实 lock 状态（点击只请求锁定，不提前隐藏）
overlay.addEventListener('click', () => {
  started = true
  if (lockFailed) {
    // 兜底模式：不需要 pointer lock，直接开始
    overlay.classList.add('hidden')
  } else {
    controls.lock()
  }
})
controls.addEventListener('lock', () => {
  started = true
  overlay.classList.add('hidden')
})
controls.addEventListener('unlock', () => {
  if (started) overlay.classList.remove('hidden')
})

// Pointer Lock 失败兜底：WASD 照常移动 + 鼠标拖拽转视角
let lockFailed = false
let dragging = false
let yaw = 0
let pitch = 0
document.addEventListener('pointerlockerror', () => {
  lockFailed = true
  hud.innerHTML = `⚠️ 浏览器拒绝了鼠标锁定（Pointer Lock）<br/>已启用<b>兜底模式</b>：WASD 移动 + <b>按住鼠标拖拽</b>转视角`
})
renderer.domElement.addEventListener('mousedown', (e) => {
  if (lockFailed && started && !overlay.classList.contains('hidden')) return
  if (lockFailed) dragging = true
})
window.addEventListener('mouseup', () => { dragging = false })
window.addEventListener('mousemove', (e) => {
  if (!lockFailed || !dragging) return
  yaw -= e.movementX * 0.0032
  pitch = Math.max(-1.4, Math.min(1.4, pitch - e.movementY * 0.0032))
  camera.rotation.order = 'YXZ'
  camera.rotation.set(pitch, yaw, 0)
})

// ── 主循环 ──────────────────────────────────────────────────
const clock = new THREE.Clock()
let triggerFlash = 0

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05)
  if (!world) {
    renderer.render(scene, camera)
    return
  }
  const active = controls.isLocked || lockFailed
  if (!active) {
    renderer.render(scene, camera)
    return
  }
  // 朝向（锁定模式取控制器方向；兜底模式取相机自身方向）
  const fwd = new THREE.Vector3()
  if (controls.isLocked) controls.getDirection(fwd)
  else camera.getWorldDirection(fwd)
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize()
  const speed = keys['ShiftLeft'] || keys['ShiftRight'] ? 7 : 3.6
  const wish = new THREE.Vector3()
  if (keys['KeyW']) wish.add(fwd)
  if (keys['KeyS']) wish.sub(fwd)
  if (keys['KeyD']) wish.add(right)
  if (keys['KeyA']) wish.sub(right)
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed)
  // 逐轴移动 + 碰撞
  moveAxis('x', wish.x * dt)
  moveAxis('z', wish.z * dt)
  // 重力 + 垂直碰撞
  vel.y -= 14 * dt
  if (moveAxis('y', vel.y * dt)) vel.y = 0
  // ⚠️ 相机跟随玩家（此前漏了这行：pos 在动但相机不动 → WASD "没绑定"）
  camera.position.set(pos.x, pos.y + PLAYER.eye, pos.z)
  // 触发检测：门/假墙 → 换房
  const hit = checkTrigger()
  if (hit) {
    triggerFlash = 1
    if (!switching) {
      switchRoom()
    }
  }
  triggerFlash = Math.max(0, triggerFlash - dt * 2)
  triggerEl.style.display = hit ? 'block' : 'none'
  triggerEl.textContent = hit ? '🚪 触碰门/假墙 — 进入下一间…' : ''
  renderer.render(scene, camera)
})

// 启动（包 try/catch：失败时错误显示在开始界面，不再静默卡死）
try {
  buildRoom(currentSeed)
} catch (e) {
  const ov = document.getElementById('fps-overlay')
  if (ov) {
    ov.innerHTML = `<h2 style="color:#ff5555">❌ 初始化失败</h2><pre style="color:#ff9999;font-size:12px;white-space:pre-wrap;max-width:70vw">${e?.stack ?? e}</pre><p style="opacity:.6">把这段错误发给我</p>`
  } else {
    throw e
  }
}
