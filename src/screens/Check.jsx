import { useState } from 'react'

import * as seed from '../data/seed.js'
import { declareInventory, maxQtyThatPasses } from '../engine/rules.js'
import { allMaterials, currentData, engineState, fmt, fmtDate } from '../state.js'
import { Button, Card, Field, inputCls, Kg, LEVEL_LABEL, Origin, Pill, Scale } from '../ui.jsx'

const STATUS = {
  ok: ['ok', 'עובר'],
  not_hazardous: ['mute', 'לא חומר מסוכן'],
  over_quota: ['bad', 'חריגה ממכסת החומר'],
  needs_safety: ['warn', 'נדרש אישור בטיחות'],
  blocked: ['bad', 'חסום'],
  pending_material: ['warn', 'ממתין לסיווג בבטיחות'],
  missing_data: ['bad', 'חסר מידע'],
}
const UNIT = { L: 'ל׳', kg: 'ק״ג', box: 'קופסה' }
const ERRORS = {
  not_permitted: 'אין לך הרשאה לעדכן מלאי במעבדה הזו.',
  invalid_quantity: 'יש להזין כמות תקינה.',
  event_type_required: 'יש לבחור את סוג האירוע.',
  reason_required: 'יש לכתוב נימוק.',
}

const units = (n) => (n === 1 ? 'יחידה אחת' : `${n} יחידות`)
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
    <table className="w-full border-collapse text-[14.5px]">
      <tbody>
        {line.checks.map((c) => {
          const req = c.level === 'material_lab' ? c.breakdown.thisRequestKg : c.orderKg
          const name = c.groupId ? `${LEVEL_LABEL[c.level]}: ${seed.poisonGroups[c.groupId].name}` : LEVEL_LABEL[c.level]
          return (
            <tr key={c.level + (c.groupId ?? '')} className="border-t border-line">
              <td className="py-2 pe-3">{name}</td>
              <td className="w-[34%] py-2 pe-3">
                <Scale thin limitKg={c.limitKg} label={`${name}: ${c.totalKg} מתוך ${c.limitKg}`}
                  parts={[{ kg: c.totalKg - req, cls: 'seg-1' }, { kg: req, cls: c.pass ? 'seg-req' : 'seg-over' }]} />
              </td>
              <td className="py-2 pe-3 whitespace-nowrap"><Kg value={c.totalKg} of={c.limitKg} /></td>
              <td className="py-2 text-end">{!c.pass && c.primaryLineN && c.primaryLineN !== line.n
                  ? <Pill tone="warn">חריגה של {fmt(c.overKg)}, מטופלת בשורה {c.primaryLineN}</Pill>
                  : <Pill tone={c.pass ? 'ok' : 'bad'}>{c.pass ? 'נבדק, תקין' : `חריגה של ${fmt(c.overKg)}`}</Pill>}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Conditions({ line, result }) {
  const items = [
    ['היתר הקמפוס בתוקף', result.preconditions.find((p) => p.id === 'permit_valid').pass],
    ['המעבדה מוסמכת לחומר', line.authorization.pass],
    ['ספירה והצהרה שנתיות', result.preconditions.filter((p) => p.id !== 'permit_valid').every((p) => p.pass)],
  ]
  if (line.training) items.push([`${line.training.name}, בתוקף עד ${fmtDate(line.training.validUntil)}`, line.training.pass])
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
  const recorded = check.recordedInventoryKg
  const [actual, setActual] = useState('')
  const [eventType, setEventType] = useState('consumption')
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const policy = seed.declarationPolicy

  const submit = () => {
    const actualKg = actual === '' ? NaN : Number(actual)
    const d = declareInventory(policy, {
      permissions: seed.users.researcher.permissions, recordedKg: recorded, actualKg, reason, eventType,
      declarationsLast30Days: line.materialId in s.inventoryOverrides ? 1 : 0,
    })
    if (!d.ok) return setError(ERRORS[d.error])
    dispatch({ type: 'inventory_updated', materialId: line.materialId, recordedKg: recorded, actualKg, eventType, reason, effective: d.effective })
    return onClose()
  }

  return (
    <div className="mt-4 rounded-card border border-primary bg-primary-soft p-4">
      <h4 className="font-bold">עדכון מלאי בפועל</h4>
      <p className="mt-1 text-[14px] text-muted">העדכון נעשה בהרשאת עדכון המלאי שכבר יש לך. לפי מדיניות הארגון (ערך לדוגמה), הפחתה של עד {policy.verificationAboveKg} ק״ג נכנסת לתוקף מיד, והפחתה גדולה יותר ממתינה לאימות ואינה נספרת עד אז.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-[150px_220px_1fr]">
        <Field label="מלאי בפועל, ק״ג" hint={`רשום היום: ${fmt(recorded)} ק״ג`}>
          <input className={`${inputCls} num`} type="number" min="0" step="0.1" value={actual} onChange={(e) => setActual(e.target.value)} />
        </Field>
        <Field label="סוג האירוע">
          <select className={inputCls} value={eventType} onChange={(e) => setEventType(e.target.value)}>
            {Object.entries(policy.eventTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field label="נימוק">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="למשל: נספר היום, שני בקבוקים מלאים" />
        </Field>
      </div>
      {error && <p className="mt-2 font-semibold text-bad" role="alert">{error}</p>}
      <div className="mt-3 flex gap-2">
        <Button onClick={submit}>עדכן וחשב מחדש</Button>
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
  const rows = [
    ['מלאי במעבדה', updated ? 'עודכן היום, מתוך הדרישה הזו' : `עודכן לאחרונה ב-${fmtDate(check.inventoryUpdatedAt)}`, b.inventoryKg, 'seg-1'],
    ...check.sources.map((src) => [
      src.stage === 'open_po' ? 'הזמנת רכש פתוחה שלא סופקה' : 'דרישה בסבב אישורים',
      src.id, src.kg, src.stage === 'open_po' ? 'seg-2' : 'seg-3',
    ]),
    ['ההזמנה הזו', 'הדרישה הנוכחית', b.thisRequestKg, 'seg-over'],
  ]
  return (
    <div className="mt-4">
      <Scale limitKg={check.limitKg} label={`סה״כ ${check.totalKg} מתוך ${check.limitKg}`}
        parts={rows.map(([, , kg, cls]) => ({ kg, cls }))} />
      <table className="mt-4 w-full max-w-2xl border-collapse">
        <thead>
          <tr className="text-start text-[13.5px] text-muted">
            <th className="pb-1 text-start font-medium">מה תופס את המכסה</th>
            <th className="pb-1 text-start font-medium">מקור הנתון</th>
            <th className="pb-1 text-end font-medium">ק״ג</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, source, kg, cls]) => (
            <tr key={label + source} className="border-t border-line">
              <td className="py-2"><i className={`${cls} me-2 inline-block h-2.5 w-2.5`} />{label}</td>
              <td className="num py-2 text-muted">{source}</td>
              <td className="num py-2 text-end font-semibold">{fmt(kg)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-ink font-bold text-bad">
            <td className="py-2" colSpan={2}>סה״כ מול מכסה של {fmt(check.limitKg)} ק״ג</td>
            <td className="num py-2 text-end">{fmt(check.totalKg)}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-4 rounded-card bg-sunken p-3.5">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-muted">
          הסבר <Origin kind="engine" />
        </div>
        <p>{fmt(committed)} ק״ג מהמכסה תפוסים על ידי הזמנות ודרישות שעוד לא הגיעו. {updated ? 'המלאי כבר עודכן היום מתוך הדרישה, ועדכון נוסף ימתין לאימות לפי המדיניות.' : `המלאי הרשום לא עודכן מאז ${fmtDate(check.inventoryUpdatedAt)}.`} {passesAt >= 0 ? `אם המלאי בפועל הוא ${fmt(passesAt)} ק״ג או פחות, ההזמנה עומדת במכסה.` : 'גם בלי מלאי, ההתחייבויות הקיימות וההזמנה הזו עוברות את המכסה.'}</p>
      </div>

      {pending ? (
        <p className="mt-4 rounded-card bg-warn-soft p-3.5 font-semibold text-warn">עדכון המלאי ל-{fmt(pending.actualKg)} ק״ג נרשם וממתין לאימות של גורם מורשה. הוא עדיין לא נספר.</p>
      ) : open ? (
        <InventoryForm s={s} line={line} check={check} dispatch={dispatch} onClose={() => setOpen(false)} />
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => setOpen(true)}>המלאי בפועל שונה</Button>
          {allowed > 0 && allowed < line.qty && (
            <Button kind="secondary" onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: 'התאמה לכמות המותרת במכסת החומר', result: 'עומד במכסה' })}>
              הזמן את הכמות המותרת: {units(allowed)}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function CampusProblem({ line, check, allowed, dispatch }) {
  const group = seed.poisonGroups[check.groupId]
  const holders = seed.campusHolders[check.groupId] ?? []
  return (
    <div className="mt-4">
      <p className="rounded-card bg-bad-soft p-3.5 text-bad">
        <strong>ההזמנה חורגת מהיתר הרעלים של הקמפוס.</strong> קבוצת {group.name}: {fmt(check.usedKg)} ק״ג מוחזקים כבר, ועוד {fmt(check.orderKg)} בהזמנה הזו, סה״כ {fmt(check.totalKg)} מתוך {fmt(check.limitKg)} ק״ג שבהיתר.
      </p>
      <p className="mt-3">זו תקרה שקבע הרגולטור. מחלקת הבטיחות אינה רשאית לאשר חריגה ממנה, ולכן אין כאן מסלול של בקשת חריגה.</p>
      {holders.length > 0 && (
        <table className="mt-3 w-full max-w-md border-collapse text-[14.5px]">
          <thead><tr className="text-[13.5px] text-muted"><th className="pb-1 text-start font-medium">מי מחזיק היום בקמפוס</th><th className="pb-1 text-end font-medium">ק״ג</th></tr></thead>
          <tbody>{holders.map((h) => (
            <tr key={h.lab} className="border-t border-line"><td className="py-1.5">{h.lab}</td><td className="num py-1.5 text-end">{fmt(h.kg)}</td></tr>
          ))}</tbody>
        </table>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {allowed > 0 ? (
          <Button onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: 'התאמה לכמות המותרת בהיתר הקמפוס', result: 'עומד בהיתר' })}>
            הזמן את הכמות המותרת כרגע: {units(allowed)}
          </Button>
        ) : <span className="font-semibold">אין כרגע כמות מותרת להזמנה.</span>}
        <Button kind="secondary" onClick={() => dispatch({ type: 'remove_line', n: line.n, materialId: line.materialId })}>הסר את השורה</Button>
      </div>
    </div>
  )
}

function GroupProblem({ line, check, allowed, campus, dispatch }) {
  const group = seed.poisonGroups[check.groupId]
  return (
    <div className="mt-4">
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
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => dispatch({ type: 'goto', step: 4 })}>בקש הגדלת מכסה</Button>
        {allowed > 0 && allowed < line.qty && (
          <Button kind="secondary" onClick={() => dispatch({ type: 'set_qty', n: line.n, qty: allowed, materialId: line.materialId, reason: 'התאמה לכמות המותרת במכסת המעבדה', result: 'עומד במכסה' })}>
            הזמן את הכמות המותרת כרגע: {units(allowed)}
          </Button>
        )}
      </div>
    </div>
  )
}

function LineCard({ s, line, result, open, onToggle, dispatch }) {
  const q = seed.quote.lines.find((l) => l.n === line.n)
  const m = allMaterials[line.materialId]
  const [tone, text] = STATUS[line.status]
  const problems = line.checks.filter(mine(line))
  const allowed = problems.length ? maxQtyThatPasses(currentData(s), engineState(s), line.n) : line.qty
  const hasChecks = line.checks.length > 0
  const materialFail = problems.find((c) => c.level === 'material_lab')
  const campusFail = problems.find((c) => c.level === 'group_campus' || c.level === 'group_annual')
  const groupFail = problems.find((c) => c.level === 'group_lab')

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
        {line.sku?.status === 'request_needed' && <Pill tone="info">בקשת מק״ט תישלח</Pill>}
        {line.qty !== q.qty && <Pill tone="mute">הכמות עודכנה מ-{q.qty} ל-{line.qty}</Pill>}
        <Pill tone={tone}>{text}</Pill>
      </button>

      {open && hasChecks && (
        <div className="border-t border-line px-5 pt-4 pb-5">
          {materialFail && <MaterialProblem s={s} line={line} check={materialFail} allowed={allowed} dispatch={dispatch} />}
          {!materialFail && campusFail && <CampusProblem line={line} check={campusFail} allowed={allowed} dispatch={dispatch} />}
          {!materialFail && !campusFail && groupFail && (
            <GroupProblem line={line} check={groupFail} allowed={allowed} campus={result.groups[groupFail.groupId].campus} dispatch={dispatch} />
          )}
          {line.training && !line.training.pass && <p className="mt-4 rounded-card bg-bad-soft p-3.5 font-semibold text-bad">ההדרכה "{line.training.name}" אינה בתוקף. אי אפשר להזמין את החומר עד לחידושה.</p>}
          {!line.authorization.pass && <p className="mt-4 rounded-card bg-bad-soft p-3.5 font-semibold text-bad">המעבדה אינה מוסמכת לחומר הזה. יש לפנות למחלקת הבטיחות להסמכה.</p>}

          <h4 className={`mb-1 text-[14px] font-semibold text-muted ${problems.length ? 'mt-6' : ''}`}>ארבע רמות הבקרה</h4>
          <Levels line={line} />
          <h4 className="mt-4 mb-2 text-[14px] font-semibold text-muted">תנאים נוספים להזמנה</h4>
          <Conditions line={line} result={result} />
        </div>
      )}
      {open && line.status === 'pending_material' && (
        <p className="border-t border-line px-5 py-4">החומר אינו בקטלוג. טיוטת הרשומה שהכין ה-AI תישלח לבדיקת מחלקת הבטיחות. השורה לא נספרת ולא נשלחת ל-Oracle עד לסיווג.</p>
      )}
      {open && line.status === 'not_hazardous' && <p className="border-t border-line px-5 py-4">הפריט אינו חומר מסוכן ואינו נבדק מול מכסות.</p>}
      {open && line.status === 'missing_data' && <p className="border-t border-line px-5 py-4 text-bad">חסר נתון בקטלוג ({line.missing.join(', ')}), ולכן אי אפשר להמיר לק״ג. המערכת אינה מנחשת את הערך. יש לפנות למחלקת הבטיחות להשלמה.</p>}
    </li>
  )
}

const SELF = ['over_quota', 'blocked', 'missing_data']

/** Screen 3: every line against the four limit levels, with the reason for any block. */
export function Check({ s, result, dispatch }) {
  const firstProblem = result.lines.find((l) => !['ok', 'not_hazardous'].includes(l.status))
  const [open, setOpen] = useState(firstProblem?.n ?? null)
  const count = (statuses) => result.lines.filter((l) => statuses.includes(l.status)).length
  const selfFix = count(SELF)
  const req = s.requests
  const decisions = req ? [
    ...Object.entries(req.material).map(([id, d]) => [`סיווג ${allMaterials[id].name}`, d]),
    ...Object.entries(req.sku).map(([, d]) => [`מק״ט ל${allMaterials[d.materialId].name}`, d]),
    ...(req.exception ? [[`הגדלת מכסת ${seed.poisonGroups[req.exception.groupId].name}`, req.exception]] : []),
  ].filter(([, d]) => d.status === 'rejected' || d.status === 'returned') : []
  const waitingInventory = Object.keys(s.pendingInventory).length
  const toSafety = count(['needs_safety', 'pending_material']) +
    result.lines.filter((l) => l.status === 'ok' && l.sku.status === 'request_needed').length + waitingInventory

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold">בדיקת מכסה</h1>
          <p className="text-muted">כל שורה נבדקת מול ארבע רמות המגבלה, כולל הזמנות פתוחות ודרישות שבסבב אישורים.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone="ok">{count(['ok', 'not_hazardous'])} עוברות</Pill>
          {selfFix > 0 && <Pill tone="bad">{selfFix} דורשות טיפול שלך</Pill>}
          {toSafety > 0 && <Pill tone="warn">{toSafety} לטיפול הבטיחות</Pill>}
        </div>
      </div>

      {decisions.map(([label, d]) => (
        <p key={label} className={`rounded-card p-3.5 ${d.status === 'rejected' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn'}`} role="status">
          <strong>מחלקת הבטיחות {d.status === 'rejected' ? 'דחתה' : 'החזירה להשלמה'}: {label}.</strong> נימוק: {d.decisionReason ?? d.reason}
        </p>
      ))}

      <ul className="space-y-3">
        {result.lines.map((l) => (
          <LineCard key={l.n} s={s} line={l} result={result} dispatch={dispatch}
            open={open === l.n} onToggle={() => setOpen(open === l.n ? null : l.n)} />
        ))}
      </ul>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">
          {selfFix > 0 ? 'יש שורות שדורשות טיפול שלך לפני שאפשר להמשיך.'
            : toSafety > 0 ? 'כל מה שבסמכותך טופל. נותרו נושאים שבסמכות מחלקת הבטיחות.'
            : 'כל השורות עומדות בכל רמות הבקרה.'}
        </p>
        {toSafety > 0 || selfFix > 0
          ? <Button disabled={selfFix > 0} onClick={() => dispatch({ type: 'goto', step: 4 })}>המשך: פנייה למחלקת הבטיחות</Button>
          : <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>}
      </Card>
    </div>
  )
}
