import { useState } from 'react'

import * as seed from '../data/seed.js'
import { declareInventory, maxQtyThatPasses } from '../engine/rules.js'
import { bucketOf, exceptionFor, sendable } from '../requests.js'
import { allMaterials, count, currentData, engineState, fmt, fmtDate, LEVEL_LABEL, safetyItems, units } from '../state.js'
import { Button, Card, Field, inputCls, Kg, Origin, Pill, Scale } from '../ui.jsx'

const STATUS = {
  ok: ['ok', 'עובר'],
  not_hazardous: ['mute', 'לא חומר מסוכן'],
  over_quota: ['bad', 'חריגה ממכסת החומר'],
  needs_safety: ['warn', 'נדרש אישור בטיחות'],
  blocked: ['bad', 'חסום'],
  pending_material: ['warn', 'ממתין לסיווג בבטיחות'],
  missing_data: ['bad', 'חסר מידע'],
  unconfirmed: ['warn', 'ממתין לאימות ההתאמה'],
}
const UNIT = { L: 'ל׳', mL: 'מ״ל', kg: 'ק״ג', g: 'גרם', box: 'קופסה' }
const ERRORS = {
  not_permitted: 'אין לך הרשאה לעדכן מלאי במעבדה הזו.',
  invalid_quantity: 'יש להזין כמות תקינה.',
  event_type_required: 'יש לבחור את סוג האירוע.',
  reason_required: 'יש לכתוב נימוק.',
  no_change: 'הכמות זהה למלאי הרשום כעת.',
  direction_mismatch: 'סוג האירוע אינו מתאים לכיוון השינוי. עלייה במלאי אפשרית רק כתיקון ספירה או כקבלת חומר שלא דרך רכש, וירידה אינה יכולה להירשם כקבלת חומר.',
}
const DECISION = { rejected: 'נדחתה', returned: 'הוחזרה להשלמה', pending: 'נשלחה וממתינה להחלטה', withdrawn: 'בוטלה' }

const mine = (line) => (c) => !c.pass && (c.level === 'material_lab' || c.primaryLineN === line.n)

function conversionText(l, m, quoteLine) {
  const pack = `${l.qty} × ${fmt(quoteLine.pack.size)} ${UNIT[quoteLine.pack.unit]}`
  if (quoteLine.pack.unit !== 'L') return `${pack} = ${fmt(l.grossKg)} ק״ג`
  const base = `${pack} × צפיפות ${m.densityKgPerL} = ${fmt(l.grossKg)} ק״ג`
  return m.countedFraction < 1
    ? `${base}, מתוכם נספרים ${Math.round(m.countedFraction * 100)}%: ${fmt(l.countedKg)} ק״ג`
    : base
}

function Levels({ line }) {
  return (
    <ul>
      {line.checks.map((c) => {
        const req = c.level === 'material_lab' ? c.breakdown.thisRequestKg : c.orderKg
        const name = c.groupId ? `${LEVEL_LABEL[c.level]}: ${seed.poisonGroups[c.groupId].name}` : LEVEL_LABEL[c.level]
        const elsewhere = !c.pass && c.primaryLineN && c.primaryLineN !== line.n
        return (
          <li key={c.level + (c.groupId ?? '')}
            className="grid items-center gap-x-4 gap-y-1 border-t border-line py-2 text-[14.5px] md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_auto_auto]">
            <span>{name}</span>
            <Scale thin limitKg={c.limitKg} label={`${name}: ${c.totalKg} מתוך ${c.limitKg}`}
              parts={[{ kg: Math.max(c.totalKg - req, 0), cls: 'seg-1' }, { kg: req, cls: c.pass ? 'seg-req' : 'seg-over' }]} />
            <span className="whitespace-nowrap"><Kg value={c.totalKg} of={c.limitKg} /></span>
            <span className="md:text-end">
              {elsewhere
                ? <Pill tone="warn">חריגה של {fmt(c.overKg)}, מטופלת בשורה {c.primaryLineN}</Pill>
                : <Pill tone={c.pass ? 'ok' : 'bad'}>{c.pass ? 'נבדק, תקין' : `חריגה של ${fmt(c.overKg)}`}</Pill>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Conditions({ line, result }) {
  const items = [
    ['היתר הקמפוס בתוקף', result.preconditions.find((p) => p.id === 'permit_valid').pass],
    ['המעבדה מוסמכת לחומר', line.authorization.pass],
    ['ספירה והצהרה שנתיות', result.preconditions.filter((p) => p.id !== 'permit_valid').every((p) => p.pass)],
  ]
  if (line.training) {
    items.push([
      line.training.validUntil
        ? `${line.training.name}, הדרכה אישית של מגיש הדרישה, בתוקף עד ${fmtDate(line.training.validUntil)}`
        : `${line.training.name}: למגיש הדרישה אין הדרכה רשומה`,
      line.training.pass,
    ])
  }
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[14px]">
      {items.map(([text, pass]) => (
        <li key={text} className="flex items-center gap-1.5">
          <span className={`inline-block h-2 w-2 rounded-full ${pass ? 'bg-ok' : 'bg-bad-strong'}`} />{text}
        </li>
      ))}
    </ul>
  )
}

function InventoryForm({ s, line, check, dispatch, onClose }) {
  // The value in force now, which may already include an earlier update.
  const current = check.breakdown.inventoryKg
  const [actual, setActual] = useState('')
  const [eventType, setEventType] = useState('consumption')
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const policy = seed.declarationPolicy
  const earlier = s.inventoryUpdateCount[line.materialId] ?? 0

  const submit = () => {
    const actualKg = actual.trim() === '' ? NaN : Number(actual)
    const d = declareInventory(policy, {
      permissions: seed.users.researcher.permissions, recordedKg: current, actualKg, reason, eventType,
      declarationsLast30Days: earlier,
    })
    if (!d.ok) return setError(ERRORS[d.error])
    dispatch({
      type: 'inventory_updated', materialId: line.materialId, recordedKg: current, actualKg, eventType, reason,
      effective: d.effective, verificationReason: d.verificationReason,
    })
    return onClose()
  }

  return (
    <div className="mt-4 rounded-card border border-primary bg-primary-soft p-4">
      <h4 className="font-bold">עדכון מלאי בפועל</h4>
      <p className="mt-1 text-[14px] text-muted">
        העדכון נעשה בהרשאת עדכון המלאי שכבר יש לך. לפי מדיניות הארגון (ערכים לדוגמה), הפחתה של עד {policy.verificationAboveKg} ק״ג נכנסת לתוקף מיד. הפחתה גדולה יותר, או הפחתה חוזרת לאותו חומר, נשלחות לאימות מחלקת הבטיחות ואינן נספרות עד אז. עלייה במלאי נספרת תמיד מיד.
        {earlier > 0 && ' לחומר הזה כבר נעשה עדכון, ולכן הפחתה נוספת תישלח לאימות.'}
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-[150px_260px_minmax(0,1fr)]">
        <Field label="מלאי בפועל, ק״ג" hint={`רשום כעת: ${fmt(current)} ק״ג`}>
          <input className={`${inputCls} num`} type="number" min="0" step="0.1" value={actual} onChange={(e) => { setActual(e.target.value); setError(null) }} />
        </Field>
        <Field label="סוג האירוע">
          <select className={inputCls} value={eventType} onChange={(e) => { setEventType(e.target.value); setError(null) }}>
            {Object.entries(policy.eventTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field label="נימוק">
          <input className={inputCls} value={reason} onChange={(e) => { setReason(e.target.value); setError(null) }} placeholder="למשל: נספר היום, שני בקבוקים מלאים" />
        </Field>
      </div>
      {error && <p className="mt-2 font-semibold text-bad" role="alert">{error}</p>}
      <div className="mt-3 flex gap-2">
        <Button onClick={submit}>עדכון וחישוב מחדש</Button>
        <Button kind="quiet" onClick={onClose}>ביטול</Button>
      </div>
    </div>
  )
}

function MaterialProblem({ s, line, check, allowed, dispatch }) {
  const [open, setOpen] = useState(false)
  const b = check.breakdown
  const committed = b.openPoKg + b.pendingKg
  const passesAt = check.limitKg - committed - b.thisRequestKg
  const pending = s.pendingInventory[line.materialId]
  const updated = line.materialId in s.inventoryOverrides
  const inventorySource = updated ? 'עודכן היום, מתוך הדרישה הזו'
    : check.inventoryUpdatedAt ? `עודכן לאחרונה ב-${fmtDate(check.inventoryUpdatedAt)}`
    : 'אין מלאי רשום לחומר'
  const rows = [
    ['מלאי במעבדה', inventorySource, b.inventoryKg, 'seg-1'],
    ...check.sources.map((src) => [
      src.stage === 'open_po' ? 'הזמנת רכש פתוחה שלא סופקה' : 'דרישה בסבב אישורים',
      src.id, src.kg, src.stage === 'open_po' ? 'seg-2' : 'seg-3',
    ]),
    ['ההזמנה הזו', 'הדרישה הנוכחית', b.thisRequestKg, 'seg-over'],
  ]
  const inventoryNote = updated ? 'המלאי כבר עודכן היום מתוך הדרישה.'
    : check.inventoryUpdatedAt ? `המלאי הרשום לא עודכן מאז ${fmtDate(check.inventoryUpdatedAt)}.`
    : 'לחומר הזה אין עדיין מלאי רשום במעבדה.'
  return (
    <div className="mt-1">
      <Scale limitKg={check.limitKg} label={`סה״כ ${check.totalKg} מתוך ${check.limitKg}`}
        parts={rows.map(([, , kg, cls]) => ({ kg, cls }))} />
      <div className="overflow-x-auto">
        <table className="mt-4 w-full max-w-2xl border-collapse">
          <thead>
            <tr className="text-[13.5px] text-muted">
              <th className="pb-1 text-start font-medium">מה תופס את המכסה</th>
              <th className="pb-1 text-start font-medium">מקור הנתון</th>
              <th className="pb-1 text-end font-medium">ק״ג</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, source, kg, cls]) => (
              <tr key={label + source} className="border-t border-line">
                <td className="py-2 pe-3"><i className={`${cls} me-2 inline-block h-2.5 w-2.5`} />{label}</td>
                <td className="num py-2 pe-3 text-muted">{source}</td>
                <td className="num py-2 text-end font-semibold">{fmt(kg)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-ink font-bold text-bad">
              <td className="py-2" colSpan={2}>סה״כ מול מכסה של {fmt(check.limitKg)} ק״ג</td>
              <td className="num py-2 text-end">{fmt(check.totalKg)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-card bg-sunken p-3.5">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-muted">
          הסבר <Origin kind="engine" />
        </div>
        <p>
          {committed > 0 ? `${fmt(committed)} ק״ג מהמכסה תפוסים על ידי הזמנות ודרישות שעוד לא הגיעו. ` : ''}
          {inventoryNote}{' '}
          {passesAt >= 0
            ? `אם המלאי בפועל הוא ${fmt(passesAt)} ק״ג או פחות, ההזמנה עומדת במכסה.`
            : committed > 0 ? 'גם בלי מלאי, הכמות שבהזמנה וההתחייבויות הקיימות עוברות את המכסה.'
            : 'הכמות שבהזמנה לבדה עוברת את המכסה שנקבעה לחומר.'}
        </p>
      </div>

      {pending ? (
        <p className="mt-4 rounded-card bg-warn-soft p-3.5 font-semibold text-warn">
          עדכון המלאי ל-{fmt(pending.actualKg)} ק״ג נשלח לאימות מחלקת הבטיחות. הוא עדיין לא נספר, והשורה ממתינה להחלטה.
        </p>
      ) : open ? (
        <InventoryForm s={s} line={line} check={check} dispatch={dispatch} onClose={() => setOpen(false)} />
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {passesAt >= 0 && <Button onClick={() => setOpen(true)}>המלאי בפועל שונה</Button>}
          {allowed > 0 && allowed < line.qty && (
            <Button kind="secondary" onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: 'התאמה לכמות המותרת במכסת החומר', result: 'עומד במכסה' })}>
              הזמנת הכמות המותרת: {units(allowed)}
            </Button>
          )}
        </div>
      )}
      {allowed === 0 && !pending && (
        <p className="mt-3 text-muted">
          {passesAt >= 0 ? 'אין כרגע כמות שעומדת במכסה. אפשר לעדכן את המלאי בפועל, או להסיר את השורה.' : 'אין כמות שעומדת במכסה שנקבעה לחומר. אפשר להסיר את השורה מהדרישה.'}
        </p>
      )}
      <p className="mt-3 text-[13.5px] text-muted">בקשה להגדלת מכסה של חומר בודד אינה חלק מהגרסה הזו. בגרסה הראשונה אפשר לבקש מכאן הגדלה של מכסת קבוצת רעל בלבד.</p>
    </div>
  )
}

function HardProblem({ line, check, allowed, dispatch }) {
  const group = seed.poisonGroups[check.groupId]
  const annual = check.level === 'group_annual'
  const holders = annual ? [] : seed.campusHolders[check.groupId] ?? []
  return (
    <div className="mt-1">
      <p className="rounded-card bg-bad-soft p-3.5 text-bad">
        {annual ? (
          <><strong>ההזמנה חורגת מהכמות השנתית שבהיתר.</strong> קבוצת {group.name}: {fmt(check.ytdKg)} ק״ג נרכשו השנה, ועוד {fmt(check.orderKg)} בהזמנה הזו, סה״כ {fmt(check.totalKg)} מתוך {fmt(check.limitKg)} ק״ג.</>
        ) : (
          <><strong>ההזמנה חורגת מהיתר הרעלים של הקמפוס.</strong> קבוצת {group.name}: {fmt(check.usedKg)} ק״ג מוחזקים כבר, ועוד {fmt(check.orderKg)} בהזמנה הזו, סה״כ {fmt(check.totalKg)} מתוך {fmt(check.limitKg)} ק״ג שבהיתר.</>
        )}
      </p>
      <p className="mt-3">זו תקרה שקבע הרגולטור. מחלקת הבטיחות אינה רשאית לאשר חריגה ממנה, ולכן אין כאן מסלול של בקשת חריגה.</p>
      {holders.length > 0 && (
        <table className="mt-3 w-full max-w-md border-collapse text-[14.5px]">
          <thead><tr className="text-[13.5px] text-muted"><th className="pb-1 text-start font-medium">מי החזיק בקמפוס בתחילת הדרישה, לפי Oracle</th><th className="pb-1 text-end font-medium">ק״ג</th></tr></thead>
          <tbody>{holders.map((h) => (
            <tr key={h.lab} className="border-t border-line"><td className="py-1.5">{h.lab}</td><td className="num py-1.5 text-end">{fmt(h.kg)}</td></tr>
          ))}</tbody>
        </table>
      )}
      <div className="mt-4">
        {allowed > 0 ? (
          <Button onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: annual ? 'התאמה לכמות השנתית המותרת' : 'התאמה לכמות המותרת בהיתר הקמפוס', result: 'עומד בהיתר' })}>
            הזמנת הכמות המותרת כרגע: {units(allowed)}
          </Button>
        ) : <span className="font-semibold">אין כרגע כמות מותרת להזמנה.</span>}
      </div>
    </div>
  )
}

function GroupProblem({ s, line, check, allowed, campus, dispatch }) {
  const group = seed.poisonGroups[check.groupId]
  const e = s.requests.exception
  const requested = e?.groupId === check.groupId ? e.status : null
  const otherPending = e && e.groupId !== check.groupId && e.status === 'pending'
  const tooSmall = requested === 'pending' && e.toKg < check.totalKg
  return (
    <div className="mt-1">
      <p className="rounded-card bg-warn-soft p-3.5 text-warn">
        <strong>הדרישה חורגת ממכסת {group.name} של המעבדה</strong> ב-{fmt(check.overKg)} ק״ג. השורה הזו היא התורמת הגדולה ביותר.
      </p>
      <table className="mt-3 w-full max-w-xl border-collapse text-[14.5px]">
        <tbody>
          <tr className="border-t border-line"><td className="py-1.5">מוחזק כבר במעבדה (מלאי, הזמנות ודרישות)</td><td className="num py-1.5 text-end font-semibold">{fmt(check.heldKg)}</td></tr>
          {check.contributions.map((c) => (
            <tr key={c.n} className="border-t border-line">
              <td className="py-1.5">{allMaterials[c.materialId].name} בדרישה הזו{c.n === line.n ? ' (השורה הזו)' : ''}</td>
              <td className="num py-1.5 text-end font-semibold">{fmt(c.kg)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-ink font-bold"><td className="py-1.5">סה״כ מול מכסה של {fmt(check.limitKg)} ק״ג</td><td className="num py-1.5 text-end">{fmt(check.totalKg)}</td></tr>
        </tbody>
      </table>
      <p className="mt-3">מכסת מעבדה היא הקצאה פנימית, ומחלקת הבטיחות רשאית להגדיל אותה כל עוד נשאר מקום בהיתר הקמפוס. כרגע בהיתר: <span className="num">{fmt(campus.totalKg)} מתוך {fmt(campus.limitKg)} ק״ג</span>.</p>
      {requested === 'pending' && <p className="mt-3 rounded-card bg-sunken p-3.5 font-semibold">בקשת הגדלת המכסה נשלחה וממתינה להחלטת מחלקת הבטיחות.{tooSmall ? ` שימו לב: המכסה שהתבקשה (${fmt(e.toKg)} ק״ג) כבר אינה מכסה את הדרישה (${fmt(check.totalKg)} ק״ג), ולכן לא תוכל להיות מאושרת כפי שהיא.` : ''}</p>}
      {otherPending && <p className="mt-3 rounded-card bg-sunken p-3.5 font-semibold">בקשת הגדלה למכסת {seed.poisonGroups[e.groupId].name} ממתינה כרגע להחלטה. אפשר לבקש הגדלה נוספת אחרי שתתקבל.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {requested !== 'pending' && !otherPending && (
          <Button onClick={() => dispatch({ type: 'goto', step: 4, group: check.groupId })}>{requested && requested !== 'withdrawn' && requested !== 'approved' ? 'בקשה חוזרת להגדלת מכסה' : 'בקשת הגדלת מכסה'}</Button>
        )}
        {allowed > 0 && allowed < line.qty && (
          <Button kind="secondary" onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: 'התאמה לכמות המותרת במכסת המעבדה', result: 'עומד במכסה' })}>
            הזמנת הכמות המותרת כרגע: {units(allowed)}
          </Button>
        )}
      </div>
    </div>
  )
}

/** How a request for this line stands with the safety department. */
function RequestState({ what, request }) {
  const status = request?.status
  if (!status) return <p>{what} תישלח למחלקת הבטיחות יחד עם הפנייה. השורה לא תישלח ל-Oracle עד להחלטה.</p>
  if (status === 'approved') return null
  return (
    <p className={status === 'pending' || status === 'withdrawn' ? '' : 'rounded-card bg-bad-soft p-3.5 text-bad'}>
      <strong>{what} {DECISION[status]}.</strong>
      {request.reason ? ` נימוק: ${request.reason}.` : ''}
      {status === 'rejected' && ' כדי להגיש את שאר הדרישה אפשר להסיר את השורה.'}
      {status === 'returned' && ' אפשר לשלוח שוב את הפנייה, או להסיר את השורה.'}
      {status === 'withdrawn' && ' זה קרה כשהשורה הוסרה מהדרישה. עכשיו שהשורה חזרה, הפנייה תישלח שוב יחד עם הפנייה למחלקת הבטיחות.'}
      {status === 'pending' && ' השורה לא תישלח ל-Oracle עד להחלטה.'}
    </p>
  )
}

function LineCard({ s, line, result, open, onToggle, dispatch }) {
  const q = seed.quote.lines.find((l) => l.n === line.n)
  const m = allMaterials[line.materialId]
  const materialRequest = s.requests.material[line.materialId]?.status
  const refused = { rejected: 'נדחה', returned: 'הוחזר להשלמה' }
  let [tone, text] = STATUS[line.status]
  if (line.status === 'pending_material' && refused[materialRequest]) {
    [tone, text] = [materialRequest === 'rejected' ? 'bad' : 'warn', `הסיווג ${refused[materialRequest]}`]
  } else if (line.status === 'pending_material' && !materialRequest) {
    text = 'נדרש סיווג בבטיחות'
  } else if (line.status === 'needs_safety' && refused[exceptionFor(s, line)?.status]) {
    const st = exceptionFor(s, line).status
    ;[tone, text] = [st === 'rejected' ? 'bad' : 'warn', `בקשת ההגדלה ${st === 'rejected' ? 'נדחתה' : 'הוחזרה להשלמה'}`]
  } else if (line.status === 'needs_safety' && exceptionFor(s, line)?.status === 'pending') {
    text = 'ממתין להחלטת הבטיחות'
  } else if (line.status === 'over_quota' && s.pendingInventory[line.materialId]) {
    [tone, text] = ['warn', 'ממתין לאימות מלאי בבטיחות']
  }
  const SKU_PILL = {
    rejected: ['bad', 'בקשת המק״ט נדחתה'], returned: ['warn', 'בקשת המק״ט הוחזרה להשלמה'], pending: ['info', 'ממתין למק״ט'],
  }
  const problems = line.checks.filter(mine(line))
  const allowed = problems.length ? maxQtyThatPasses(currentData(s), engineState(s), line.n) : line.qty
  const hasChecks = line.checks.length > 0
  const materialFail = problems.find((c) => c.level === 'material_lab')
  const hardFail = problems.find((c) => c.level === 'group_campus' || c.level === 'group_annual')
  const groupFail = problems.find((c) => c.level === 'group_lab')
  const skuNeeded = line.sku?.status === 'request_needed'
  const skuRequest = s.requests.sku[line.n]
  const resolved = line.status === 'not_hazardous' || (line.status === 'ok' && !skuNeeded)
  const groups = m ? m.groups.length : 0
  const locked = Boolean(s.erp?.ok)
  const [invOpen, setInvOpen] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // On a line whose material quota passes, the inventory can still be corrected.
  const passingMaterial = line.checks.find((c) => c.level === 'material_lab' && c.pass)

  return (
    <li className="card overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-start hover:bg-sunken">
        <span className="num w-4 text-muted">{line.n}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16.5px] font-bold">{m?.name ?? 'כפפות ניטריל, קופסה של 100'}</span>
          <span className="num block text-[14px] text-muted">
            {hasChecks ? conversionText(line, m, q) : `${line.qty} × ${fmt(q.pack.size)} ${UNIT[q.pack.unit]}`}
          </span>
        </span>
        {skuNeeded && <Pill tone={SKU_PILL[skuRequest?.status]?.[0] ?? 'info'}>{SKU_PILL[skuRequest?.status]?.[1] ?? 'נדרש מק״ט לאריזה'}</Pill>}
        {line.qty !== q.qty && <Pill tone="mute">הכמות עודכנה מ-{q.qty} ל-{line.qty}</Pill>}
        <Pill tone={tone}>{text}</Pill>
      </button>

      {open && (
        <div className="space-y-4 border-t border-line px-5 pt-4 pb-5">
          {materialFail && <MaterialProblem s={s} line={line} check={materialFail} allowed={allowed} dispatch={dispatch} />}
          {!materialFail && hardFail && <HardProblem line={line} check={hardFail} allowed={allowed} dispatch={dispatch} />}
          {!hardFail && groupFail && (
            <GroupProblem s={s} line={line} check={groupFail} allowed={allowed} campus={result.groups[groupFail.groupId].campus} dispatch={dispatch} />
          )}
          {line.training && !line.training.pass && <p className="rounded-card bg-bad-soft p-3.5 font-semibold text-bad">ההדרכה "{line.training.name}" של מגיש הדרישה אינה בתוקף. אי אפשר להזמין את החומר עד לחידושה.</p>}
          {line.authorization && !line.authorization.pass && <p className="rounded-card bg-bad-soft p-3.5 font-semibold text-bad">המעבדה אינה מוסמכת לחומר הזה. יש לפנות למחלקת הבטיחות להסמכה.</p>}

          {line.status === 'pending_material' && (
            <RequestState what="טיוטת רשומת החומר שהכין ה-AI" request={s.requests.material[line.materialId]} />
          )}
          {line.status === 'ok' && skuNeeded && (
            <>
              <p>לאריזה הזו אין מק״ט ב-Oracle. הבדיקה מול המכסות כבר נעשתה, כי היא רצה על החומר ועל הכמות בק״ג.</p>
              <RequestState what="בקשת המק״ט" request={skuRequest} />
            </>
          )}
          {line.status === 'unconfirmed' && (
            <div className="flex flex-wrap items-center gap-3">
              <p>ה-AI לא היה בטוח בהתאמה של השורה הזו. היא אינה נספרת ואינה נשלחת עד לאימות.</p>
              <Button kind="secondary" onClick={() => dispatch({ type: 'goto', step: 2 })}>לאימות השורה</Button>
            </div>
          )}
          {line.status === 'not_hazardous' && <p>הפריט אינו חומר מסוכן ואינו נבדק מול מכסות.</p>}
          {line.status === 'missing_data' && <p className="text-bad">חסר נתון בקטלוג ({line.missing.join(', ')}), ולכן אי אפשר להמיר לק״ג. המערכת אינה מנחשת את הערך. יש לפנות למחלקת הבטיחות להשלמה.</p>}

          {hasChecks && (
            <div>
              <h4 className="mb-1 text-[14px] font-semibold text-muted">
                רמות הבקרה{groups > 1 ? `. החומר שייך ל-${groups} קבוצות רעל, ולכן רמות הקבוצה נבדקות לכל אחת מהן` : ''}
              </h4>
              <Levels line={line} />
              <h4 className="mt-4 mb-2 text-[14px] font-semibold text-muted">תנאים נוספים להזמנה</h4>
              <Conditions line={line} result={result} />
            </div>
          )}

          {!locked && passingMaterial && (
            invOpen
              ? <InventoryForm s={s} line={line} check={passingMaterial} dispatch={dispatch} onClose={() => setInvOpen(false)} />
              : s.pendingInventory[line.materialId]
                ? <p className="rounded-card bg-warn-soft p-3.5 font-semibold text-warn">עדכון המלאי ל-{fmt(s.pendingInventory[line.materialId].actualKg)} ק״ג נשלח לאימות מחלקת הבטיחות, ועדיין לא נספר.</p>
                : <Button kind="quiet" className="!px-2" onClick={() => setInvOpen(true)}>עדכון מלאי בפועל, כולל חומר שהתקבל שלא דרך רכש</Button>
          )}
          {!locked && (!resolved || line.qty !== q.qty) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              {line.qty !== q.qty && (
                <Button kind="quiet" className="!px-2" onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: q.qty, materialId: line.materialId, reason: 'שחזור הכמות מהצעת המחיר', result: 'נבדק מחדש' })}>
                  שחזור הכמות מהצעת המחיר: {units(q.qty)}
                </Button>
              )}
              {!resolved && (confirmRemove ? (
                <>
                  <span className="font-semibold">להסיר את השורה מהדרישה?</span>
                  <Button kind="danger" className="!py-1" onClick={() => dispatch({ type: 'remove_line', n: line.n })}>כן, הסרה</Button>
                  <Button kind="quiet" className="!py-1" onClick={() => setConfirmRemove(false)}>ביטול</Button>
                  <span className="text-[13.5px] text-muted">אפשר להחזיר אותה אחר כך ממסך אימות השורות.</span>
                </>
              ) : (
                <Button kind="quiet" className="!px-2 text-bad hover:!bg-bad-soft" onClick={() => setConfirmRemove(true)}>הסרת השורה מהדרישה</Button>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** Screen 3: every line against the limit levels, with the reason for any block. */
export function Check({ s, result, dispatch }) {
  const firstProblem = result.lines.find((l) => !['ok', 'not_hazardous'].includes(l.status))
  const [open, setOpen] = useState(firstProblem?.n ?? null)
  const buckets = { pass: 0, yours: 0, safety: 0 }
  for (const l of result.lines) buckets[bucketOf(s, l)] += 1
  const out = sendable(s, result)
  // A refusal is shown only while the thing it refers to is still in the requisition.
  const stillOpen = (i) => {
    if (i.kind === 'material') return result.lines.some((l) => l.materialId === i.key && l.status === 'pending_material')
    if (i.kind === 'sku') return result.lines.some((l) => String(l.n) === String(i.key) && l.sku?.status === 'request_needed')
    if (i.kind === 'exception') return i.key === 'exception' && !result.groups[i.groupId].lab.pass
    return result.lines.some((l) => l.materialId === i.key)
  }
  const decisions = safetyItems(s).filter((i) => (i.status === 'rejected' || i.status === 'returned') && stillOpen(i))
  const ready = result.status === 'ready'

  let note = 'יש שורות שדורשות טיפול שלך לפני שאפשר לשלוח.'
  let action = <Button disabled>המשך לשליחה</Button>
  if (ready) {
    note = 'כל השורות עומדות בכל רמות הבקרה.'
    action = <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>
  } else if (out.hasNew) {
    note = out.returned === 1 ? 'מחלקת הבטיחות החזירה פנייה אחת להשלמה. אפשר להשלים ולשלוח אותה שוב, או להסיר את השורה.'
      : out.returned ? 'יש פניות שמחלקת הבטיחות החזירה להשלמה. אפשר להשלים ולשלוח אותן שוב, או להסיר את השורות.'
      : buckets.yours > 0 ? 'אפשר לפנות למחלקת הבטיחות כבר עכשיו. לשליחה ל-Oracle צריך לטפל גם בשורות שבסמכותך.'
      : 'כל מה שבסמכותך טופל. נותרו נושאים שבסמכות מחלקת הבטיחות.'
    action = <Button onClick={() => dispatch({ type: 'goto', step: 4 })}>המשך: פנייה למחלקת הבטיחות</Button>
  } else if (out.blocking) {
    note = buckets.yours > 0
      ? 'יש פניות שממתינות למחלקת הבטיחות, ויש שורות שדורשות טיפול שלך.'
      : 'הדרישה ממתינה להחלטת מחלקת הבטיחות.'
    action = <Button onClick={() => dispatch({ type: 'goto', step: 5 })}>לסטטוס הפניות</Button>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold">בדיקת מכסה</h1>
          <p className="text-muted">כל שורה נבדקת מול כל רמות המגבלה, כולל הזמנות פתוחות ודרישות שבסבב אישורים.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone="ok">{count(buckets.pass, 'שורה אחת עוברת', 'שורות עוברות')}</Pill>
          {buckets.yours > 0 && <Pill tone="bad">{count(buckets.yours, 'שורה אחת בטיפולך', 'שורות בטיפולך')}</Pill>}
          {buckets.safety > 0 && <Pill tone="warn">{count(buckets.safety, 'שורה אחת בטיפול הבטיחות', 'שורות בטיפול הבטיחות')}</Pill>}
        </div>
      </div>

      {decisions.map((d) => (
        <p key={d.kind + d.key} className={`rounded-card p-3.5 ${d.status === 'rejected' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn'}`} role="status">
          <strong>מחלקת הבטיחות {d.status === 'rejected' ? 'דחתה' : 'החזירה להשלמה'}: {d.label}.</strong> נימוק: {d.reason}{d.kind === 'inventory' ? `. עדכון המלאי ל-${fmt(d.actualKg)} ק״ג לא נכנס לתוקף.` : ''}
        </p>
      ))}

      <ul className="space-y-3">
        {result.lines.map((l) => (
          <LineCard key={l.n} s={s} line={l} result={result} dispatch={dispatch}
            open={open === l.n} onToggle={() => setOpen(open === l.n ? null : l.n)} />
        ))}
      </ul>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">{s.erp?.ok ? 'הדרישה כבר נקלטה ב-Oracle ואינה ניתנת לשינוי כאן.' : note}</p>
        {s.erp?.ok ? <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>לשליחה ותיעוד</Button> : action}
      </Card>
    </div>
  )
}
