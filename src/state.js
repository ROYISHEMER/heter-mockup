// App state for the mockup. All decisions come from the rule engine; this file
// only records what the two users did and keeps the audit log.
import * as seed from './data/seed.js'
import { createErpClient } from './engine/erp.js'
import { evaluate, linesFromQuote, RULES_VERSION } from './engine/rules.js'

export const REQUISITION_ID = 'REQ-6001'
export const allMaterials = { ...seed.materials, ...seed.proposedMaterials }

let erpClient = createErpClient()
export const erp = () => erpClient

export const fmt = (x) =>
  Number(x).toLocaleString('he-IL', { maximumFractionDigits: 3, useGrouping: true })
export const fmtDate = (iso) => (iso ? iso.split('-').reverse().map(Number).join('.') : '')
export const units = (n) => (n === 1 ? 'יחידה אחת' : `${n} יחידות`)
/** Hebrew count with the right singular or plural form. */
export const count = (n, one, many) => (n === 1 ? one : `${n} ${many}`)

export function initialState() {
  return {
    role: 'researcher',
    step: 1,
    resetKey: 0,
    upload: { stage: -1, file: null },
    uploaded: false,
    lines: linesFromQuote(seed.quote),
    confirmed: {},
    inventoryOverrides: {},
    pendingInventory: {},
    inventoryDecisions: {},
    inventoryUpdateCount: {},
    requests: { exception: null, material: {}, sku: {} },
    labGroupQuotaOverrides: {},
    approvedMaterials: {},
    approvedSkus: {},
    erp: null,
    refreshed: false,
    flags: { erpDown: false, concurrent: false },
    audit: [],
  }
}

export const engineState = (s) => ({
  lines: s.lines,
  date: seed.DEMO_DATE,
  userId: seed.users.researcher.id,
  requisitionId: REQUISITION_ID,
  confirmed: s.confirmed,
  inventoryOverrides: s.inventoryOverrides,
  labGroupQuotaOverrides: s.labGroupQuotaOverrides,
  approvedMaterials: s.approvedMaterials,
  approvedSkus: s.approvedSkus,
})

/** Data as the ERP would return it right now (optionally with a newly arrived requisition). */
export function freshData(s) {
  if (!s.flags.concurrent) return seed
  const ethanol = seed.labStock.ethanol
  const extraKg = 4
  // The new requisition takes room at the lab levels and at the campus permit alike.
  const poisonGroups = { ...seed.poisonGroups }
  for (const g of seed.materials.ethanol.groups) {
    poisonGroups[g] = { ...poisonGroups[g], campusUsedKg: poisonGroups[g].campusUsedKg + extraKg }
  }
  return {
    ...seed,
    poisonGroups,
    labStock: {
      ...seed.labStock,
      ethanol: {
        ...ethanol,
        commitments: [...ethanol.commitments, { id: 'REQ-6050', stage: 'pending', kg: extraKg, date: seed.DEMO_DATE }],
      },
    },
  }
}

// The screens work on the data read at the start. After a final check finds that the
// ERP data moved, they switch to the fresh data.
export const currentData = (s) => (s.refreshed ? freshData(s) : seed)
export const evaluateState = (s) => evaluate(currentData(s), engineState(s))

/** Lines whose AI match still waits for a person to confirm it. */
export const unconfirmedLines = (s) => s.lines.filter((l) => l.needsConfirmation && !s.confirmed[l.n])

/** Everything that went to the safety department, with its current status. */
export function safetyItems(s) {
  const r = s.requests
  return [
    ...Object.entries(r.material).map(([id, d]) => ({ ...d, kind: 'material', key: id, label: `סיווג חומר חדש: ${allMaterials[id].name}` })),
    ...Object.entries(r.sku).map(([n, d]) => ({ ...d, kind: 'sku', key: n, label: `מק״ט לאריזה חדשה: ${allMaterials[d.materialId].name}` })),
    ...(r.exception ? [{ ...r.exception, kind: 'exception', key: 'exception', label: `הגדלת מכסת ${seed.poisonGroups[r.exception.groupId].name}`, reason: r.exception.decisionReason }] : []),
    ...Object.keys(s.pendingInventory).map((id) => ({ kind: 'inventory', key: id, label: `אימות עדכון מלאי: ${allMaterials[id].name}`, status: 'pending' })),
    ...Object.entries(s.inventoryDecisions).map(([id, d]) => ({ ...d, kind: 'inventory', key: id, label: `אימות עדכון מלאי: ${allMaterials[id].name}` })),
  ]
}

function log(s, who, entry) {
  const minute = 12 + s.audit.length * 2
  const t = `${String(9 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
  const clean = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined))
  return [...s.audit, { id: s.audit.length + 1, date: fmtDate(seed.DEMO_DATE), t, who, rulesVersion: RULES_VERSION, ...clean }]
}

const NOA = seed.users.researcher.name
const AVI = seed.users.safety.name
const nameOf = (id) => allMaterials[id]?.name ?? 'כפפות ניטריל'
const VERDICT = { approved: 'אושר', rejected: 'נדחה', returned: 'הוחזר להשלמה' }

// A failed hand-over message is no longer true once the requisition changes.
const clearFailedErp = (s) => (s.erp && !s.erp.ok ? { ...s, erp: null } : s)

// A pending exception request is withdrawn when the requisition no longer needs it.
function withdrawUnneededException(s) {
  const e = s.requests.exception
  if (!e || e.status !== 'pending') return s
  if (!evaluateState(s).groups[e.groupId].lab.pass) return s
  return {
    ...s,
    requests: { ...s.requests, exception: { ...e, status: 'withdrawn' } },
    audit: log(s, 'Heter', {
      action: `ביטול בקשת הגדלת מכסה: ${seed.poisonGroups[e.groupId].name}`,
      before: 'ממתין למחלקת הבטיחות', after: 'בוטלה', source: 'חישוב מנוע הכללים',
      result: 'הדרישה עומדת במכסה הקיימת, הבקשה אינה נדרשת עוד',
    }),
  }
}

const MUTATIONS = new Set([
  'upload_stage', 'uploaded', 'confirm_match', 'set_qty', 'remove_line', 'inventory_updated',
  'send_to_safety', 'safety_decision',
])

export function reducer(s, a) {
  // Once the ERP accepted the requisition it is read-only here.
  if (s.erp?.ok && MUTATIONS.has(a.type)) return s

  switch (a.type) {
    case 'reset':
      erpClient = createErpClient()
      return { ...initialState(), resetKey: s.resetKey + 1 }
    case 'role':
      return { ...s, role: a.role }
    case 'goto':
      return { ...s, step: a.step }
    case 'flag':
      return clearFailedErp({ ...s, flags: { ...s.flags, [a.name]: a.value } })

    case 'upload_stage':
      if (s.uploaded) return s
      return { ...s, upload: { stage: a.stage, file: a.file ?? s.upload.file } }

    case 'uploaded':
      if (s.uploaded) return s
      return {
        ...s, uploaded: true, step: 2, upload: { ...s.upload, stage: -1 },
        audit: log(s, 'Heter (AI)', {
          action: 'חילוץ שורות מהצעת מחיר',
          after: `${seed.quote.lines.length} שורות`,
          source: s.upload.file?.name ?? seed.quote.fileName,
          result: 'טיוטה, ממתינה לאימות משתמש',
        }),
      }

    case 'confirm_match':
      if (s.confirmed[a.n]) return s
      return {
        ...s, confirmed: { ...s.confirmed, [a.n]: true },
        audit: log(s, NOA, {
          action: `אימות התאמה, שורה ${a.n}`,
          before: 'הוצע על ידי AI',
          after: `אומת: ${nameOf(a.materialId)}`,
          source: `שורה ${a.n} בהצעת המחיר`,
          result: 'ההתאמה אומתה על ידי המשתמשת',
        }),
      }

    case 'set_qty': {
      const before = s.lines.find((l) => l.n === a.n).qty
      return withdrawUnneededException(clearFailedErp({
        ...s, lines: s.lines.map((l) => (l.n === a.n ? { ...l, qty: a.qty } : l)),
        audit: log(s, NOA, {
          action: `שינוי כמות: ${nameOf(a.materialId)}`,
          before: units(before), after: units(a.qty),
          reason: a.reason, source: 'חישוב מנוע הכללים', result: a.result,
        }),
      }))
    }

    case 'remove_line': {
      const line = s.lines.find((l) => l.n === a.n)
      if (!line) return s
      // Open requests that exist only because of this line go with it.
      const material = { ...s.requests.material }
      const sku = { ...s.requests.sku }
      if (material[line.materialId]?.status === 'pending') delete material[line.materialId]
      if (sku[a.n]?.status === 'pending') delete sku[a.n]
      return withdrawUnneededException(clearFailedErp({
        ...s, lines: s.lines.filter((l) => l.n !== a.n),
        requests: { ...s.requests, material, sku },
        audit: log(s, NOA, {
          action: `הסרת שורה ${a.n}: ${nameOf(line.materialId)}`,
          before: units(line.qty), after: 'הוסרה מהדרישה',
          source: 'החלטת המשתמשת', result: 'השורה לא תישלח ל-Oracle',
        }),
      }))
    }

    case 'inventory_updated': {
      const entry = {
        action: `עדכון מלאי: ${nameOf(a.materialId)}`,
        before: `${fmt(a.recordedKg)} ק״ג`, after: `${fmt(a.actualKg)} ק״ג`,
        reason: `${seed.declarationPolicy.eventTypes[a.eventType]}. ${a.reason}`,
        source: 'הצהרת משתמשת, בהרשאת עדכון מלאי קיימת',
      }
      const decisions = { ...s.inventoryDecisions }
      delete decisions[a.materialId]
      const base = clearFailedErp({
        ...s, inventoryDecisions: decisions,
        inventoryUpdateCount: { ...s.inventoryUpdateCount, [a.materialId]: (s.inventoryUpdateCount[a.materialId] ?? 0) + 1 },
      })
      if (!a.effective) {
        const why = a.verificationReason === 'repeat_update' ? 'עדכון חוזר לאותו חומר' : 'הפחתה מעל הסף שבמדיניות'
        return {
          ...base,
          pendingInventory: { ...base.pendingInventory, [a.materialId]: a },
          audit: log(s, NOA, { ...entry, result: `נשלח לאימות מחלקת הבטיחות (${why}), עדיין לא נספר` }),
        }
      }
      return withdrawUnneededException({
        ...base,
        inventoryOverrides: { ...base.inventoryOverrides, [a.materialId]: a.actualKg },
        audit: log(s, NOA, { ...entry, result: 'נכנס לתוקף לפי מדיניות, יאומת בספירה הבאה' }),
      })
    }

    case 'send_to_safety': {
      const r = a.requests
      let next = {
        ...s, step: 5,
        requests: {
          exception: r.exception ?? s.requests.exception,
          material: { ...s.requests.material, ...r.material },
          sku: { ...s.requests.sku, ...r.sku },
        },
      }
      for (const id of Object.keys(r.material)) {
        next = { ...next, audit: log(next, 'Heter (AI)', {
          action: `טיוטת חומר חדש: ${nameOf(id)}`,
          after: 'נשלח לבדיקת הבטיחות',
          source: allMaterials[id].source, result: 'טיוטה בלבד, הסיווג ייקבע בבטיחות',
        }) }
      }
      for (const n of Object.keys(r.sku)) {
        next = { ...next, audit: log(next, 'Heter', {
          action: `בקשת מק״ט לאריזה חדשה, שורה ${n}`,
          after: 'נשלח לאישור', source: 'קטלוג החומרים', result: 'החומר מסווג, חסר מק״ט לאריזה',
        }) }
      }
      if (r.exception) {
        const e = r.exception
        next = { ...next, audit: log(next, NOA, {
          action: `בקשת הגדלת מכסה: ${seed.poisonGroups[e.groupId].name}`,
          before: `${fmt(e.fromKg)} ק״ג`, after: `${fmt(e.toKg)} ק״ג עד ${fmtDate(e.until)}`,
          reason: e.reason, source: 'חישוב מנוע הכללים', result: 'ממתין למחלקת הבטיחות',
        }) }
      }
      return next
    }

    case 'safety_decision': {
      const req = { ...s.requests }
      const verdict = VERDICT[a.decision]
      let next = clearFailedErp(s)
      if (a.kind === 'material') {
        if (req.material[a.key]?.status !== 'pending') return s
        req.material = { ...req.material, [a.key]: { ...req.material[a.key], status: a.decision, reason: a.reason, quotaKg: a.quotaKg } }
        next = { ...next, requests: req }
        if (a.decision === 'approved') {
          next = { ...next, approvedMaterials: { ...s.approvedMaterials, [a.key]: { quotaKg: a.quotaKg, sku: 'CHM-10388-1000' } } }
        }
        next = { ...next, audit: log(next, AVI, {
          action: `חומר חדש: ${nameOf(a.key)}`,
          before: 'טיוטת AI', after: a.decision === 'approved' ? `מסווג, מכסה ${fmt(a.quotaKg)} ק״ג` : verdict,
          reason: a.reason, source: allMaterials[a.key].source, result: verdict,
        }) }
      } else if (a.kind === 'sku') {
        if (req.sku[a.key]?.status !== 'pending') return s
        req.sku = { ...req.sku, [a.key]: { ...req.sku[a.key], status: a.decision, reason: a.reason } }
        next = { ...next, requests: req }
        if (a.decision === 'approved') {
          next = { ...next, approvedSkus: { ...s.approvedSkus, [a.key]: 'CHM-10044-4000' } }
        }
        next = { ...next, audit: log(next, AVI, {
          action: `מק״ט לאריזה חדשה, שורה ${a.key}`,
          after: a.decision === 'approved' ? 'CHM-10044-4000 (מדומה)' : verdict,
          reason: a.reason, source: 'קטלוג החומרים', result: verdict,
        }) }
      } else if (a.kind === 'inventory') {
        const p = s.pendingInventory[a.key]
        if (!p) return s
        const pending = { ...s.pendingInventory }
        delete pending[a.key]
        next = {
          ...next, pendingInventory: pending,
          inventoryDecisions: { ...s.inventoryDecisions, [a.key]: { status: a.decision, reason: a.reason, actualKg: p.actualKg } },
        }
        if (a.decision === 'approved') {
          next = { ...next, inventoryOverrides: { ...s.inventoryOverrides, [a.key]: p.actualKg } }
        }
        next = { ...next, audit: log(next, AVI, {
          action: `אימות עדכון מלאי: ${nameOf(a.key)}`,
          before: `${fmt(p.recordedKg)} ק״ג`, after: a.decision === 'approved' ? `${fmt(p.actualKg)} ק״ג` : verdict,
          reason: a.reason, source: 'בדיקת גורם מורשה', result: verdict,
        }) }
        if (a.decision === 'approved') next = withdrawUnneededException(next)
      } else {
        const e = req.exception
        if (e?.status !== 'pending') return s
        req.exception = { ...e, status: a.decision, decisionReason: a.reason }
        next = { ...next, requests: req }
        if (a.decision === 'approved') {
          next = { ...next, labGroupQuotaOverrides: { ...s.labGroupQuotaOverrides, [e.groupId]: e.toKg } }
        }
        next = { ...next, audit: log(next, AVI, {
          action: `הגדלת מכסה: ${seed.poisonGroups[e.groupId].name}`,
          before: `${fmt(e.fromKg)} ק״ג`,
          after: a.decision === 'approved' ? `${fmt(e.toKg)} ק״ג עד ${fmtDate(e.until)}` : verdict,
          reason: a.reason, source: a.source, result: verdict,
        }) }
      }
      return next
    }

    case 'final_check':
      return {
        ...s,
        erp: { ...a.erp, attempts: (s.erp && s.erp.error === a.erp.error ? s.erp.attempts : 0) + 1 },
        refreshed: s.refreshed || a.erp.error === 'changed',
        audit: log(s, 'Heter', {
          action: 'בדיקה חוזרת לפני העברה ל-Oracle',
          source: 'נתונים עדכניים מ-Oracle Fusion (מדומה)', result: a.result,
          after: a.erp.erpNumber ? `${a.erp.erpNumber} (מדומה)` : undefined,
        }),
      }

    default:
      return s
  }
}
