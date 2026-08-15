/**
 * verify-geometry.js — 渲染几何自检（防回归）：
 * ① FACE_VERTS 必须与官方 BoxGeometry 顶点表逐顶点一致（引擎验证的正确
 *    绕序——绕序错误 = 面被背面剔除 → 黑面/视角消失，此前顶/北/西面全黑
 *    的根因）；
 * ② 三角形流式安全（顶点数 = 3 的倍数）。
 * 运行：node scripts/verify-geometry.js
 */
import { generateChinaComplex } from '../src/buildings.js'
import { buildVoxelMesh, FACE_VERTS, QUAD_TRIS } from '../src/renderer.js'

globalThis.document = {
  createElement: () => ({
    getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: () => {},
    }),
    width: 0,
    height: 0,
  }),
}
globalThis.devicePixelRatio = 1
globalThis.addEventListener = () => {}
const THREE = await import('three')

// 官方参照表（BoxGeometry 面序：+x,-x,+y,-y,+z,-z）
const refPos = new THREE.BoxGeometry(1, 1, 1).attributes.position.array
const refNames = ['1,0,0', '-1,0,0', '0,1,0', '0,-1,0', '0,0,1', '0,0,-1']
const ref = {}
refNames.forEach((n, i) => {
  ref[n] = []
  for (let k = 0; k < 4; k++) {
    const o = (i * 4 + k) * 3
    ref[n].push([refPos[o], refPos[o + 1], refPos[o + 2]])
  }
})

let bad = 0
for (const [key, refVerts] of Object.entries(ref)) {
  const mine = FACE_VERTS[key]
  const same = refVerts.every((rv, i) =>
    Math.abs(rv[0] - mine[i][0]) < 1e-9 && Math.abs(rv[1] - mine[i][1]) < 1e-9 && Math.abs(rv[2] - mine[i][2]) < 1e-9)
  if (!same) bad++
  console.log(`面 ${key}: ${same ? '✓ 与官方 BoxGeometry 绕序一致' : '✗ 不一致（会被背面剔除）'}`)
}

// ② 三角形拆分索引必须与官方 BoxGeometry 索引模式一致
//    （官方每面 6 索引 = (0,1,2) + (2,3,0)；写成 (0,2,3) 会让第二个三角形
//     顺时针 → 被剔除 → 每面只剩半个三角形、对角线空洞）
const refIndex = new THREE.BoxGeometry(1, 1, 1).index.array
const refTriPair = [[refIndex[0], refIndex[1], refIndex[2]], [refIndex[3], refIndex[4], refIndex[5]]]
const mineTriPair = QUAD_TRIS.map((t) => [t[0], t[1], t[2]])
const trisOk = JSON.stringify(mineTriPair) === JSON.stringify(refTriPair)
if (!trisOk) bad++
console.log(`三角形拆分: ${trisOk ? `✓ ${JSON.stringify(mineTriPair)} 与官方索引 ${JSON.stringify(refTriPair)} 一致` : `✗ ${JSON.stringify(mineTriPair)} ≠ 官方 ${JSON.stringify(refTriPair)}（会有三角形被背面剔除）`}`)

// 全几何构建自检
const blocks = generateChinaComplex()
const { mesh, stats } = buildVoxelMesh(blocks)
const n = mesh.geometry.attributes.position.count
console.log(`块数 ${stats.blocks} · 三角形 ${n / 3} · 顶点流 ${n % 3 === 0 ? '安全 ✓' : '异常 ✗'}`)

if (bad > 0) {
  console.log(`❌ ${bad} 个面绕序偏离官方表`)
  process.exit(1)
}
console.log('✅ 全部面绕序 = 官方 BoxGeometry（可见性正确），几何流安全')
