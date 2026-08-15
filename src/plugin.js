/**
 * plugin.js — dsh-voxel-2d 插件 API 客户端。
 * 「调用插件」链路：体素数据 → 插件世界（批量导入）→ 插件校验/一致性
 * → 从插件拉回状态渲染。插件是数据与代数层，Three.js 只做渲染。
 */
const API = '/@dsh-external/dsh-voxel-2d/api'

async function api(path, body) {
  const r = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`插件 API ${path} → HTTP ${r.status}`)
  return r.json()
}

export async function pluginAvailable() {
  try {
    const r = await api('/state')
    return !!r.ok
  } catch {
    return false
  }
}

/**
 * 经插件构建：resize size³ → 清空 → 批量导入坐标 → 只读校验 → 拉状态。
 * @param blocks [x,y,z,type][]
 * @param size 世界边长（缺省 16；32×32 地形沙盘传 32）
 * @returns { blocks, state, validate, timing }
 */
export async function buildViaPlugin(blocks, size = 16) {
  const t0 = performance.now()
  await api('/resize', { size })
  await api('/clear', {})
  const coords = blocks.map((b) => [b[0], b[1], b[2], b[3]])
  const imp = await api('/coords', { coords })
  const val = await api('/validate', { house: false })
  const st = await api('/state')
  const blocksList = (st.state.blocksList ?? []).map((b) => [b.x, b.y, b.z, b.t])
  return {
    blocks: blocksList,
    imported: imp.imported ?? blocks.length,
    state: st.state,
    validate: val.report,
    timing: Math.round(performance.now() - t0),
  }
}

/** 三视图 ASCII（pre 文本） */
export function viewsAscii(views) {
  if (!views) return ''
  const label = { TOP: '顶视图 TOP（行 z 递减）', FRONT: '正视图 FRONT（行 y 递减）', SIDE: '侧视图 SIDE（行 y 递减）' }
  return ['TOP', 'FRONT', 'SIDE']
    .map((k) => `${label[k]}:\n${(views[k] ?? []).join('\n')}`)
    .join('\n\n')
}
