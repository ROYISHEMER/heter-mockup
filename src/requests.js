// What the researcher can still send to the safety department, and how each line
// is waiting. Shared by the quota check screen and the request screen.
import { safetyItems } from './state.js'

const canSend = (status) => status !== 'pending' && status !== 'rejected' && status !== 'withdrawn'
// A decision that hands the next move back to the researcher.
const backToYou = (status) => status === 'rejected' || status === 'returned'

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
    // Pending items hold the requisition only while it is not otherwise ready.
    blocking: result.status !== 'ready' && safetyItems(s).some((i) => i.status === 'pending'),
    returned: [...materials, ...skus].some((l) => (s.requests.material[l.materialId] ?? s.requests.sku[l.n])?.status === 'returned')
      || (Boolean(failing) && e?.status === 'returned'),
  }
}

/** Which of three buckets a line is in: passing, waiting on the researcher, or on safety. */
export function bucketOf(s, line) {
  if (line.status === 'not_hazardous') return 'pass'
  if (line.status === 'ok') {
    if (line.sku.status === 'exists') return 'pass'
    return backToYou(s.requests.sku[line.n]?.status) ? 'yours' : 'safety'
  }
  if (line.status === 'pending_material') {
    return backToYou(s.requests.material[line.materialId]?.status) ? 'yours' : 'safety'
  }
  if (line.status === 'needs_safety') return backToYou(s.requests.exception?.status) ? 'yours' : 'safety'
  if (line.status === 'over_quota' && s.pendingInventory[line.materialId]) return 'safety'
  return 'yours'
}
