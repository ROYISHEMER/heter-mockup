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
export const fmtDate = (iso) => (iso ? iso.split('-').reverse().map(Number).join('.') : 'לא הוגש')

export function initialState() {
  return {
    theme: 'a',
    role: 'researcher',
    step: 1,
    uploaded: false,
    lines: linesFromQuote(seed.quote),
    confirmed: {},
    inventoryOverrides: {},
    pendingInventory: {},
    inventoryUpdates: 0,
    requests: null, // { exception, material: {thf}, sku: {6} } once sent to safety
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
  requisitionId: REQUISITION_ID,
  inventoryOverrides: s.inventoryOverrides,
  labGroupQuotaOverrides: s.labGroupQuotaOverrides,
  approvedMaterials: s.approvedMaterials,
  approvedSkus: s.approvedSkus,
})

/** Data as the ERP would return it right now (optionally with a newly arrived requisition). */
export function freshData(s) {
  if (!s.flags.concurrent) return seed
  const ethanol = seed.labStock.ethanol
  return {
    ...seed,
    labStock: {
      ...seed.labStock,
      ethanol: {
        ...ethanol,
        commitments: [...ethanol.commitments, { id: 'REQ-6050', stage: 'pending', kg: 4, date: seed.DEMO_DATE }],
      },
    },
  }
}

// The screens work on the data read at the start. After a final check finds that the
// ERP data moved, they switch to the fresh data.
export const currentData = (s) => (s.refreshed ? freshData(s) : seed)
export const evaluateState = (s) => evaluate(currentData(s), engineState(s))

function log(s, who, entry) {
  const minute = 12 + s.audit.length * 2
  const t = `${String(9 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
  return [...s.audit, { id: s.audit.length + 1, t, who, rulesVersion: RULES_VERSION, ...entry }]
}

const NOA = seed.users.researcher.name
const AVI = seed.users.safety.name
const nameOf = (id) => allMaterials[id]?.name ?? id

export function reducer(s, a) {
  switch (a.type) {
    case 'reset':
      erpClient = createErpClient()
      return { ...initialState(), theme: s.theme }
    case 'theme':
      return { ...s, theme: a.theme }
    case 'role':
      return { ...s, role: a.role }
    case 'goto':
      return { ...s, step: a.step }
    case 'flag':
      return { ...s, flags: { ...s.flags, [a.name]: a.value } }

    case 'uploaded':
      return {
        ...s, uploaded: true, step: 2,
        audit: log(s, 'LabGuard (AI)', {
          action: 'חילוץ שורות מהצעת מחיר',
          after: `${seed.quote.lines.length} שורות`,
          source: seed.quote.fileName,
          result: 'טיוטה, ממתינה לאימות משתמש',
        }),
      }

    case 'confirm_match':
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
      return {
        ...s, lines: s.lines.map((l) => (l.n === a.n ? { ...l, qty: a.qty } : l)),
        audit: log(s, NOA, {
          action: `שינוי כמות: ${nameOf(a.materialId)}`,
          before: `${before} יחידות`, after: `${a.qty} יחידות`,
          reason: a.reason, source: 'חישוב מנוע הכללים', result: a.result,
        }),
      }
    }

    case 'remove_line':
      return {
        ...s, lines: s.lines.filter((l) => l.n !== a.n),
        audit: log(s, NOA, {
          action: `הסרת שורה ${a.n}: ${nameOf(a.materialId)}`,
          before: 'בדרישה', after: 'הוסרה', source: 'החלטת המשתמשת', result: 'השורה לא תישלח',
        }),
      }

    case 'inventory_updated': {
      const entry = {
        action: `עדכון מלאי: ${nameOf(a.materialId)}`,
        before: `${fmt(a.recordedKg)} ק״ג`, after: `${fmt(a.actualKg)} ק״ג`,
        reason: `${seed.declarationPolicy.eventTypes[a.eventType]}. ${a.reason}`,
        source: 'הצהרת משתמשת, בהרשאת עדכון מלאי קיימת',
      }
      if (!a.effective) {
        return {
          ...s, inventoryUpdates: s.inventoryUpdates + 1,
          pendingInventory: { ...s.pendingInventory, [a.materialId]: a },
          audit: log(s, NOA, { ...entry, result: 'ממתין לאימות לפי מדיניות, עדיין לא נספר' }),
        }
      }
      return {
        ...s, inventoryUpdates: s.inventoryUpdates + 1,
        inventoryOverrides: { ...s.inventoryOverrides, [a.materialId]: a.actualKg },
        audit: log(s, NOA, { ...entry, result: 'נכנס לתוקף לפי מדיניות, יאומת בספירה הבאה' }),
      }
    }

    case 'send_to_safety': {
      let next = { ...s, requests: a.requests, step: 5 }
      for (const id of Object.keys(a.requests.material)) {
        next = { ...next, audit: log(next, 'LabGuard (AI)', {
          action: `טיוטת חומר חדש: ${nameOf(id)}`,
          after: 'נשלח לבדיקת הבטיחות',
          source: allMaterials[id].source, result: 'טיוטה בלבד, הסיווג ייקבע בבטיחות',
        }) }
      }
      for (const n of Object.keys(a.requests.sku)) {
        next = { ...next, audit: log(next, 'LabGuard', {
          action: `בקשת מק״ט לאריזה חדשה, שורה ${n}`,
          after: 'נשלח לאישור', source: 'קטלוג החומרים', result: 'החומר מסווג, חסר מק״ט לאריזה',
        }) }
      }
      if (a.requests.exception) {
        const e = a.requests.exception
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
      const done = { status: a.decision, reason: a.reason }
      let next = s
      const verdict = { approved: 'אושר', rejected: 'נדחה', returned: 'הוחזר להשלמה' }[a.decision]
      if (a.kind === 'material') {
        req.material = { ...req.material, [a.key]: { ...req.material[a.key], ...done, quotaKg: a.quotaKg } }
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
        req.sku = { ...req.sku, [a.key]: { ...req.sku[a.key], ...done } }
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
        const pending = { ...s.pendingInventory }
        delete pending[a.key]
        next = { ...next, pendingInventory: pending }
        if (a.decision === 'approved') {
          next = { ...next, inventoryOverrides: { ...s.inventoryOverrides, [a.key]: p.actualKg } }
        }
        next = { ...next, audit: log(next, AVI, {
          action: `אימות עדכון מלאי: ${nameOf(a.key)}`,
          before: `${fmt(p.recordedKg)} ק״ג`, after: a.decision === 'approved' ? `${fmt(p.actualKg)} ק״ג` : verdict,
          reason: a.reason, source: 'בדיקת גורם מורשה', result: verdict,
        }) }
      } else {
        const e = req.exception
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
        ...s, erp: a.erp, refreshed: s.refreshed || a.erp.error === 'changed',
        audit: log(s, 'LabGuard', {
          action: 'בדיקה חוזרת לפני העברה ל-Oracle',
          source: 'נתונים עדכניים מ-Oracle Fusion (מדומה)', result: a.result,
          after: a.erp?.erpNumber ? `${a.erp.erpNumber} (מדומה)` : undefined,
        }),
      }

    default:
      return s
  }
}
