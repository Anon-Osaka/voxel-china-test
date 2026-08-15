/**
 * plugin-main.js — 纯插件链路入口（plugin.html）：
 * 打开即探测插件 → 构建（导入/校验）→ 拉回插件世界状态渲染。
 * 不渲染任何本地生成的数据——块数据 100% 来自插件 /state。
 */
import { generateChinaComplex, PALETTE } from './buildings.js'
import { createScene, buildVoxelMesh } from './renderer.js'
import { pluginAvailable, buildViaPlugin, viewsAscii } from './plugin.js'

const { scene, camera, renderer, controls } = createScene()
const statusEl = document.getElementById('status')
const reportBody = document.getElementById('report-body')
const backBtn = document.querySelector('.back')

const localBlocks = generateChinaComplex()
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
  const { mesh, lampGroup, stats } = buildVoxelMesh(blocks)
  const dt = Math.round(performance.now() - t0)
  scene.add(mesh)
  if (lampGroup && lampGroup.children.length > 0) scene.add(lampGroup)
  current = { mesh, lampGroup, stats, mode }
  statusEl.textContent =
    `模式: ${mode} · 体素块: ${stats.blocks} · 渲染面: ${stats.faces.toLocaleString()} · 渲染耗时: ${dt}ms${extra}`
}

function showError(msg) {
  statusEl.textContent = `❌ ${msg}`
  reportBody.innerHTML = ''
  const box = document.createElement('div')
  box.style.cssText = 'color:#ff7a6e;line-height:1.7'
  box.innerHTML = `
    <p><b>插件不可达（404 / 连接失败）</b></p>
    <p>请先在本机 DSH 注入插件：</p>
    <pre>dev_inject_plugin G:/deepseekharnessflash/voxel-2d-bridge</pre>
    <p>或在注入器会话中执行：</p>
    <pre>dev_inject_plugin &lt;插件目录&gt;</pre>
    <p>注入后刷新本页。插件 API 地址：<br/>/@dsh-external/dsh-voxel-2d/api/state</p>
  `
  reportBody.append(box)
}

async function run() {
  const ok = await pluginAvailable()
  if (!ok) {
    showError('插件探测失败：/@dsh-external/dsh-voxel-2d/api/state 不可达')
    return
  }
  statusEl.textContent = '🧩 插件已就绪，正在构建：resize → clear → 批量导入 → 校验 → 拉取状态…'
  try {
    const r = await buildViaPlugin(localBlocks)
    const c = r.state?.consistency
    const s = r.state
    // 报告面板
    reportBody.innerHTML = ''
    const table = document.createElement('table')
    const rows = [
      ['插件 API', '/@dsh-external/dsh-voxel-2d/api（vite 代理 → 127.0.0.1:3080）'],
      ['本地生成', `${localBlocks.length} 块（生成器）`],
      ['插件导入', `${r.imported} 块`],
      ['插件世界', `${s.size.x}³ · ${s.blocks} 块 · 版本 v${s.version}`],
      ['链路耗时', `${r.timing}ms`],
      ['不变量校验', r.validate?.ok ? '✅ 全部通过' : '❌ 有缺陷'],
    ]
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
    pre.textContent = viewsAscii(s?.views)
    reportBody.append(pre)
    // 渲染（数据来自插件）
    const extra = ` · 插件校验: ${r.validate?.ok ? '通过' : '有缺陷'} · 一致性违规: ${c?.violations?.length ?? '?'}`
    renderBlocks(r.blocks, '经插件（数据 100% 来自插件世界）', extra)
  } catch (e) {
    showError(`插件链路失败: ${e.message}`)
  }
}

backBtn.addEventListener('click', (ev) => {
  ev.preventDefault()
  location.href = '/'
})

void run()

renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
