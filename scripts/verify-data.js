/**
 * verify-data.js — 无浏览器验证建筑群数据：
 * 块数 / 越界 / 包围盒 / 层分布 / 类型统计 / 暴露面估算。
 * 运行：npm run verify:data
 */
import { generateChinaComplex, PALETTE, SIZE, blocksToSlices } from '../src/buildings.js'

const blocks = generateChinaComplex()
let oob = 0
const byType = {}
const layers = Array(SIZE).fill(0)
let minY = Infinity, maxY = -Infinity
for (const b of blocks) {
  const [x, y, z, t] = b
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || z < 0 || z >= SIZE) oob++
  byType[t] = (byType[t] ?? 0) + 1
  layers[y]++
  if (y < minY) minY = y
  if (y > maxY) maxY = y
}

console.log('=== 建筑群数据验证 ===')
console.log(`总块数: ${blocks.length}（16³ 容量 ${SIZE ** 3}，占用率 ${((blocks.length / SIZE ** 3) * 100).toFixed(1)}%）`)
console.log(`越界块: ${oob}`)
console.log(`高度范围: y=${minY}..${maxY}`)
console.log('类型分布:')
for (const [t, n] of Object.entries(byType).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${t.padEnd(10)} ${String(n).padStart(4)}  ${PALETTE[t]?.name ?? '?'}`)
}
console.log(`层分布: ${layers.map((n, y) => `y${y}:${n}`).join(' ')}`)
const slices = blocksToSlices(blocks)
console.log(`切片层数: ${slices.length}（B 表示法，可经插件 /layer 导入）`)
console.log(`示例 y=5 层:\n${slices[5].rows.join('\n')}`)
if (oob > 0) process.exit(1)
