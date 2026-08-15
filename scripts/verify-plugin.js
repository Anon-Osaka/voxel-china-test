/**
 * verify-plugin.js — 「经插件」链路端到端验证（无需浏览器）：
 * 生成建筑群 → 插件 API（resize/clear/coords/validate/state）→ 报告。
 * 前置：dsh-voxel-2d 插件已注入（dev_inject_plugin）。
 * 运行：node scripts/verify-plugin.js
 */
import { generateChinaComplex } from '../src/buildings.js'

const API = 'http://127.0.0.1:3080/@dsh-external/dsh-voxel-2d/api'

async function api(path, body) {
  const r = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await r.json()
  if (!r.ok || !j.ok) throw new Error(`${path} → ${JSON.stringify(j).slice(0, 200)}`)
  return j
}

const blocks = generateChinaComplex()
const t0 = Date.now()

console.log('1) resize → 16³')
await api('/resize', { size: 16 })
console.log('2) clear')
await api('/clear', {})
console.log(`3) coords 批量导入 ${blocks.length} 块（逐块带类型）`)
const imp = await api('/coords', { coords: blocks.map((b) => [b[0], b[1], b[2], b[3]]) })
console.log(`   导入成功: ${imp.imported}（期望 ${blocks.length}）`)
console.log('4) validate（只读，house=false）')
const val = await api('/validate', { house: false })
for (const c of val.report.checks) {
  console.log(`   ${c.pass ? '✓' : '✗'} ${c.name}: ${c.detail}`)
}
console.log(`   总体: ${val.report.ok ? '✅ 通过' : '❌ 有缺陷'}`)
console.log('5) state（拉回渲染数据 + 三视图 + 一致性）')
const st = await api('/state')
const s = st.state
const c = s.consistency
console.log(`   世界: ${s.name} ${s.size.x}×${s.size.y}×${s.size.z} 块=${s.blocks} 版本=${s.version}`)
console.log(`   一致性: 检查 TOP=${c.checked.TOP} FRONT=${c.checked.FRONT} SIDE=${c.checked.SIDE} 违规=${c.violations.length}`)
if (c.violations.length > 0) {
  for (const v of c.violations.slice(0, 5)) console.log(`     ⚠ ${v.view}[${v.cell}] ${v.reason}`)
}
console.log('   TOP 顶视图:')
for (const row of s.views.TOP) console.log(`     ${row}`)
console.log(`耗时: ${Date.now() - t0}ms`)
console.log(`结论: 插件链路 ${imp.imported === blocks.length && c.violations.length === 0 ? '✅ 完整可用' : '⚠ 需检查'}`)
