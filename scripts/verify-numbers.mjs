// Stage 1 check: recompute every number the demo script relies on, straight from
// the sample data. Replaced by the rule engine and its tests in stage 2.
import {
  labGroupQuotaKg, labStock, materials, poisonGroups, proposedMaterials, quote,
} from '../src/data/seed.js'

const r = (x) => Math.round(x * 1000) / 1000
const allMaterials = { ...materials, ...proposedMaterials }

function lineKg(line, qty = line.qty) {
  const id = line.match.materialId ?? line.match.proposedId
  const m = allMaterials[id]
  if (!m) return null
  const gross = line.pack.unit === 'L' ? qty * line.pack.size * m.densityKgPerL : qty * line.pack.size
  return { id, m, gross: r(gross), counted: r(gross * m.countedFraction) }
}

console.log('--- per line: package -> kg ---')
for (const line of quote.lines) {
  const k = lineKg(line)
  if (!k) { console.log(line.n, line.raw, '-> not hazardous'); continue }
  const s = labStock[k.id]
  const before = s ? s.inventoryKg + s.openPoKg + s.pendingKg : 0
  const quota = s ? s.quotaKg : k.m.proposedLabQuotaKg
  console.log(line.n, k.id, `gross ${k.gross} counted ${k.counted}`,
    `| material in lab: ${r(before)} + ${k.counted} = ${r(before + k.counted)} / ${quota}`,
    before + k.counted > quota ? 'EXCEEDS' : 'ok')
}

function groupTotals(overrides = {}) {
  const out = {}
  for (const g of Object.keys(poisonGroups)) {
    let held = 0
    for (const [id, s] of Object.entries(labStock)) {
      if (!allMaterials[id].groups.includes(g)) continue
      const inv = overrides.inventory?.[id] ?? s.inventoryKg
      held += inv + s.openPoKg + s.pendingKg
    }
    let order = 0
    for (const line of quote.lines) {
      const qty = overrides.qty?.[line.n] ?? line.qty
      const k = lineKg(line, qty)
      if (k && k.m.groups.includes(g)) order += k.counted
    }
    out[g] = { held: r(held), order: r(order), total: r(held + order), quota: labGroupQuotaKg[g] }
  }
  return out
}

console.log('\n--- poison group in lab, requisition as quoted ---')
console.table(groupTotals())

console.log('--- ethanol after declaring 5 kg actual inventory ---')
const e = labStock.ethanol
console.log('before:', e.inventoryKg + e.openPoKg + e.pendingKg + 8, '/ 50')
console.log('after: ', 5 + e.openPoKg + e.pendingKg + 8, '/ 50')

console.log('\n--- TOX in lab with DCM reduced to 1 and 2 bottles (azide at 2 units) ---')
console.log('1 bottle :', groupTotals({ qty: { 3: 1, 5: 2 } }).TOX)
console.log('2 bottles:', groupTotals({ qty: { 3: 2, 5: 2 } }).TOX)
console.log('4 bottles:', groupTotals({ qty: { 5: 2 } }).TOX)

console.log('\n--- campus permit ---')
const g = groupTotals()
const g2 = groupTotals({ qty: { 5: 2 } })
for (const id of Object.keys(poisonGroups)) {
  const p = poisonGroups[id]
  console.log(id, `as quoted: ${p.campusUsedKg} + ${g[id].order} = ${r(p.campusUsedKg + g[id].order)} / ${p.campusPermitKg}`,
    p.campusUsedKg + g[id].order > p.campusPermitKg ? 'EXCEEDS' : 'ok',
    `| azide at 2 units: ${r(p.campusUsedKg + g2[id].order)}`,
    `| annual: ${r(p.annualYtdKg + g2[id].order)} / ${p.annualLimitKg}`)
}
