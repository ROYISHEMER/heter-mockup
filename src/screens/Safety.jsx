import { useState } from 'react'

import * as seed from '../data/seed.js'
import { canApproveLabGroupIncrease } from '../engine/rules.js'
import { allMaterials, currentData, engineState, fmt, fmtDate } from '../state.js'
import { Button, Card, Field, inputCls, Origin, Pill } from '../ui.jsx'

const SAMPLE_REASON = 'סדרת מיצויים של שלושה חודשים במסגרת מענק מחקר. הכמות נדרשת מראש כדי לשמור על אצווה אחידה של הממס.'

function outstanding(s, result) {
  const failing = Object.values(result.groups).map((g) => g.lab).find((c) => !c.pass)
  return {
    failing,
    materials: result.lines.filter((l) => l.status === 'pending_material'),
    skus: result.lines.filter((l) => l.status === 'ok' && l.sku.status === 'request_needed'),
    inventory: Object.keys(s.pendingInventory),
  }
}

/** Screen 4: one structured request to the safety department instead of an email. */
export function Request({ s, result, dispatch }) {
  const o = outstanding(s, result)
  const [toKg, setToKg] = useState(o.failing ? Math.ceil(o.failing.totalKg / 5) * 5 : 0)
  const [until, setUntil] = useState('2027-02-28')
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const campus = o.failing && result.groups[o.failing.groupId].campus
  const group = o.failing && seed.poisonGroups[o.failing.groupId]
  const nothing = !o.failing && !o.materials.length && !o.skus.length && !o.inventory.length

  if (nothing) {
    return (
      <Card>
        <h1 className="text-[22px] font-bold">אין נושאים פתוחים למחלקת הבטיחות</h1>
        <p className="mt-1 text-muted">כל השורות עומדות בכל רמות הבקרה, ואין פריטים שממתינים לסיווג או למק״ט.</p>
        <Button className="mt-4" onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>
      </Card>
    )
  }

  const send = () => {
    if (o.failing && !reason.trim()) return setError('יש לכתוב נימוק לבקשה.')
    if (o.failing && !(toKg >= o.failing.totalKg)) return setError(`המכסה המבוקשת צריכה לכסות את הדרישה: לפחות ${fmt(o.failing.totalKg)} ק״ג.`)
    return dispatch({
      type: 'send_to_safety',
      requests: {
        exception: o.failing
          ? { groupId: o.failing.groupId, fromKg: o.failing.limitKg, toKg: Number(toKg), until, reason, status: 'pending' }
          : null,
        material: Object.fromEntries(o.materials.map((l) => [l.materialId, { n: l.n, status: 'pending' }])),
        sku: Object.fromEntries(o.skus.map((l) => [l.n, { materialId: l.materialId, status: 'pending' }])),
      },
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
      <Card>
        <h1 className="text-[22px] font-bold">פנייה למחלקת הבטיחות</h1>
        <p className="mt-1 text-muted">פנייה אחת מובנית, עם כל הנתונים שהבטיחות צריכה כדי להחליט.</p>

        {o.failing && (
          <div className="mt-5">
            <h2 className="text-[17px] font-bold">בקשה להגדלת מכסת {group.name} במעבדה</h2>
            <p className="mt-1 text-muted">הדרישה מגיעה ל-{fmt(o.failing.totalKg)} ק״ג מול מכסה של {fmt(o.failing.limitKg)} ק״ג.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="מכסה מבוקשת, ק״ג" hint={`מכסה נוכחית: ${fmt(o.failing.limitKg)} ק״ג`}>
                <input className={`${inputCls} num`} type="number" value={toKg} onChange={(e) => setToKg(e.target.value)} />
              </Field>
              <Field label="בתוקף עד" hint="הגדלה זמנית, לא שינוי קבוע">
                <input className={`${inputCls} num`} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="נימוק">
                <textarea className={inputCls} rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setError(null) }} placeholder="למה נדרשת הכמות, ולכמה זמן" />
              </Field>
              <button type="button" className="mt-1 text-[13.5px] text-primary underline" onClick={() => { setReason(SAMPLE_REASON); setError(null) }}>מלא נימוק לדוגמה</button>
            </div>
          </div>
        )}

        {(o.materials.length > 0 || o.skus.length > 0 || o.inventory.length > 0) && (
          <div className="mt-6">
            <h2 className="text-[17px] font-bold">נשלח יחד עם הפנייה</h2>
            <ul className="mt-2 space-y-2">
              {o.materials.map((l) => (
                <li key={l.n} className="flex flex-wrap items-center gap-2"><Pill tone="warn">חומר חדש</Pill>{allMaterials[l.materialId].name}: טיוטת רשומה לסיווג <Origin kind="ai" /></li>
              ))}
              {o.skus.map((l) => (
                <li key={l.n} className="flex flex-wrap items-center gap-2"><Pill tone="info">מק״ט</Pill>{allMaterials[l.materialId].name}: אריזה חדשה של חומר מסווג</li>
              ))}
              {o.inventory.map((id) => (
                <li key={id} className="flex flex-wrap items-center gap-2"><Pill tone="warn">אימות מלאי</Pill>{allMaterials[id].name}: עדכון מלאי שממתין לאימות</li>
              ))}
            </ul>
          </div>
        )}

        {error && <p className="mt-4 font-semibold text-bad" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={send}>שלח למחלקת הבטיחות</Button>
          <Button kind="quiet" onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</Button>
        </div>
        <p className="mt-3 text-[13.5px] text-muted">הדרישה כולה ממתינה להחלטה. האם אפשר להגיש את השורות שעברו בנפרד היא שאלה פתוחה ללקוח.</p>
      </Card>

      {o.failing && (
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-bold">סיכום לבטיחות</h2><Origin kind="ai" />
          </div>
          <dl className="mt-3 space-y-2.5">
            <div><dt className="text-[13.5px] text-muted">מה מבוקש</dt><dd>הגדלת מכסת {group.name} ב{seed.lab.name.split(' · ')[0]} מ-{fmt(o.failing.limitKg)} ל-{fmt(toKg)} ק״ג, עד {fmtDate(until)}.</dd></div>
            <div><dt className="text-[13.5px] text-muted">המצב היום</dt><dd>{fmt(o.failing.heldKg)} ק״ג מוחזקים כבר, ועוד {fmt(o.failing.orderKg)} ק״ג בדרישה הזו.</dd></div>
            <div><dt className="text-[13.5px] text-muted">היתר הקמפוס</dt><dd className="num">{fmt(campus.totalKg)} מתוך {fmt(campus.limitKg)} ק״ג כולל הדרישה. נותרו {fmt(campus.limitKg - campus.totalKg)} ק״ג.</dd></div>
            <div><dt className="text-[13.5px] text-muted">נימוק המבקשת</dt><dd>{reason.trim() || 'טרם נכתב'}</dd></div>
          </dl>
          <p className="mt-4 rounded-card bg-sunken p-3 text-[13.5px] text-muted">הסיכום מרכז נתונים שכבר קיימים במערכת ואת הנימוק כלשונו. הוא אינו ממליץ ואינו מוסיף נימוקים.</p>
        </Card>
      )}
    </div>
  )
}

const VERDICT = { approved: ['ok', 'אושר'], rejected: ['bad', 'נדחה'], returned: ['warn', 'הוחזר להשלמה'] }

function Task({ title, tag, status, decidedReason, children, canApprove = true, blockedWhy, needReasonToApprove, onDecide }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const decide = (decision) => {
    if ((decision !== 'approved' || needReasonToApprove) && !reason.trim()) return setError('יש לכתוב נימוק להחלטה.')
    return onDecide(decision, reason)
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {tag}<h2 className="text-[17px] font-bold">{title}</h2>
        {status !== 'pending' && <Pill tone={VERDICT[status][0]}>{VERDICT[status][1]}</Pill>}
      </div>
      <div className="mt-3">{children}</div>
      {status === 'pending' ? (
        <div className="mt-4 border-t border-line pt-4">
          <Field label={needReasonToApprove ? 'נימוק להחלטה' : 'נימוק (חובה בדחייה או בהחזרה)'}>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {blockedWhy && <p className="mt-2 font-semibold text-bad">{blockedWhy}</p>}
          {error && <p className="mt-2 font-semibold text-bad" role="alert">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={!canApprove} onClick={() => decide('approved')}>אשר</Button>
            <Button kind="secondary" onClick={() => decide('returned')}>החזר להשלמה</Button>
            <Button kind="danger" onClick={() => decide('rejected')}>דחה</Button>
          </div>
        </div>
      ) : decidedReason ? <p className="mt-3 text-muted">נימוק: {decidedReason}</p> : null}
    </Card>
  )
}

/** Screen 5, safety officer: the queue of items that are theirs to decide. */
export function SafetyDesk({ s, result, dispatch }) {
  const req = s.requests
  const [quota, setQuota] = useState(seed.proposedMaterials.thf.proposedLabQuotaKg)
  const inventory = Object.entries(s.pendingInventory)
  if (!req && !inventory.length) {
    return <Card><h1 className="text-[22px] font-bold">אין פניות פתוחות</h1><p className="mt-1 text-muted">פניות ממעבדות יופיעו כאן.</p></Card>
  }
  const e = req?.exception
  const can = e ? canApproveLabGroupIncrease(currentData(s), engineState(s), e.groupId, e.toKg) : null
  const lab = e ? result.groups[e.groupId].lab : null
  const campus = e ? result.groups[e.groupId].campus : null
  const open = [
    ...Object.values(req?.material ?? {}), ...Object.values(req?.sku ?? {}), ...(e ? [e] : []),
  ].filter((x) => x.status === 'pending').length + inventory.length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold">פניות לטיפול</h1>
          <p className="text-muted">{seed.lab.name}, דרישה של {seed.users.researcher.name}</p>
        </div>
        <Pill tone={open ? 'warn' : 'ok'}>{open ? `${open} ממתינות להחלטה` : 'כל הפניות טופלו'}</Pill>
      </div>

      {Object.entries(req?.material ?? {}).map(([id, r]) => {
        const m = allMaterials[id]
        return (
          <Task key={id} title={`חומר חדש לקטלוג: ${m.name}`} tag={<Pill tone="warn">סיווג</Pill>} status={r.status} decidedReason={r.reason}
            onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'material', key: id, decision, reason, quotaKg: Number(quota) })}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-card border border-dashed border-primary p-3.5">
                <div className="mb-2 flex items-center gap-2 font-semibold">טיוטה <Origin kind="ai" /></div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  <dt className="text-muted">CAS</dt><dd className="num">{m.cas}</dd>
                  <dt className="text-muted">צפיפות</dt><dd className="num">{m.densityKgPerL} ק״ג לליטר</dd>
                  <dt className="text-muted">קבוצת רעל</dt><dd>{m.groups.map((g) => seed.poisonGroups[g].name).join(', ')}</dd>
                  <dt className="text-muted">הערה</dt><dd>{m.note}</dd>
                </dl>
              </div>
              <div>
                <p><span className="text-muted">על מה מבוססת הטיוטה: </span>{m.source}.</p>
                <p className="mt-2 text-[14px] text-muted">ה-AI חילץ את הנתונים מהמסמך. הסיווג והמכסה הם החלטה שלך.</p>
                {r.status === 'pending' && (
                  <div className="mt-3 max-w-[200px]">
                    <Field label="מכסה למעבדה, ק״ג">
                      <input className={`${inputCls} num`} type="number" min="0" value={quota} onChange={(ev) => setQuota(ev.target.value)} />
                    </Field>
                  </div>
                )}
              </div>
            </div>
          </Task>
        )
      })}

      {Object.entries(req?.sku ?? {}).map(([n, r]) => (
        <Task key={n} title={`מק״ט לאריזה חדשה: ${allMaterials[r.materialId].name}, 4 ליטר`} tag={<Pill tone="info">מק״ט</Pill>} status={r.status} decidedReason={r.reason}
          onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'sku', key: n, decision, reason })}>
          <p>החומר כבר מסווג בקטלוג, והמעבדה מוסמכת לו. האריזה החדשה נבדקה מול כל רמות הבקרה ועוברת. נדרש רק מק״ט ב-Oracle.</p>
          <p className="mt-1 text-[14px] text-muted">הבקשה הגיעה מוכנה, עם החומר, גודל האריזה וההמרה לק״ג. במקום מייל והמתנה.</p>
        </Task>
      ))}

      {inventory.map(([id, p]) => (
        <Task key={id} title={`אימות עדכון מלאי: ${allMaterials[id].name}`} tag={<Pill tone="warn">מלאי</Pill>} status="pending" needReasonToApprove
          onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'inventory', key: id, decision, reason })}>
          <p className="num">מלאי רשום {fmt(p.recordedKg)} ק״ג, מלאי מוצהר {fmt(p.actualKg)} ק״ג. {seed.declarationPolicy.eventTypes[p.eventType]}. {p.reason}</p>
          <p className="mt-1 text-[14px] text-muted">ההפחתה גדולה מהסף שבמדיניות, ולכן אינה נספרת עד לאימות.</p>
        </Task>
      ))}

      {e && (
        <Task title={`הגדלת מכסת ${seed.poisonGroups[e.groupId].name} במעבדה`} tag={<Pill tone="warn">חריגה</Pill>} status={e.status} decidedReason={e.decisionReason}
          needReasonToApprove canApprove={can.allowed}
          blockedWhy={!can.withinPermit ? 'אי אפשר לאשר: הדרישה חורגת מהיתר הקמפוס.' : !can.coversRequisition ? 'המכסה המבוקשת אינה מכסה את הדרישה.' : null}
          onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'exception', decision, reason, source: `היתר הקמפוס: ${fmt(campus.totalKg)} מתוך ${fmt(campus.limitKg)} ק״ג` })}>
          <div className="grid gap-4 md:grid-cols-2">
            <dl className="space-y-2">
              <div><dt className="text-[13.5px] text-muted">מה מבוקש</dt><dd className="num">מ-{fmt(e.fromKg)} ל-{fmt(e.toKg)} ק״ג, עד {fmtDate(e.until)}</dd></div>
              <div><dt className="text-[13.5px] text-muted">נימוק המבקשת</dt><dd>{e.reason}</dd></div>
              <div><dt className="text-[13.5px] text-muted">מצב המעבדה כולל הדרישה</dt><dd className="num">{fmt(lab.totalKg)} ק״ג, מתוכם {fmt(lab.heldKg)} מוחזקים כבר</dd></div>
            </dl>
            <div className="rounded-card bg-sunken p-3.5">
              <p className="text-[13.5px] font-semibold text-muted">גבול הסמכות: היתר הקמפוס</p>
              <p className="num mt-1 text-[19px] font-bold">{fmt(campus.totalKg)} מתוך {fmt(campus.limitKg)} ק״ג</p>
              <p className="num mt-1">נותרו {fmt(can.campusHeadroomKg)} ק״ג בהיתר, כולל הדרישה הזו.</p>
              <p className="mt-2 text-[13.5px] text-muted">הגדלת מכסת מעבדה אפשרית רק בתוך ההיתר. את ההיתר עצמו משנה רק הרגולטור.</p>
            </div>
          </div>
        </Task>
      )}

      {open === 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p>כל הפניות טופלו. ההחלטות נרשמו ביומן הביקורת, והדרישה חזרה למבקשת.</p>
          <Button onClick={() => { dispatch({ type: 'role', role: 'researcher' }); dispatch({ type: 'goto', step: 6 }) }}>חזרה לתצוגת החוקרת</Button>
        </Card>
      )}
    </div>
  )
}

/** Screen 5, researcher: what is waiting, and with whom. */
export function Waiting({ s, dispatch }) {
  const req = s.requests
  const items = req ? [
    ...Object.entries(req.material).map(([id, r]) => [`חומר חדש: ${allMaterials[id].name}`, r.status]),
    ...Object.entries(req.sku).map(([, r]) => [`מק״ט לאריזה חדשה: ${allMaterials[r.materialId].name}`, r.status]),
    ...(req.exception ? [[`הגדלת מכסת ${seed.poisonGroups[req.exception.groupId].name}`, req.exception.status]] : []),
  ] : []
  const open = items.filter(([, st]) => st === 'pending').length
  return (
    <Card>
      <h1 className="text-[22px] font-bold">{!req ? 'לא נשלחה פנייה למחלקת הבטיחות' : open ? 'הדרישה ממתינה למחלקת הבטיחות' : 'מחלקת הבטיחות סיימה לטפל'}</h1>
      <ul className="mt-3 space-y-2">
        {items.map(([label, st]) => (
          <li key={label} className="flex flex-wrap items-center gap-2">
            <Pill tone={st === 'pending' ? 'warn' : VERDICT[st][0]}>{st === 'pending' ? 'ממתין' : VERDICT[st][1]}</Pill>{label}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {open > 0 && <Button onClick={() => dispatch({ type: 'role', role: 'safety' })}>לצורך ההדגמה: עבור לתצוגת אחראי הרעלים</Button>}
        {req && open === 0 && <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>}
        {!req && <Button onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</Button>}
      </div>
    </Card>
  )
}
