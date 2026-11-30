// What the researcher can still send to the safety department, and how each line
// is waiting. Shared by the quota check screen and the request screen.
import { safetyItems } from './state.js'

const canSend = (status) => status !== 'pending' && status !== 'rejected'

export function sendable(s, result) {
  const e = s.requests.exception
  const failingGroup = Object.values(result.groups).map((g) => g.lab).find((c) => !c.pass)
  const failing = failingGroup && e?.status !== 'pending' ? failingGroup : null
  const materials = result.lines.filter(
    (l) => l.status === 'pending_material' && canSend(s.requests.material[l.materialId]?.status),
  )
  const skus = result.lines.filter(
    (l) => l.status === 'ok' && l.sku.status === 'request_needed' && canSend(s.requests.sku[l.n]?.status),
  )
  return {
    failing, materials, skus,
    hasNew: Boolean(failing) || materials.length > 0 || skus.length > 0,
    pendingCount: safetyItems(s).filter((i) => i.status === 'pending').length,
  }
}

/** Which of three buckets a line is in: passing, waiting on the researcher, or on safety. */
export function bucketOf(s, line) {
  if (line.status === 'not_hazardous') return 'pass'
  if (line.status === 'ok') {
    if (line.sku.status === 'exists') return 'pass'
    return s.requests.sku[line.n]?.status === 'rejected' ? 'yours' : 'safety'
  }
  if (line.status === 'pending_material') {
    return s.requests.material[line.materialId]?.status === 'rejected' ? 'yours' : 'safety'
  }
  if (line.status === 'needs_safety') return s.requests.exception?.status === 'rejected' ? 'yours' : 'safety'
  if (line.status === 'over_quota' && s.pendingInventory[line.materialId]) return 'safety'
  return 'yours'
}
