// What the researcher can still send to the safety department, and how each line
// is waiting. Shared by the quota check screen and the request screen.
import { safetyItems } from './state.js'

// Not yet sent, returned for completion, or withdrawn together with a line that has
// since been restored: all of these can be sent (again).
const canSend = (status) => status !== 'pending' && status !== 'rejected'
// A decision that hands the next move back to the researcher.
const backToYou = (status) => status === 'rejected' || status === 'returned'

export function sendable(s, result) {
  const e = s.requests.exception
  const failingGroups = Object.values(result.groups).map((g) => g.lab).filter((c) => !c.pass)
  // The group the researcher clicked on, if it is still over quota; otherwise the first one.
  const failingGroup = failingGroups.find((c) => c.groupId === s.requestGroup) ?? failingGroups[0]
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
    returned: [...materials, ...skus].filter((l) => (s.requests.material[l.materialId] ?? s.requests.sku[l.n])?.status === 'returned').length
      + (failing && e?.groupId === failing.groupId && e.status === 'returned' ? 1 : 0),
  }
}

/** The quota-increase request that is about the poison group this line is over, if any. */
export function exceptionFor(s, line) {
  const groupId = line.checks.find((c) => c.level === 'group_lab' && !c.pass && c.primaryLineN === line.n)?.groupId
  const e = s.requests.exception
  return e && e.groupId === groupId ? e : null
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
  if (line.status === 'needs_safety') return backToYou(exceptionFor(s, line)?.status) ? 'yours' : 'safety'
  if (line.status === 'over_quota' && s.pendingInventory[line.materialId]) return 'safety'
  return 'yours'
}
