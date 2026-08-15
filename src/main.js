/**
 * main.js — 双链路对比入口：
 *   🖥️ 直出（无插件）：本地生成器 → 直接渲染
 *   🧩 经插件：本地生成器 → 插件 API（导入/校验/三视图）→ 拉回渲染
 */
import { generateChinaComplex, PALETTE, SIZE } from './buildings.js'
import { createScene, buildVoxelMesh } from './renderer.js'
import { pluginAvailable, buildViaPlugin, viewsAscii } from './plugin.js'

const { scene, camera, renderer, controls } = createScene()
const btnDirect = document.getElementById('btn-direct')
const btnPlugin = document.getElementById('btn-plugin')
const statusEl = document.getElementById('status')
const reportEl = document.getElementById('report')
const reportBody = document.getElementById('report-body')

const localBlocks = generateChinaComplex()
let current = null // { mesh, lampGroup, stats, mode }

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
  const { mesh, lampGroup, stats } = buildVoxelMesh(blocks)
  const dt = Math.round(performance.now() - t0)
  scene.add(mesh)
  if (lampGroup && lampGroup.children.length > 0) scene.add(lampGroup)
  current = { mesh, lampGroup, stats, mode }
  statusEl.textContent =
    `模式: ${mode} · 体素块: ${stats.blocks} · 渲染面: ${stats.faces.toLocaleString()} · 构建耗时: ${dt}ms${extra}`
}

async function runDirect() {
  btnDirect.classList.add('active')
  btnPlugin.classList.remove('active')
  reportEl.classList.add('hidden')
  renderBlocks(localBlocks, '直出（无插件，本地生成器直出渲染）')
}

async function runPlugin() {
  btnPlugin.classList.add('active')
  btnDirect.classList.remove('active')
  statusEl.textContent = '🧩 正在调用插件（resize → clear → 批量导入 → 校验 → 拉取状态）…'
  try {
    const r = await buildViaPlugin(localBlocks)
    const c = r.state?.consistency
    const ok = r.validate?.ok ? '✅' : '❌'
    reportBody.innerHTML = ''
    const rows = [
      ['导入块数', `${r.imported} / ${localBlocks.length}`],
      ['插件耗时', `${r.timing}ms（16 次请求）`],
      ['插件世界', `16³ · ${r.state?.blocks} 块 · v${r.state?.version}`],
      ['不变量校验', `<span class="${r.validate?.ok ? 'ok' : 'bad'}">${ok} ${r.validate?.ok ? '全部通过' : '存在缺陷'}</span>`],
    ]
    const table = document.createElement('table')
    for (const [k, v] of rows) {
      const tr = document.createElement('tr')
      const td1 = document.createElement('td'); td1.textContent = k
      const td2 = document.createElement('td'); td2.innerHTML = String(v)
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

    const con = document.createElement('div')
    con.className = 'row'
    con.innerHTML = `跨视图一致性：检查 TOP=${c?.checked?.TOP} FRONT=${c?.checked?.FRONT} SIDE=${c?.checked?.SIDE}，违规 <b class="${c?.violations?.length ? 'bad' : 'ok'}">${c?.violations?.length ?? '?'}</b> 处`
    reportBody.append(con)

    const pre = document.createElement('pre')
    pre.textContent = viewsAscii(r.state?.views)
    reportBody.append(pre)
    reportEl.classList.remove('hidden')

    const extra = ` · 插件校验: ${r.validate?.ok ? '通过' : '有缺陷'} · 一致性违规: ${c?.violations?.length ?? '?'}`
    renderBlocks(r.blocks, '经插件（数据经 dsh-voxel-2d 世界 + 校验后渲染）', extra)
  } catch (e) {
    statusEl.textContent = `🧩 插件调用失败: ${e.message}（插件未注入或 API 不可达）`
    btnDirect.classList.add('active')
    btnPlugin.classList.remove('active')
  }
}

btnDirect.addEventListener('click', () => void runDirect())
btnPlugin.addEventListener('click', () => void runPlugin())

// 启动：直出模式；若插件可用则高亮提示
void (async () => {
  renderBlocks(localBlocks, '直出（无插件，本地生成器直出渲染）')
  const ok = await pluginAvailable()
  if (ok) {
    btnPlugin.textContent = '🧩 经插件 ✓'
    btnPlugin.title = '插件已就绪（dsh-voxel-2d）'
  } else {
    btnPlugin.title = '插件未注入（dev_inject_plugin 后刷新）'
  }
})()

renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
