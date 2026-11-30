// SIMULATED hand-over to Oracle Fusion. No network, no real ERP.
// It models the three behaviours the real integration must keep:
// accepted is not approved, a retry never creates a duplicate, and an outage
// never leaves a requisition marked as sent.
import { STATUS } from './rules.js'

export function createErpClient() {
  const byKey = new Map()
  let available = true
  let next = 204817

  return {
    setAvailable(value) { available = value },
    count() { return byKey.size },
    submit(requisition, { idempotencyKey }) {
      if (!available) return { ok: false, error: 'erp_unavailable' }
      if (!byKey.has(idempotencyKey)) {
        byKey.set(idempotencyKey, { erpNumber: `REQ-${next}`, requisitionId: requisition.id })
        next += 1
      }
      return { ok: true, status: STATUS.SUBMITTED_TO_ERP, erpNumber: byKey.get(idempotencyKey).erpNumber }
    },
    // Once accepted, the requisition waits for the organisation's own approval round.
    statusOf(erpNumber) {
      const known = [...byKey.values()].some((v) => v.erpNumber === erpNumber)
      return known ? STATUS.PENDING_ERP_APPROVAL : null
    },
  }
}
