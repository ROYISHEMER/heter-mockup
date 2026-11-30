// Deterministic rule engine. No AI here: the same input always gives the same
// result, and every result carries the numbers that explain it.

const r = (x) => Math.round(x * 1000) / 1000

/** Convert an ordered package to kg: gross mass, and the mass that counts. */
export function toKg(material, pack, qty) {
  const perPack = pack.unit === 'L' ? pack.size * material.densityKgPerL : pack.size
  const grossKg = r(perPack * qty * 1e3) / 1e3
  return { grossKg, countedKg: Math.round(grossKg * material.countedFraction * 1e6) / 1e6 }
}

/** Turn the AI-matched quote lines into requisition lines for the engine. */
export function linesFromQuote(quote) {
  return quote.lines.map((l) => ({
    n: l.n,
    materialId: l.match.materialId ?? l.match.proposedId ?? null,
    hazardous: l.match.hazardous !== false,
    pack: l.pack,
    qty: l.qty,
  }))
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

/** Evaluate a requisition against every limit level and precondition. */
export function evaluate(data, state) {
  const inventoryOverrides = state.inventoryOverrides ?? {}
  const quotaOverrides = state.labGroupQuotaOverrides ?? {}
  const approved = state.approvedMaterials ?? {}

  const stockOf = (id) => {
    const s = data.labStock[id] ?? {
      quotaKg: approved[id]?.quotaKg ?? 0, inventoryKg: 0, openPoKg: 0, pendingKg: 0,
    }
    return { ...s, inventoryKg: inventoryOverrides[id] ?? s.inventoryKg }
  }

  // Resolve each line to a material and a counted quantity.
  const resolved = state.lines.map((l) => {
    if (!l.hazardous) return { ...l, kind: 'not_hazardous' }
    const known = data.materials[l.materialId]
    const proposed = data.proposedMaterials?.[l.materialId]
    if (!known && !(proposed && approved[l.materialId])) return { ...l, kind: 'pending_material' }
    const material = known ?? proposed
    return { ...l, kind: 'active', material, ...toKg(material, l.pack, l.qty) }
  })
  const active = resolved.filter((l) => l.kind === 'active')

  // Poison groups: lab quota, campus permit, annual quantity.
  const groups = {}
  for (const g of Object.values(data.poisonGroups)) {
    let heldKg = 0
    let declaredReductionKg = 0
    for (const [id, s] of Object.entries(data.labStock)) {
      const m = data.materials[id]
      if (!m?.groups.includes(g.id)) continue
      const inv = inventoryOverrides[id] ?? s.inventoryKg
      heldKg += inv + s.openPoKg + s.pendingKg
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
    if (l.kind !== 'active') {
      return { n: l.n, materialId: l.materialId, qty: l.qty, status: l.kind, checks: [] }
    }
    const s = stockOf(l.materialId)
    const thisRequestKg = r(active
      .filter((x) => x.materialId === l.materialId)
      .reduce((sum, x) => sum + x.countedKg, 0))
    const breakdown = {
      inventoryKg: s.inventoryKg, openPoKg: s.openPoKg, pendingKg: s.pendingKg, thisRequestKg,
    }
    const checks = [
      limitCheck('material_lab', s.quotaKg,
        s.inventoryKg + s.openPoKg + s.pendingKg + thisRequestKg, true, { breakdown }),
      ...l.material.groups.flatMap((g) => [groups[g].lab, groups[g].campus, groups[g].annual]),
    ]
    const training = trainingCheck(data, state, l.material)

    // A failing group check is attributed to its largest contributor.
    const mine = checks.filter((c) => !c.pass && (c.level === 'material_lab' || c.primaryLineN === l.n))
    let status = 'ok'
    if (mine.some((c) => c.level === 'group_lab')) status = 'needs_safety'
    if (mine.some((c) => c.level === 'material_lab')) status = 'over_quota'
    if (mine.some((c) => !c.exceptionAllowed) || (training && !training.pass)) status = 'blocked'

    return {
      n: l.n, materialId: l.materialId, qty: l.qty, status,
      grossKg: l.grossKg, countedKg: l.countedKg, checks, training,
    }
  })

  let status = 'action_required'
  if (pre.some((p) => !p.pass)) status = 'blocked'
  else if (lines.every((l) => l.status === 'ok' || l.status === 'not_hazardous')) status = 'ready'

  return { status, preconditions: pre, lines, groups }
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

/** Validate a researcher's declaration of the actual inventory of one material. */
export function declareInventory(policy, { recordedKg, actualKg, reason, declarationsLast30Days = 0 }) {
  if (!(actualKg >= 0)) return { ok: false, error: 'invalid_quantity' }
  if (policy.reasonRequired && !reason?.trim()) return { ok: false, error: 'reason_required' }
  const reductionKg = r(recordedKg - actualKg)
  const requiresSafetyApproval =
    reductionKg > policy.safetyApprovalAboveKg ||
    declarationsLast30Days >= policy.maxSelfDeclarationsPer30Days
  return { ok: true, reductionKg, requiresSafetyApproval }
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
