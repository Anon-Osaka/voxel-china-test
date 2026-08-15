/**
 * haunted-main.js — 伪随机恐怖房间 demo：
 * - PBR 材质（metalness/roughness/emissive 蜡烛自发光）+ 暗夜光照 + IBL
 * - 无限变换：任意 seed 生成新房间（按钮/自动）
 * - 插件链路：32×12×32 非立方世界导入 + 校验 + 三视图
 * - 区域工作流演示：分区制作 → 平移合成 → 分区域回验（插件多世界全套能力）
 */
import * as THREE from 'three'
import { generateHauntedRoom, HAUNTED_MATERIALS, SIZE } from './haunted.js'
import { createScene, buildPbrMesh } from './renderer.js'
import { pluginAvailable, viewsAscii } from './plugin.js'

const API = '/@dsh-external/dsh-voxel-2d/api'
const api = async (path, body) => {
  const r = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await r.json()
  if (!r.ok || !j.ok) throw new Error(`${path}: ${JSON.stringify(j).slice(0, 160)}`)
  return j
}

const { scene, camera, renderer, controls } = createScene(SIZE.w)
// 暗夜氛围：调暗默认光照，改冷色月光
scene.background = new THREE.Color(0x0a0c12)
scene.fog = new THREE.Fog(0x0a0c12, 30, 90)
for (const obj of scene.children) {
  if (obj.isDirectionalLight) { obj.color.set(0x9db8e8); obj.intensity = 0.55 }
  if (obj.isHemisphereLight) obj.intensity = 0.16
  if (obj.isAmbientLight) obj.intensity = 0.1
  if (obj.isPointLight) scene.remove(obj) // 移除默认灯笼光
}

const btnNext = document.getElementById('btn-next')
const btnAuto = document.getElementById('btn-auto')
const btnRegion = document.getElementById('btn-region')
const statusEl = document.getElementById('status')
const reportEl = document.getElementById('report')
const reportTitle = document.getElementById('report-title')
const reportBody = document.getElementById('report-body')

let currentSeed = Math.floor(Math.random() * 100000)
let autoTimer = null
let autoOn = false
let current = null

function log(line, cls = '') {
  const div = document.createElement('div')
  div.className = cls
  div.textContent = line
  reportBody.append(div)
  reportBody.scrollTop = reportBody.scrollHeight
}

function clearScene() {
  if (!current) return
  for (const m of current.meshes) {
    scene.remove(m)
    m.geometry?.dispose?.()
    m.material?.dispose?.()
  }
  // 蜡烛点光
  if (current.lights) for (const l of current.lights) scene.remove(l)
  current = null
}

function renderPbr(blocks, extra = '') {
  clearScene()
  const t0 = performance.now()
  const { meshes, stats } = buildPbrMesh(blocks, HAUNTED_MATERIALS)
  for (const m of meshes) scene.add(m)
  // 蜡烛点光（最多 6 盏，红橙微光）
  const lights = []
  const candles = blocks.filter((b) => b[3] === 'candle').slice(0, 6)
  for (const [x, y, z] of candles) {
    const pl = new THREE.PointLight(0xff7744, 2.2, 9, 2)
    pl.position.set(x + 0.5, y + 1, z + 0.5)
    scene.add(pl)
    lights.push(pl)
  }
  current = { meshes, lights }
  const dt = Math.round(performance.now() - t0)
  statusEl.textContent = `seed=${currentSeed} · 体素块: ${stats.blocks} · 渲染面: ${stats.faces.toLocaleString()} · ${dt}ms${extra}`
}

async function runRoom(seed) {
  const { blocks, meta } = generateHauntedRoom(seed)
  renderPbr(blocks, ` · 房间: ${meta.rooms} · 蜡烛: ${meta.candles.length} · 窗: ${meta.windows}`)
  reportEl.classList.add('hidden')
}

async function runRegionWorkflow() {
  btnRegion.disabled = true
  reportEl.classList.remove('hidden')
  reportTitle.textContent = `🧩 分区→合成→回验（seed=${currentSeed}）`
  reportBody.innerHTML = ''
  try {
    const { blocks, meta } = generateHauntedRoom(currentSeed)
    log(`生成房间 ${blocks.length} 块（${meta.rooms} 间）`)
    const half = Math.floor(SIZE.w / 2)
    const regionA = blocks.filter((b) => b[0] < half)
    const regionB = blocks.filter((b) => b[0] >= half).map((b) => [b[0] - half, b[1], b[2], b[3]])

    // ① 分区制作：region-a / region-b 各自独立世界 + 校验
    log('① 分区制作：region-a / region-b（各 16×12×32）…')
    await api('/world/new', { name: 'region-a', w: half, h: SIZE.h, d: SIZE.d })
    await api('/clear', {})
    const ia = await api('/coords', { coords: regionA })
    const va = await api('/validate', { house: false })
    log(`  region-a: 导入 ${ia.imported} 块 · 校验 ${va.report.ok ? '✅' : '❌'}（地板 ${va.report.checks[1].pass ? '完整' : '缺'}）`)
    await api('/world/new', { name: 'region-b', w: half, h: SIZE.h, d: SIZE.d })
    await api('/clear', {})
    const ib = await api('/coords', { coords: regionB })
    const vb = await api('/validate', { house: false })
    log(`  region-b: 导入 ${ib.imported} 块 · 校验 ${vb.report.ok ? '✅' : '❌'}（地板 ${vb.report.checks[1].pass ? '完整' : '缺'}）`)

    // ② 平移合成：两个分区 offset 合成到 main（32×12×32）
    log('② 平移合成：region-b offset [16,0,0] → main …')
    await api('/world/use', { name: 'main' })
    await api('/resize', { w: SIZE.w, h: SIZE.h, d: SIZE.d })
    await api('/clear', {})
    const c1 = await api('/coords', { coords: regionA })
    const c2 = await api('/coords', { coords: regionB, offset: [half, 0, 0] })
    const vm = await api('/validate', { house: false })
    log(`  合成: ${c1.imported} + ${c2.imported} = ${c1.imported + c2.imported} 块 · 校验 ${vm.report.ok ? '✅' : '❌'}`)

    // ③ 分区域回验：导出 main 右半 → 独立验证区 → 对比
    log('③ 分区域回验：导出 main 右半 → 验证区 check-b 对比 …')
    const ex = await api('/export', { x0: half, y0: 0, z0: 0, x1: SIZE.w - 1, y1: SIZE.h - 1, z1: SIZE.d - 1, offset: [-half, 0, 0] })
    await api('/world/new', { name: 'check-b', w: half, h: SIZE.h, d: SIZE.d })
    await api('/clear', {})
    const ib2 = await api('/coords', { coords: ex.blocks })
    const vcb = await api('/validate', { house: false })
    const origSet = new Set(regionB.map((b) => `${b[0]},${b[1]},${b[2]}`))
    const exportSet = new Set(ex.blocks.map((b) => `${b[0]},${b[1]},${b[2]}`))
    const diff = [...origSet].filter((k) => !exportSet.has(k)).length + [...exportSet].filter((k) => !origSet.has(k)).length
    log(`  回验: 导出 ${ex.blocks.length} 块（原区 ${regionB.length}）· 差异 ${diff} · 校验 ${vcb.report.ok ? '✅' : '❌'}`)

    // 切回 main 并渲染
    await api('/world/use', { name: 'main' })
    const st = await api('/state')
    const blocksList = st.state.blocksList.map((b) => [b.x, b.y, b.z, b.t])
    renderPbr(blocksList, ` · 经插件合成渲染`)
    log(`✅ 工作流完成：分区制作（各自校验）→ offset 合成 → 导出回验（差异 ${diff}）`)
  } catch (e) {
    log(`❌ 工作流失败: ${e.message}`, 'bad')
  } finally {
    btnRegion.disabled = false
  }
}

btnNext.addEventListener('click', () => { currentSeed = (currentSeed + 1) % 1000000; void runRoom(currentSeed) })
btnAuto.addEventListener('click', () => {
  autoOn = !autoOn
  btnAuto.textContent = `⏱️ 自动变换: ${autoOn ? '开' : '关'}`
  if (autoOn) {
    autoTimer = setInterval(() => { currentSeed = (currentSeed + 1) % 1000000; void runRoom(currentSeed) }, 4000)
  } else if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
})
btnRegion.addEventListener('click', () => void runRegionWorkflow())

void (async () => {
  await runRoom(currentSeed)
  const ok = await pluginAvailable()
  btnRegion.disabled = !ok
  btnRegion.title = ok ? '插件已就绪' : '插件不可达（dev_inject_plugin 后刷新）'
})()

renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
