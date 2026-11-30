// Deterministic rule engine. No AI here: the same input always gives the same
// result, and every result carries the numbers and sources that explain it.

export const RULES_VERSION = 'כללי בקרה 1.0 (2026-12-01)'

export const STATUS = {
  DRAFT: 'draft',
  PENDING_REVIEW: 'pending_review',
  PENDING_SAFETY: 'pending_safety',
  BLOCKED: 'blocked',
  READY: 'ready',
  SUBMITTED_TO_ERP: 'submitted_to_erp',
  PENDING_ERP_APPROVAL: 'pending_erp_approval',
}

const r = (x) => Math.round(x * 1000) / 1000

/** Convert an ordered package to kg: gross mass, and the mass that counts. */
export function toKg(material, pack, qty) {
  const perPack = pack.unit === 'L' ? pack.size * material.densityKgPerL : pack.size
  const grossKg = r(perPack * qty * 1e3) / 1e3
  return { grossKg, countedKg: Math.round(grossKg * material.countedFraction * 1e6) / 1e6 }
}

/** Turn the matched quote lines into requisition lines for the engine. */
export function linesFromQuote(quote) {
  return quote.lines.map((l) => ({
    n: l.n,
    materialId: l.match.materialId ?? l.match.proposedId ?? null,
    hazardous: l.match.hazardous !== false,
    pack: l.pack,
    qty: l.qty,
  }))
}

/**
 * Open purchase orders and pending requisitions for one material. A document is
 * counted once, at its latest stage, and the requisition being checked is left out.
 */
function commitmentsOf(stock, excludeId) {
  const byId = new Map()
  for (const c of stock.commitments ?? []) {
    if (c.id === excludeId) continue
    const seen = byId.get(c.id)
    if (!seen || c.stage === 'open_po') byId.set(c.id, c)
  }
  const sources = [...byId.values()]
  const sum = (stage) => r(sources.filter((c) => c.stage === stage).reduce((s, c) => s + c.kg, 0))
  return { openPoKg: sum('open_po'), pendingKg: sum('pending'), sources }
}

function limitCheck(level, limitKg, totalKg, exceptionAllowed, extra = {}) {
  const total = r(totalKg)
  return {
    level,
    limitKg,
    totalKg: total,
    overKg: total > limitKg ? r(total - limitKg) : 0,
    pass: total <= limitKg,
    exceptionAllowed,
    ...extra,
  }
}

function preconditions(data, state) {
  const { campus, lab } = data
  const year = state.date.slice(0, 4)
  const inYear = (d) => Boolean(d) && d.slice(0, 4) === year
  return [
    { id: 'permit_valid', pass: campus.permitValidUntil >= state.date, value: campus.permitValidUntil },
    { id: 'annual_count', pass: inYear(lab.annualCountSubmitted), value: lab.annualCountSubmitted },
    {
      id: 'annual_declaration',
      pass: inYear(lab.annualDeclarationSubmitted),
      value: lab.annualDeclarationSubmitted,
    },
  ]
}

function trainingCheck(data, state, material) {
  if (!material.requiresTraining) return null
  const t = data.lab.trainings.find((x) => x.id === material.requiresTraining)
  return {
    id: material.requiresTraining,
    name: t?.name ?? material.requiresTraining,
    validUntil: t?.validUntil ?? null,
    pass: Boolean(t) && t.validUntil >= state.date,
  }
}

function missingFields(material, pack) {
  const missing = []
  if (pack.unit === 'L' && !(material.densityKgPerL > 0)) missing.push('densityKgPerL')
  if (!(material.countedFraction > 0)) missing.push('countedFraction')
  return missing
}

/** Evaluate a requisition against every limit level and precondition. */
export function evaluate(data, state) {
  const inventoryOverrides = state.inventoryOverrides ?? {}
  const quotaOverrides = state.labGroupQuotaOverrides ?? {}
  const approved = state.approvedMaterials ?? {}
  const approvedSkus = state.approvedSkus ?? {}

  // Resolve each line to a material and a counted quantity.
  const resolved = state.lines.map((l) => {
    if (!l.hazardous) return { ...l, kind: 'not_hazardous' }
    const known = data.materials[l.materialId]
    const proposed = data.proposedMaterials?.[l.materialId]
    if (!known && !(proposed && approved[l.materialId])) return { ...l, kind: 'pending_material' }
    const material = known ?? proposed
    const missing = missingFields(material, l.pack)
    if (missing.length) return { ...l, kind: 'missing_data', material, missing }
    return { ...l, kind: 'active', material, isNew: !known, ...toKg(material, l.pack, l.qty) }
  })
  const active = resolved.filter((l) => l.kind === 'active')

  const skuOf = (l) => {
    if (l.isNew) {
      const code = approved[l.materialId]?.sku
      return code ? { status: 'exists', code } : { status: 'request_needed', code: null }
    }
    const found = l.material.skus?.find((s) => s.size === l.pack.size && s.unit === l.pack.unit)
    if (found) return { status: 'exists', code: found.sku }
    if (approvedSkus[l.n]) return { status: 'exists', code: approvedSkus[l.n] }
    return { status: 'request_needed', code: null }
  }

  // Poison groups: lab quota, campus permit, annual quantity.
  const groups = {}
  for (const g of Object.values(data.poisonGroups)) {
    let heldKg = 0
    let declaredReductionKg = 0
    for (const [id, s] of Object.entries(data.labStock)) {
      const m = data.materials[id]
      if (!m?.groups.includes(g.id)) continue
      const inv = inventoryOverrides[id] ?? s.inventoryKg
      const c = commitmentsOf(s, state.requisitionId)
      heldKg += inv + c.openPoKg + c.pendingKg
      declaredReductionKg += s.inventoryKg - inv
    }
    const contributions = active
      .filter((l) => l.material.groups.includes(g.id))
      .map((l) => ({ n: l.n, materialId: l.materialId, kg: r(l.countedKg) }))
    const orderKg = contributions.reduce((sum, c) => sum + c.kg, 0)
    const primaryLineN = contributions.length
      ? contributions.reduce((a, b) => (b.kg > a.kg ? b : a)).n
      : null
    const extra = { groupId: g.id, orderKg: r(orderKg), contributions, primaryLineN }
    groups[g.id] = {
      lab: limitCheck('group_lab', quotaOverrides[g.id] ?? data.labGroupQuotaKg[g.id],
        heldKg + orderKg, true, { ...extra, heldKg: r(heldKg) }),
      campus: limitCheck('group_campus', g.campusPermitKg,
        g.campusUsedKg - declaredReductionKg + orderKg, false,
        { ...extra, usedKg: r(g.campusUsedKg - declaredReductionKg) }),
      annual: limitCheck('group_annual', g.annualLimitKg, g.annualYtdKg + orderKg, false,
        { ...extra, ytdKg: g.annualYtdKg }),
    }
  }

  const pre = preconditions(data, state)

  const lines = resolved.map((l) => {
    const base = { n: l.n, materialId: l.materialId, qty: l.qty }
    if (l.kind === 'missing_data') return { ...base, status: l.kind, missing: l.missing, checks: [] }
    if (l.kind !== 'active') return { ...base, status: l.kind, checks: [] }

    const s = data.labStock[l.materialId] ?? {
      quotaKg: approved[l.materialId]?.quotaKg ?? 0, inventoryKg: 0, commitments: [],
    }
    const inventoryKg = inventoryOverrides[l.materialId] ?? s.inventoryKg
    const c = commitmentsOf(s, state.requisitionId)
    const thisRequestKg = r(active
      .filter((x) => x.materialId === l.materialId)
      .reduce((sum, x) => sum + x.countedKg, 0))
    const breakdown = { inventoryKg, openPoKg: c.openPoKg, pendingKg: c.pendingKg, thisRequestKg }
    const checks = [
      limitCheck('material_lab', s.quotaKg,
        inventoryKg + c.openPoKg + c.pendingKg + thisRequestKg, true,
        {
          breakdown,
          sources: c.sources,
          recordedInventoryKg: s.inventoryKg,
          inventoryUpdatedAt: s.inventoryUpdatedAt ?? null,
        }),
      ...l.material.groups.flatMap((g) => [groups[g].lab, groups[g].campus, groups[g].annual]),
    ]
    const training = trainingCheck(data, state, l.material)
    const authorization = {
      pass: l.isNew ? true : (data.lab.authorizedMaterials ?? []).includes(l.materialId),
    }

    // A failing group check is attributed to its largest contributor.
    const mine = checks.filter((k) => !k.pass && (k.level === 'material_lab' || k.primaryLineN === l.n))
    let status = 'ok'
    if (mine.some((k) => k.level === 'group_lab')) status = 'needs_safety'
    if (mine.some((k) => k.level === 'material_lab')) status = 'over_quota'
    if (mine.some((k) => !k.exceptionAllowed) || (training && !training.pass) || !authorization.pass) {
      status = 'blocked'
    }

    return {
      ...base, status, grossKg: l.grossKg, countedKg: l.countedKg, checks, training, authorization,
      sku: skuOf(l),
    }
  })

  const resolvedLine = (l) =>
    l.status === 'not_hazardous' || (l.status === 'ok' && l.sku.status === 'exists')
  let status = 'action_required'
  if (pre.some((p) => !p.pass)) status = 'blocked'
  else if (lines.every(resolvedLine)) status = 'ready'

  return { status, rulesVersion: RULES_VERSION, preconditions: pre, lines, groups }
}

/** Largest quantity of a line (up to the quoted one) that clears what blocks it now. */
export function maxQtyThatPasses(data, state, n) {
  const current = evaluate(data, state).lines.find((l) => l.n === n)
  const blocking = current.checks
    .filter((c) => !c.pass && (c.level === 'material_lab' || c.primaryLineN === n))
    .map((c) => `${c.level}:${c.groupId ?? ''}`)
  for (let qty = current.qty; qty > 0; qty -= 1) {
    const lines = state.lines.map((l) => (l.n === n ? { ...l, qty } : l))
    const line = evaluate(data, { ...state, lines }).lines.find((l) => l.n === n)
    const stillBlocking = line.checks.some(
      (c) => !c.pass && blocking.includes(`${c.level}:${c.groupId ?? ''}`),
    )
    if (!stillBlocking) return qty
  }
  return 0
}

/**
 * Validate an inventory update made from inside the requisition. It relies on the
 * permission the user already holds, and on a policy the organisation configures.
 * An update that needs verification is recorded but does not count until verified.
 */
export function declareInventory(policy, input) {
  const { permissions = [], recordedKg, actualKg, reason, eventType, declarationsLast30Days = 0 } = input
  if (!permissions.includes('inventory.update')) return { ok: false, error: 'not_permitted' }
  if (!(actualKg >= 0)) return { ok: false, error: 'invalid_quantity' }
  if (!policy.eventTypes[eventType]) return { ok: false, error: 'event_type_required' }
  if (policy.reasonRequired && !reason?.trim()) return { ok: false, error: 'reason_required' }
  const reductionKg = r(recordedKg - actualKg)
  const requiresVerification =
    reductionKg > policy.verificationAboveKg ||
    declarationsLast30Days >= policy.maxSelfUpdatesPer30Days
  return { ok: true, reductionKg, requiresVerification, effective: !requiresVerification }
}

/** The safety department may raise a lab quota only inside the campus permit. */
export function canApproveLabGroupIncrease(data, state, groupId, newQuotaKg) {
  const overrides = { ...(state.labGroupQuotaOverrides ?? {}), [groupId]: newQuotaKg }
  const g = evaluate(data, { ...state, labGroupQuotaOverrides: overrides }).groups[groupId]
  return {
    allowed: g.lab.pass && g.campus.pass && g.annual.pass,
    coversRequisition: g.lab.pass,
    withinPermit: g.campus.pass && g.annual.pass,
    campusHeadroomKg: r(g.campus.limitKg - g.campus.totalKg),
  }
}

/**
 * Re-run every check on fresh data right before the hand-over to the ERP, because
 * other requisitions may have arrived since the first check.
 */
export function finalCheck(freshData, state, previous) {
  const result = evaluate(freshData, state)
  const changedLines = result.lines
    .filter((l) => previous.lines.find((p) => p.n === l.n)?.status !== l.status)
    .map((l) => l.n)
  return { canSubmit: result.status === 'ready', result, changedLines }
}
