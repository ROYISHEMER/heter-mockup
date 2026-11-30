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
const r6 = (x) => Math.round(x * 1e6) / 1e6
// Limits are compared on exact sums; this only absorbs binary float noise.
const EPS = 1e-9

// Package units the engine knows how to turn into kg. Volume needs a density.
const UNITS = {
  L: { perUnit: 1, volume: true },
  mL: { perUnit: 0.001, volume: true },
  kg: { perUnit: 1, volume: false },
  g: { perUnit: 0.001, volume: false },
}

/** Convert an ordered package to kg: gross mass, and the mass that counts. */
export function toKg(material, pack, qty) {
  const u = UNITS[pack.unit]
  const perPack = pack.size * u.perUnit * (u.volume ? material.densityKgPerL : 1)
  const grossKg = r6(perPack * qty)
  return { grossKg, countedKg: r6(grossKg * material.countedFraction) }
}

/** Turn the matched quote lines into requisition lines for the engine. */
export function linesFromQuote(quote) {
  return quote.lines.map((l) => ({
    n: l.n,
    materialId: l.match.materialId ?? l.match.proposedId ?? null,
    hazardous: l.match.hazardous !== false,
    needsConfirmation: l.match.type === 'needs_confirmation',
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
  // Exact sums: rounding here could hide a sub-gram overage at a limit.
  const sum = (stage) => r6(sources.filter((c) => c.stage === stage).reduce((s, c) => s + c.kg, 0))
  return { openPoKg: sum('open_po'), pendingKg: sum('pending'), sources }
}

function limitCheck(level, limitKg, exactTotalKg, exceptionAllowed, extra = {}) {
  const pass = exactTotalKg <= limitKg + EPS
  // Display values are rounded to grams. An overage is never rounded away: when
  // the limit is exceeded by less than a gram, the shown total is rounded up.
  const shown = pass ? r(exactTotalKg) : Math.max(r(exactTotalKg), Math.ceil(exactTotalKg * 1000 - 1e-6) / 1000)
  return {
    level,
    limitKg,
    totalKg: shown,
    overKg: pass ? 0 : Math.max(r(exactTotalKg - limitKg), 0.001),
    pass,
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
  // Training is personal: it must belong to the user who places the order.
  const all = data.lab.trainings.filter((x) => x.id === material.requiresTraining)
  const t = all.find((x) => !state.userId || x.userId === state.userId)
  return {
    id: material.requiresTraining,
    name: (t ?? all[0])?.name ?? material.requiresTraining,
    validUntil: t?.validUntil ?? null,
    pass: Boolean(t) && t.validUntil >= state.date,
  }
}

function missingFields(material, pack) {
  const missing = []
  const u = UNITS[pack.unit]
  if (!u) missing.push('packUnit')
  if (u?.volume && !(material.densityKgPerL > 0)) missing.push('densityKgPerL')
  if (!(material.countedFraction > 0)) missing.push('countedFraction')
  return missing
}

/** Evaluate a requisition against every limit level and precondition. */
export function evaluate(data, state) {
  const inventoryOverrides = state.inventoryOverrides ?? {}
  const quotaOverrides = state.labGroupQuotaOverrides ?? {}
  const approved = state.approvedMaterials ?? {}
  const approvedSkus = state.approvedSkus ?? {}
  const confirmed = state.confirmed ?? {}

  // Resolve each line to a material and a counted quantity.
  const resolved = state.lines.map((l) => {
    if (!l.hazardous) return { ...l, kind: 'not_hazardous' }
    // A match the AI was unsure about does not count until a person confirms it.
    if (l.needsConfirmation && !confirmed[l.n]) return { ...l, kind: 'unconfirmed' }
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
    let campusDeltaKg = 0
    // Catalog materials, plus materials the safety department classified during this requisition.
    const ids = new Set([
      ...Object.keys(data.labStock),
      ...Object.keys(approved).filter((id) => data.proposedMaterials?.[id]),
    ])
    for (const id of ids) {
      const m = data.materials[id] ?? data.proposedMaterials[id]
      if (!m?.groups.includes(g.id)) continue
      const s = data.labStock[id] ?? { inventoryKg: 0, commitments: [] }
      const inv = inventoryOverrides[id] ?? s.inventoryKg
      const c = commitmentsOf(s, state.requisitionId)
      heldKg += inv + c.openPoKg + c.pendingKg
      // An inventory update changes the campus total too, except where the caller says
      // otherwise (a transfer to another lab leaves the material on campus).
      campusDeltaKg += state.campusInventoryDelta?.[id] ?? inv - s.inventoryKg
    }
    const contributions = active
      .filter((l) => l.material.groups.includes(g.id))
      .map((l) => ({ n: l.n, materialId: l.materialId, kg: r(l.countedKg), exactKg: l.countedKg }))
    const orderKg = contributions.reduce((sum, c) => sum + c.exactKg, 0)
    const primaryLineN = contributions.length
      ? contributions.reduce((a, b) => (b.kg > a.kg ? b : a)).n
      : null
    const extra = { groupId: g.id, orderKg: r(orderKg), contributions, primaryLineN }
    groups[g.id] = {
      lab: limitCheck('group_lab', quotaOverrides[g.id] ?? data.labGroupQuotaKg[g.id],
        heldKg + orderKg, true, { ...extra, heldKg: r(heldKg) }),
      campus: limitCheck('group_campus', g.campusPermitKg,
        g.campusUsedKg + campusDeltaKg + orderKg, false,
        { ...extra, usedKg: r(g.campusUsedKg + campusDeltaKg) }),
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
    const exactRequestKg = active
      .filter((x) => x.materialId === l.materialId)
      .reduce((sum, x) => sum + x.countedKg, 0)
    const thisRequestKg = r(exactRequestKg)
    const breakdown = { inventoryKg, openPoKg: c.openPoKg, pendingKg: c.pendingKg, thisRequestKg }
    const checks = [
      limitCheck('material_lab', s.quotaKg,
        inventoryKg + c.openPoKg + c.pendingKg + exactRequestKg, true,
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
  if (!(actualKg >= 0) || !Number.isFinite(actualKg)) return { ok: false, error: 'invalid_quantity' }
  if (!policy.eventTypes[eventType]) return { ok: false, error: 'event_type_required' }
  if (policy.reasonRequired && !reason?.trim()) return { ok: false, error: 'reason_required' }
  const exactReductionKg = recordedKg - actualKg
  const reductionKg = r(exactReductionKg)
  if (Math.abs(exactReductionKg) < EPS) return { ok: false, error: 'no_change' }
  // The kind of event must agree with the direction of the change.
  const raises = policy.raisingEventTypes.includes(eventType)
  const lowers = policy.loweringEventTypes.includes(eventType)
  if ((exactReductionKg < 0 && !raises) || (exactReductionKg > 0 && !lowers)) {
    return { ok: false, error: 'direction_mismatch' }
  }
  // Only a reduction can free quota, so only a reduction may wait for verification.
  // An increase is the cautious direction and always counts at once.
  let verificationReason = null
  if (exactReductionKg > 0) {
    if (declarationsLast30Days >= policy.maxSelfUpdatesPer30Days) verificationReason = 'repeat_update'
    if (exactReductionKg > policy.verificationAboveKg + EPS) verificationReason = 'above_threshold'
  }
  return {
    ok: true, reductionKg, verificationReason,
    requiresVerification: verificationReason !== null, effective: verificationReason === null,
  }
}

/**
 * The safety department may raise a lab quota only inside the campus permit:
 * the requisition must fit the permit, and the quota itself may not exceed what
 * the lab holds plus the room the permit still leaves.
 */
export function canApproveLabGroupIncrease(data, state, groupId, newQuotaKg) {
  const overrides = { ...(state.labGroupQuotaOverrides ?? {}), [groupId]: newQuotaKg }
  const g = evaluate(data, { ...state, labGroupQuotaOverrides: overrides }).groups[groupId]
  const campusHeadroomKg = r(g.campus.limitKg - g.campus.totalKg)
  const maxQuotaKg = r(g.lab.totalKg + Math.max(campusHeadroomKg, 0))
  const valid = Number.isFinite(newQuotaKg) && newQuotaKg > 0
  const withinPermit = g.campus.pass && g.annual.pass
  const quotaWithinPermit = valid && newQuotaKg <= maxQuotaKg + EPS
  return {
    allowed: valid && g.lab.pass && withinPermit && quotaWithinPermit,
    coversRequisition: valid && g.lab.pass,
    withinPermit,
    quotaWithinPermit,
    campusHeadroomKg,
    maxQuotaKg,
    neededKg: g.lab.totalKg,
  }
}

/** A lab quota for a newly classified material: positive, and inside its group quota in the lab. */
export function validateMaterialQuota(data, material, quotaKg) {
  const maxKg = Math.min(...material.groups.map((g) => data.labGroupQuotaKg[g]))
  if (!Number.isFinite(quotaKg) || quotaKg <= 0) return { ok: false, error: 'not_positive', maxKg }
  if (quotaKg > maxKg) return { ok: false, error: 'above_group_quota', maxKg }
  return { ok: true, maxKg }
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
