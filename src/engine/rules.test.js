import { describe, expect, test } from 'vitest'

import * as seed from '../data/seed.js'
import { createErpClient } from './erp.js'
import {
  canApproveLabGroupIncrease, declareInventory, evaluate, finalCheck, linesFromQuote,
  maxQtyThatPasses, STATUS, toKg, validateMaterialQuota,
} from './rules.js'

const baseState = () => ({
  lines: linesFromQuote(seed.quote), date: seed.DEMO_DATE, userId: 'u-noa', confirmed: { 4: true },
})
const withQty = (state, n, qty) => ({
  ...state,
  lines: state.lines.map((l) => (l.n === n ? { ...l, qty } : l)),
})
const line = (result, n) => result.lines.find((l) => l.n === n)
const check = (l, level, groupId) =>
  l.checks.find((c) => c.level === level && (groupId ? c.groupId === groupId : true))

describe('package to kg conversion', () => {
  test('liquid: volume times density', () => {
    expect(toKg(seed.materials.ethanol, { size: 2.5, unit: 'L' }, 4)).toEqual({
      grossKg: 8, countedKg: 8,
    })
  })

  test('solution: only the counted fraction counts', () => {
    const kg = toKg(seed.materials.formaldehyde37, { size: 1, unit: 'L' }, 2)
    expect(kg.grossKg).toBeCloseTo(2.18, 6)
    expect(kg.countedKg).toBeCloseTo(0.8066, 6)
  })

  test('solid: package weight as is', () => {
    expect(toKg(seed.materials.sodiumAzide, { size: 0.1, unit: 'kg' }, 5).countedKg).toBeCloseTo(0.5, 6)
  })

  test('a new package size of a known material needs no catalog change', () => {
    expect(toKg(seed.materials.acetonitrile, { size: 4, unit: 'L' }, 2).countedKg).toBeCloseTo(6.288, 6)
  })
})

describe('material quota in the lab (the ethanol example from the brief)', () => {
  test('blocked at 55 of 50, with the full breakdown', () => {
    const c = check(line(evaluate(seed, baseState()), 1), 'material_lab')
    expect(c.pass).toBe(false)
    expect(c.breakdown).toEqual({ inventoryKg: 12, openPoKg: 20, pendingKg: 15, thisRequestKg: 8 })
    expect(c.totalKg).toBe(55)
    expect(c.limitKg).toBe(50)
    expect(c.overKg).toBe(5)
    expect(c.exceptionAllowed).toBe(true)
  })

  test('passes at 48 after declaring 5 kg actual inventory', () => {
    const state = { ...baseState(), inventoryOverrides: { ethanol: 5 } }
    const l = line(evaluate(seed, state), 1)
    expect(check(l, 'material_lab').totalKg).toBe(48)
    expect(l.status).toBe('ok')
  })
})

describe('campus permit is a hard ceiling', () => {
  test('sodium azide exceeds the campus permit and cannot be excepted', () => {
    const l = line(evaluate(seed, baseState()), 5)
    const c = check(l, 'group_campus', 'AZ')
    expect(c.pass).toBe(false)
    expect(c.totalKg).toBe(5.25)
    expect(c.overKg).toBe(0.25)
    expect(c.exceptionAllowed).toBe(false)
    expect(l.status).toBe('blocked')
  })

  test('suggests the largest quantity that still fits', () => {
    expect(maxQtyThatPasses(seed, baseState(), 5)).toBe(2)
  })

  test('two units pass exactly under the ceiling', () => {
    const l = line(evaluate(seed, withQty(baseState(), 5, 2)), 5)
    expect(check(l, 'group_campus', 'AZ').totalKg).toBe(4.95)
    expect(check(l, 'group_campus', 'AZ').pass).toBe(true)
  })
})

describe('poison group quota in the lab', () => {
  const state = () => withQty(baseState(), 5, 2)

  test('toxic group exceeds: 52.519 of 45, exception route open', () => {
    const result = evaluate(seed, state())
    const g = result.groups.TOX.lab
    expect(g.pass).toBe(false)
    expect(g.heldKg).toBe(33.5)
    expect(g.totalKg).toBe(52.519)
    expect(g.overKg).toBe(7.519)
    expect(g.exceptionAllowed).toBe(true)
  })

  test('the largest contributor is the line that needs the safety department', () => {
    const result = evaluate(seed, state())
    expect(result.groups.TOX.lab.primaryLineN).toBe(3)
    expect(line(result, 3).status).toBe('needs_safety')
    expect(line(result, 2).status).toBe('ok')
  })

  test('one bottle of DCM would fit', () => {
    expect(maxQtyThatPasses(seed, state(), 3)).toBe(1)
  })

  test('passes once the safety department raises the lab quota to 55', () => {
    const result = evaluate(seed, { ...state(), labGroupQuotaOverrides: { TOX: 55 } })
    expect(result.groups.TOX.lab.pass).toBe(true)
    expect(line(result, 3).status).toBe('ok')
  })

  test('a material in two groups is counted in both', () => {
    const result = evaluate(seed, state())
    const methanol = line(result, 2)
    expect(check(methanol, 'group_lab', 'FL')).toBeTruthy()
    expect(check(methanol, 'group_lab', 'TOX')).toBeTruthy()
  })
})

describe('annual quantity', () => {
  test('exceeding the annual limit is a hard block', () => {
    const data = {
      ...seed,
      poisonGroups: { ...seed.poisonGroups, TOX: { ...seed.poisonGroups.TOX, annualYtdKg: 2995 } },
    }
    const result = evaluate(data, withQty(baseState(), 5, 2))
    expect(result.groups.TOX.annual.pass).toBe(false)
    expect(result.groups.TOX.annual.exceptionAllowed).toBe(false)
  })
})

describe('materials outside the catalog', () => {
  test('a proposed material is held until the safety department approves it', () => {
    const result = evaluate(seed, baseState())
    expect(line(result, 7).status).toBe('pending_material')
    expect(line(result, 7).checks).toEqual([])
  })

  test('once approved it is checked and counted like any other', () => {
    const state = { ...baseState(), approvedMaterials: { thf: { quotaKg: 10 } } }
    const l = line(evaluate(seed, state), 7)
    expect(l.status).toBe('ok')
    expect(l.countedKg).toBeCloseTo(1.778, 6)
    expect(check(l, 'material_lab').limitKg).toBe(10)
  })

  test('a non hazardous item passes without checks', () => {
    expect(line(evaluate(seed, baseState()), 8).status).toBe('not_hazardous')
  })
})

describe('preconditions', () => {
  test('all pass for the demo lab', () => {
    const result = evaluate(seed, baseState())
    expect(result.preconditions.every((p) => p.pass)).toBe(true)
  })

  test('an expired permit blocks the whole requisition', () => {
    const data = { ...seed, campus: { ...seed.campus, permitValidUntil: '2026-06-30' } }
    const result = evaluate(data, baseState())
    expect(result.preconditions.find((p) => p.id === 'permit_valid').pass).toBe(false)
    expect(result.status).toBe('blocked')
  })

  test('a missing annual declaration blocks the whole requisition', () => {
    const data = { ...seed, lab: { ...seed.lab, annualDeclarationSubmitted: null } }
    expect(evaluate(data, baseState()).status).toBe('blocked')
  })

  test('an expired training blocks only the material that requires it', () => {
    const data = {
      ...seed,
      lab: { ...seed.lab, trainings: [{ ...seed.lab.trainings[0], validUntil: '2026-10-01' }] },
    }
    const result = evaluate(data, baseState())
    expect(line(result, 4).training.pass).toBe(false)
    expect(line(result, 4).status).toBe('blocked')
    expect(line(result, 2).status).toBe('ok')
  })
})

describe('requisition status', () => {
  test('as quoted it is not ready', () => {
    expect(evaluate(seed, baseState()).status).toBe('action_required')
  })

  test('ready once every line is resolved', () => {
    const state = {
      ...withQty(baseState(), 5, 2),
      inventoryOverrides: { ethanol: 5 },
      labGroupQuotaOverrides: { TOX: 55 },
      approvedMaterials: { thf: { quotaKg: 10, sku: 'CHM-10388-1000' } },
      approvedSkus: { 6: 'CHM-10044-4000' },
    }
    expect(evaluate(seed, state).status).toBe('ready')
  })
})

describe('inventory update from inside the requisition', () => {
  const policy = seed.declarationPolicy
  const input = (over = {}) => ({
    permissions: seed.users.researcher.permissions,
    recordedKg: 12, actualKg: 5, reason: 'צריכה שוטפת', eventType: 'consumption', ...over,
  })

  test('uses the permission the user already has, and refuses without it', () => {
    expect(declareInventory(policy, input({ permissions: [] }))).toMatchObject({
      ok: false, error: 'not_permitted',
    })
  })

  test('a reason is required', () => {
    expect(declareInventory(policy, input({ reason: ' ' })).error).toBe('reason_required')
  })

  test('the kind of event is required, because not every gap is consumption', () => {
    expect(declareInventory(policy, input({ eventType: undefined })).error).toBe('event_type_required')
  })

  test('a negative quantity is rejected', () => {
    expect(declareInventory(policy, input({ actualKg: -1 })).ok).toBe(false)
  })

  test('within the policy it takes effect at once', () => {
    expect(declareInventory(policy, input())).toMatchObject({
      ok: true, reductionKg: 7, requiresVerification: false, effective: true,
    })
  })

  test('above the policy threshold it waits for verification and does not count yet', () => {
    expect(declareInventory(policy, input({ recordedKg: 30 }))).toMatchObject({
      ok: true, requiresVerification: true, effective: false,
    })
  })

  test('a second update within 30 days waits for verification', () => {
    expect(declareInventory(policy, input({ declarationsLast30Days: 1 })).effective).toBe(false)
  })

  test('the organisation can require verification of every update', () => {
    const strict = { ...policy, verificationAboveKg: 0 }
    expect(declareInventory(strict, input()).effective).toBe(false)
  })
})

describe('each commitment is counted once', () => {
  const ethanolWith = (commitments) => ({
    ...seed,
    labStock: { ...seed.labStock, ethanol: { ...seed.labStock.ethanol, commitments } },
  })

  test('the breakdown names the documents behind the numbers', () => {
    const c = check(line(evaluate(seed, baseState()), 1), 'material_lab')
    expect(c.sources.map((s) => s.id)).toEqual(['PO-88231', 'REQ-5519'])
  })

  test('a requisition that became a purchase order is not counted in both stages', () => {
    const data = ethanolWith([
      { id: 'PO-88231', stage: 'open_po', kg: 20 },
      { id: 'REQ-5519', stage: 'pending', kg: 15 },
      { id: 'REQ-5519', stage: 'open_po', kg: 15 },
    ])
    const c = check(line(evaluate(data, baseState()), 1), 'material_lab')
    expect(c.breakdown).toMatchObject({ openPoKg: 35, pendingKg: 0 })
    expect(c.totalKg).toBe(55)
  })

  test('the requisition being checked is not counted against itself', () => {
    const data = ethanolWith([
      ...seed.labStock.ethanol.commitments,
      { id: 'REQ-6001', stage: 'pending', kg: 8 },
    ])
    const state = { ...baseState(), requisitionId: 'REQ-6001' }
    expect(check(line(evaluate(data, state), 1), 'material_lab').totalKg).toBe(55)
  })
})

describe('lab authorisation for a material', () => {
  test('a lab that is not authorised for the material is blocked on that line only', () => {
    const data = {
      ...seed,
      lab: { ...seed.lab, authorizedMaterials: seed.lab.authorizedMaterials.filter((m) => m !== 'dcm') },
    }
    const result = evaluate(data, baseState())
    expect(line(result, 3).authorization.pass).toBe(false)
    expect(line(result, 3).status).toBe('blocked')
    expect(line(result, 2).authorization.pass).toBe(true)
  })
})

describe('packages and ERP item numbers', () => {
  test('a known package resolves to its item number', () => {
    expect(line(evaluate(seed, baseState()), 1).sku).toEqual({ status: 'exists', code: 'CHM-10021-2500' })
  })

  test('a new package is still checked against the limits, and an item request is prepared', () => {
    const l = line(evaluate(seed, baseState()), 6)
    expect(l.status).toBe('ok')
    expect(l.sku.status).toBe('request_needed')
  })

  test('the requisition is not ready while an item number is missing', () => {
    const resolved = {
      ...withQty(baseState(), 5, 2),
      inventoryOverrides: { ethanol: 5 },
      labGroupQuotaOverrides: { TOX: 55 },
      approvedMaterials: { thf: { quotaKg: 10, sku: 'CHM-10388-1000' } },
    }
    expect(evaluate(seed, resolved).status).toBe('action_required')
    const withSku = { ...resolved, approvedSkus: { 6: 'CHM-10044-4000' } }
    expect(evaluate(seed, withSku).status).toBe('ready')
  })
})

describe('missing data is flagged, never guessed', () => {
  test('a liquid without a density cannot be converted', () => {
    const data = {
      ...seed,
      materials: { ...seed.materials, methanol: { ...seed.materials.methanol, densityKgPerL: null } },
    }
    const l = line(evaluate(data, baseState()), 2)
    expect(l.status).toBe('missing_data')
    expect(l.missing).toEqual(['densityKgPerL'])
  })
})

describe('final check before handing over to the ERP', () => {
  const resolved = () => ({
    ...withQty(baseState(), 5, 2),
    inventoryOverrides: { ethanol: 5 },
    labGroupQuotaOverrides: { TOX: 55 },
    approvedMaterials: { thf: { quotaKg: 10, sku: 'CHM-10388-1000' } },
    approvedSkus: { 6: 'CHM-10044-4000' },
  })

  test('unchanged data: clear to submit', () => {
    const before = evaluate(seed, resolved())
    expect(finalCheck(seed, resolved(), before)).toMatchObject({ canSubmit: true, changedLines: [] })
  })

  test('another requisition arrived meanwhile: stops and names the line', () => {
    const before = evaluate(seed, resolved())
    const fresh = {
      ...seed,
      labStock: {
        ...seed.labStock,
        ethanol: {
          ...seed.labStock.ethanol,
          commitments: [...seed.labStock.ethanol.commitments, { id: 'REQ-6050', stage: 'pending', kg: 4 }],
        },
      },
    }
    expect(finalCheck(fresh, resolved(), before)).toMatchObject({ canSubmit: false, changedLines: [1] })
  })
})

describe('ERP hand-over (simulated)', () => {
  const requisition = { id: 'REQ-6001', lines: [1, 2, 3] }

  test('accepted by the ERP is not the same as purchase approved', () => {
    const erp = createErpClient()
    const res = erp.submit(requisition, { idempotencyKey: 'k1' })
    expect(res).toMatchObject({ ok: true, status: STATUS.SUBMITTED_TO_ERP })
    expect(erp.statusOf(res.erpNumber)).toBe(STATUS.PENDING_ERP_APPROVAL)
  })

  test('sending twice does not create two requisitions', () => {
    const erp = createErpClient()
    const a = erp.submit(requisition, { idempotencyKey: 'k1' })
    const b = erp.submit(requisition, { idempotencyKey: 'k1' })
    expect(b.erpNumber).toBe(a.erpNumber)
    expect(erp.count()).toBe(1)
  })

  test('when the ERP is unavailable nothing is marked as sent', () => {
    const erp = createErpClient()
    erp.setAvailable(false)
    expect(erp.submit(requisition, { idempotencyKey: 'k2' })).toEqual({ ok: false, error: 'erp_unavailable' })
    expect(erp.count()).toBe(0)
  })
})

describe('exception approval by the safety department', () => {
  const state = () => withQty(baseState(), 5, 2)

  test('allowed while the campus permit has room', () => {
    const a = canApproveLabGroupIncrease(seed, state(), 'TOX', 55)
    expect(a.allowed).toBe(true)
    expect(a.campusHeadroomKg).toBe(143.381)
  })

  test('refused when the requisition would breach the campus permit', () => {
    const data = {
      ...seed,
      poisonGroups: { ...seed.poisonGroups, TOX: { ...seed.poisonGroups.TOX, campusUsedKg: 1190 } },
    }
    expect(canApproveLabGroupIncrease(data, state(), 'TOX', 55).allowed).toBe(false)
  })

  test('refused when the new quota still does not cover the requisition', () => {
    expect(canApproveLabGroupIncrease(seed, state(), 'TOX', 50).allowed).toBe(false)
  })
})

describe('limit boundaries are compared on exact sums', () => {
  const withAzideUsed = (kg) => ({
    ...seed, poisonGroups: { ...seed.poisonGroups, AZ: { ...seed.poisonGroups.AZ, campusUsedKg: kg } },
  })

  test('0.4 g over the campus permit is a block, not a pass by rounding', () => {
    const l = line(evaluate(withAzideUsed(4.8004), withQty(baseState(), 5, 2)), 5)
    const c = check(l, 'group_campus', 'AZ')
    expect(c.pass).toBe(false)
    expect(c.overKg).toBeGreaterThan(0)
    expect(c.totalKg).toBeGreaterThan(c.limitKg)
  })

  test('exactly at the limit passes', () => {
    const c = check(line(evaluate(withAzideUsed(4.8), withQty(baseState(), 5, 2)), 5), 'group_campus', 'AZ')
    expect(c.pass).toBe(true)
    expect(c.totalKg).toBe(5)
  })

  test('a sum of decimals that equals the limit is not failed by float noise', () => {
    const data = { ...seed, labGroupQuotaKg: { ...seed.labGroupQuotaKg, TOX: 52.5186 } }
    expect(evaluate(data, withQty(baseState(), 5, 2)).groups.TOX.lab.pass).toBe(true)
  })
})

describe('package units', () => {
  test('millilitres and grams are converted, not read as kg', () => {
    expect(toKg(seed.materials.ethanol, { size: 500, unit: 'mL' }, 1).countedKg).toBeCloseTo(0.4, 6)
    expect(toKg(seed.materials.sodiumAzide, { size: 100, unit: 'g' }, 5).countedKg).toBeCloseTo(0.5, 6)
  })

  test('an unknown unit is flagged as missing data', () => {
    const state = baseState()
    state.lines = state.lines.map((l) => (l.n === 1 ? { ...l, pack: { size: 1, unit: 'gal' } } : l))
    const l = line(evaluate(seed, state), 1)
    expect(l.status).toBe('missing_data')
    expect(l.missing).toEqual(['packUnit'])
  })
})

describe('an AI match that needs confirmation', () => {
  const unconfirmed = () => ({ ...baseState(), confirmed: {} })

  test('is not counted and blocks the requisition until a person confirms it', () => {
    const result = evaluate(seed, unconfirmed())
    expect(line(result, 4).status).toBe('unconfirmed')
    expect(line(result, 4).checks).toEqual([])
    expect(result.groups.TOX.lab.contributions.map((c) => c.n)).not.toContain(4)
  })

  test('cannot become ready while unconfirmed, whatever else is resolved', () => {
    const state = {
      ...withQty(unconfirmed(), 5, 2),
      inventoryOverrides: { ethanol: 5 },
      labGroupQuotaOverrides: { TOX: 55 },
      approvedMaterials: { thf: { quotaKg: 10, sku: 'CHM-10388-1000' } },
      approvedSkus: { 6: 'CHM-10044-4000' },
    }
    expect(evaluate(seed, state).status).toBe('action_required')
  })
})

describe('training belongs to the person who orders', () => {
  test('a valid training of a colleague does not cover this user', () => {
    const result = evaluate(seed, { ...baseState(), userId: 'u-other' })
    expect(line(result, 4).training.pass).toBe(false)
    expect(line(result, 4).status).toBe('blocked')
  })
})

describe('inventory update direction and reason for verification', () => {
  const policy = seed.declarationPolicy
  const input = (over = {}) => ({
    permissions: ['inventory.update'], recordedKg: 12, actualKg: 5, reason: 'x', eventType: 'consumption', ...over,
  })

  test('an increase cannot be reported as consumption', () => {
    expect(declareInventory(policy, input({ actualKg: 20 })).error).toBe('direction_mismatch')
  })

  test('material received outside procurement must be counted, and raises the inventory', () => {
    const d = declareInventory(policy, input({ actualKg: 14, eventType: 'received_external' }))
    expect(d).toMatchObject({ ok: true, reductionKg: -2, effective: true })
  })

  test('receiving material cannot lower the inventory', () => {
    expect(declareInventory(policy, input({ eventType: 'received_external' })).error).toBe('direction_mismatch')
  })

  test('says why verification is needed', () => {
    expect(declareInventory(policy, input({ recordedKg: 30 })).verificationReason).toBe('above_threshold')
    expect(declareInventory(policy, input({ declarationsLast30Days: 1 })).verificationReason).toBe('repeat_update')
    expect(declareInventory(policy, input()).verificationReason).toBe(null)
  })
})

describe('the size of a quota the safety department may set', () => {
  const state = () => withQty(baseState(), 5, 2)

  test('a lab quota larger than what the campus permit leaves is refused', () => {
    const a = canApproveLabGroupIncrease(seed, state(), 'TOX', 99999)
    expect(a.allowed).toBe(false)
    expect(a.quotaWithinPermit).toBe(false)
  })

  test('the largest quota is the lab total plus the room left in the permit', () => {
    const a = canApproveLabGroupIncrease(seed, state(), 'TOX', 55)
    expect(a.maxQuotaKg).toBe(195.9)
    expect(canApproveLabGroupIncrease(seed, state(), 'TOX', 195.9).allowed).toBe(true)
    expect(canApproveLabGroupIncrease(seed, state(), 'TOX', 196).allowed).toBe(false)
  })

  test('a new material needs a positive quota inside its group quota in the lab', () => {
    const thf = seed.proposedMaterials.thf
    expect(validateMaterialQuota(seed, thf, 10)).toMatchObject({ ok: true })
    expect(validateMaterialQuota(seed, thf, 0).ok).toBe(false)
    expect(validateMaterialQuota(seed, thf, -5).ok).toBe(false)
    expect(validateMaterialQuota(seed, thf, Number.NaN).ok).toBe(false)
    expect(validateMaterialQuota(seed, thf, 1000000)).toMatchObject({ ok: false, maxKg: 150 })
  })
})

describe('inventory of a newly classified material', () => {
  const state = () => ({
    ...baseState(),
    approvedMaterials: { thf: { quotaKg: 10, sku: 'CHM-10388-1000' } },
    inventoryOverrides: { thf: 3 },
  })

  test('is counted at the poison group level in the lab and at the campus permit', () => {
    const before = evaluate(seed, { ...state(), inventoryOverrides: {} }).groups.FL
    const after = evaluate(seed, state()).groups.FL
    expect(after.lab.totalKg).toBe(Math.round((before.lab.totalKg + 3) * 1000) / 1000)
    expect(after.campus.totalKg).toBe(Math.round((before.campus.totalKg + 3) * 1000) / 1000)
  })
})

describe('commitments are summed exactly', () => {
  test('sub-gram commitments still count against the limit', () => {
    const data = {
      ...seed,
      labStock: {
        ...seed.labStock,
        sodiumAzide: {
          quotaKg: 1, inventoryKg: 0.4,
          commitments: [
            { id: 'PO-1', stage: 'open_po', kg: 0.0004 },
            { id: 'REQ-1', stage: 'pending', kg: 0.0004 },
          ],
        },
      },
    }
    const state = baseState()
    state.lines = state.lines.map((l) => (l.n === 5 ? { ...l, qty: 6 } : l))
    expect(check(line(evaluate(data, state), 5), 'material_lab').pass).toBe(false)
  })
})

describe('what an inventory update changes at the campus permit', () => {
  test('a transfer to another lab lowers the lab, but the material is still on campus', () => {
    const base = evaluate(seed, baseState()).groups.FL
    const state = { ...baseState(), inventoryOverrides: { ethanol: 5 }, campusInventoryDelta: { ethanol: 0 } }
    const moved = evaluate(seed, state).groups.FL
    expect(moved.lab.totalKg).toBe(Math.round((base.lab.totalKg - 7) * 1000) / 1000)
    expect(moved.campus.totalKg).toBe(base.campus.totalKg)
  })

  test('consumption lowers both', () => {
    const base = evaluate(seed, baseState()).groups.FL
    const used = evaluate(seed, { ...baseState(), inventoryOverrides: { ethanol: 5 } }).groups.FL
    expect(used.campus.totalKg).toBe(Math.round((base.campus.totalKg - 7) * 1000) / 1000)
  })
})

describe('an inventory increase is the cautious direction', () => {
  const policy = seed.declarationPolicy
  const input = (over = {}) => ({
    permissions: ['inventory.update'], recordedKg: 5, actualKg: 9, reason: 'x', eventType: 'received_external', ...over,
  })

  test('it counts at once, even as a repeat update, so it can never be skipped at hand-over', () => {
    expect(declareInventory(policy, input({ declarationsLast30Days: 3 }))).toMatchObject({ ok: true, effective: true })
  })

  test('material from another lab on campus is a valid way to raise the inventory', () => {
    expect(declareInventory(policy, input({ eventType: 'received_internal' })).ok).toBe(true)
  })

  test('the verification threshold is compared on the exact reduction', () => {
    const d = declareInventory(policy, input({ recordedKg: 12, actualKg: 1.9996, eventType: 'consumption' }))
    expect(d.requiresVerification).toBe(true)
  })
})
