import { describe, expect, test } from 'vitest'

import * as seed from '../data/seed.js'
import {
  canApproveLabGroupIncrease, declareInventory, evaluate, linesFromQuote, maxQtyThatPasses, toKg,
} from './rules.js'

const baseState = () => ({ lines: linesFromQuote(seed.quote), date: seed.DEMO_DATE })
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
      approvedMaterials: { thf: { quotaKg: 10 } },
    }
    expect(evaluate(seed, state).status).toBe('ready')
  })
})

describe('inventory declaration', () => {
  const policy = seed.declarationPolicy

  test('a reason is required', () => {
    expect(declareInventory(policy, { recordedKg: 12, actualKg: 5, reason: ' ' }).ok).toBe(false)
  })

  test('a 7 kg reduction is accepted without the safety department', () => {
    const d = declareInventory(policy, { recordedKg: 12, actualKg: 5, reason: 'צריכה שוטפת' })
    expect(d).toMatchObject({ ok: true, reductionKg: 7, requiresSafetyApproval: false })
  })

  test('a reduction above the threshold needs the safety department', () => {
    const d = declareInventory(policy, { recordedKg: 30, actualKg: 5, reason: 'צריכה שוטפת' })
    expect(d.requiresSafetyApproval).toBe(true)
  })

  test('a second self declaration within 30 days needs the safety department', () => {
    const d = declareInventory(policy, {
      recordedKg: 12, actualKg: 5, reason: 'צריכה שוטפת', declarationsLast30Days: 1,
    })
    expect(d.requiresSafetyApproval).toBe(true)
  })

  test('a negative quantity is rejected', () => {
    expect(declareInventory(policy, { recordedKg: 12, actualKg: -1, reason: 'x' }).ok).toBe(false)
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
