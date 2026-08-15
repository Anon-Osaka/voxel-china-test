/**
 * terrain-main.js — 32×32 地形沙盘双链路入口：
 *   🖥️ 直出：本地噪声高度图 → 直接渲染
 *   🧩 经插件：地形 → dsh-voxel-2d（32³ resize/导入/校验）→ 拉回渲染 + 报告
 */
import { generateTerrain, PALETTE, SIZE } from './terrain.js'
import { createScene, buildVoxelMesh } from './renderer.js'
import { pluginAvailable, buildViaPlugin, viewsAscii } from './plugin.js'

const { scene, camera, renderer, controls } = createScene(SIZE)
const btnDirect = document.getElementById('btn-direct')
const btnPlugin = document.getElementById('btn-plugin')
const statusEl = document.getElementById('status')
const reportEl = document.getElementById('report')
const reportBody = document.getElementById('report-body')

const localBlocks = generateTerrain()
let current = null

function clearScene() {
  if (!current) return
  for (const obj of [current.mesh, current.lampGroup]) {
    if (obj) {
      scene.remove(obj)
      obj.geometry?.dispose?.()
      obj.material?.dispose?.()
    }
  }
  current = null
}

function renderBlocks(blocks, mode, extra = '') {
  clearScene()
  const t0 = performance.now()
  const { mesh, lampGroup, stats } = buildVoxelMesh(blocks, PALETTE)
  const dt = Math.round(performance.now() - t0)
  scene.add(mesh)
  if (lampGroup && lampGroup.children.length > 0) scene.add(lampGroup)
  current = { mesh, lampGroup, stats, mode }
  statusEl.textContent =
    `模式: ${mode} · 体素块: ${stats.blocks} · 渲染面: ${stats.faces.toLocaleString()} · 渲染耗时: ${dt}ms${extra}`
}

async function runDirect() {
  btnDirect.classList.add('active')
  btnPlugin.classList.remove('active')
  reportEl.classList.add('hidden')
  renderBlocks(localBlocks, '直出（本地噪声高度图直接渲染）')
}

async function runPlugin() {
  btnPlugin.classList.add('active')
  btnDirect.classList.remove('active')
  statusEl.textContent = '🧩 正在调用插件（resize 32³ → 清空 → 批量导入 → 校验 → 拉取状态）…'
  try {
    const r = await buildViaPlugin(localBlocks, SIZE)
    const c = r.state?.consistency
    const s = r.state
    reportBody.innerHTML = ''
    const rows = [
      ['插件世界', `${s.size.x}³ · ${s.blocks} 块 · v${s.version}`],
      ['导入', `${r.imported} / ${localBlocks.length}`],
      ['链路耗时', `${r.timing}ms`],
      ['不变量校验', r.validate?.ok ? '✅ 通过' : '❌ 有缺陷'],
      ['跨视图一致性', `违规 ${c?.violations?.length ?? '?'} 处`],
    ]
    const table = document.createElement('table')
    for (const [k, v] of rows) {
      const tr = document.createElement('tr')
      const td1 = document.createElement('td'); td1.textContent = k
      const td2 = document.createElement('td'); td2.textContent = String(v)
      tr.append(td1, td2)
      table.append(tr)
    }
    reportBody.append(table)
    const checks = document.createElement('div')
    checks.className = 'row'
    for (const ck of r.validate?.checks ?? []) {
      const div = document.createElement('div')
      div.className = ck.pass ? 'ok' : 'bad'
      div.textContent = `${ck.pass ? '✓' : '✗'} ${ck.name}：${ck.detail}`
      checks.append(div)
    }
    reportBody.append(checks)
    // 三视图（32 行文本，小字号显示）
    const pre = document.createElement('pre')
    pre.textContent = viewsAscii(s?.views)
    reportBody.append(pre)
    reportEl.classList.remove('hidden')
    const extra = ` · 插件校验: ${r.validate?.ok ? '通过' : '有缺陷'}`
    renderBlocks(r.blocks, '经插件（32³ 世界数据拉回渲染）', extra)
  } catch (e) {
    statusEl.textContent = `🧩 插件调用失败: ${e.message}`
    btnDirect.classList.add('active')
    btnPlugin.classList.remove('active')
  }
}

btnDirect.addEventListener('click', () => void runDirect())
btnPlugin.addEventListener('click', () => void runPlugin())

void (async () => {
  renderBlocks(localBlocks, '直出（本地噪声高度图直接渲染）')
  const ok = await pluginAvailable()
  btnPlugin.textContent = ok ? '🧩 经插件（32³ 世界）✓' : '🧩 经插件（不可达）'
  btnPlugin.title = ok ? '插件已就绪' : '插件未注入（dev_inject_plugin 后刷新）'
})()

renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
