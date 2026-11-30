import { useState } from 'react'

import * as seed from '../data/seed.js'
import { canApproveLabGroupIncrease, toKg, validateMaterialQuota } from '../engine/rules.js'
import { bucketOf, sendable } from '../requests.js'
import { allMaterials, count, currentData, engineState, fmt, fmtDate, safetyItems } from '../state.js'
import { Button, Card, Field, inputCls, Origin, Pill } from '../ui.jsx'

const SAMPLE_REASON = 'סדרת מיצויים של שלושה חודשים במסגרת מענק מחקר. הכמות נדרשת מראש כדי לשמור על אצווה אחידה של הממס.'
// The items are requests (פנייה), so the status words are feminine throughout.
const VERDICT = {
  approved: ['ok', 'אושרה'], rejected: ['bad', 'נדחתה'], returned: ['warn', 'הוחזרה להשלמה'],
  pending: ['warn', 'ממתינה'], withdrawn: ['mute', 'בוטלה, אינה נדרשת עוד'],
}
const PREVIOUS = { rejected: 'נדחתה', returned: 'הוחזרה להשלמה', approved: 'אושרה' }

function StatusList({ items }) {
  return (
    <ul className="mt-3 space-y-2">
      {items.map((i) => (
        <li key={i.kind + i.key} className="flex flex-wrap items-baseline gap-2">
          <Pill tone={VERDICT[i.status][0]}>{VERDICT[i.status][1]}</Pill>
          <span>{i.label}</span>
          {i.reason && i.status !== 'pending' && <span className="text-muted">נימוק: {i.reason}</span>}
        </li>
      ))}
    </ul>
  )
}

/** After the hand-over, the request screens only say so. */
function Submitted({ s, dispatch }) {
  const items = safetyItems(s)
  return (
    <Card>
      <h1 className="text-[22px] font-bold">הדרישה נקלטה ב-Oracle Fusion</h1>
      <p className="mt-1 text-muted">מספר דרישה <span className="num">{s.erp.erpNumber}</span>. אין עוד פניות לשלוח עבורה.</p>
      {items.length > 0 && <StatusList items={items} />}
      <Button className="mt-4" onClick={() => dispatch({ type: 'goto', step: 6 })}>לשליחה ותיעוד</Button>
    </Card>
  )
}

/** For an item the safety department returned: its comment, and what was completed. */
function Completion({ request, value, onChange }) {
  if (!request) return null
  return (
    <div className="mt-2 rounded-card bg-warn-soft p-3">
      <p className="text-warn"><strong>הוחזרה להשלמה.</strong> הערת מחלקת הבטיחות: {request.reason}</p>
      <div className="mt-2">
        <Field label="מה הושלם">
          <input className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} placeholder="למשל: צורף גיליון בטיחות מלא מהספק" />
        </Field>
      </div>
    </div>
  )
}

/** Screen 4: one structured request to the safety department instead of an email. */
export function Request({ s, result, dispatch }) {
  const out = sendable(s, result)
  const previous = s.requests.exception
  const again = out.failing && previous?.groupId === out.failing.groupId ? previous : null
  const limits = out.failing
    ? canApproveLabGroupIncrease(currentData(s), engineState(s), out.failing.groupId, out.failing.totalKg)
    : null
  // A round number above the need, never above what the permit leaves, never below the need.
  const need = out.failing?.totalKg ?? 0
  const suggested = out.failing ? Math.min(Math.ceil(need / 5) * 5, limits.maxQuotaKg) : 0
  // What was typed so far lives in the app state, per poison group, so it survives a
  // step or role change. An earlier request is reused only if it still covers the need.
  const g = out.failing?.groupId
  const draft = s.draft
  const setDraft = (patch) => { dispatch({ type: 'draft', patch }); setError(null) }
  const toKgText = draft[`toKg:${g}`] ?? String(again && again.toKg >= need && again.toKg <= (limits?.maxQuotaKg ?? 0) ? again.toKg : suggested)
  const until = draft[`until:${g}`] ?? again?.until ?? '2027-02-28'
  const reason = draft[`reason:${g}`] ?? again?.reason ?? ''
  const notes = draft.notes ?? {}
  const setToKgText = (v) => setDraft({ [`toKg:${g}`]: v })
  const setUntil = (v) => setDraft({ [`until:${g}`]: v })
  const setReason = (v) => setDraft({ [`reason:${g}`]: v })
  const setNotes = (v) => setDraft({ notes: v })
  const [error, setError] = useState(null)
  // Items the safety department returned: the researcher says what was completed.
  const returnedOf = (kind, key) => (s.requests[kind][key]?.status === 'returned' ? s.requests[kind][key] : null)
  const group = out.failing && seed.poisonGroups[out.failing.groupId]
  const campus = out.failing && result.groups[out.failing.groupId].campus
  const requested = toKgText.trim() === '' ? NaN : Number(toKgText)
  const edit = (set) => (e) => set(e.target.value)

  if (s.erp?.ok) return <Submitted s={s} dispatch={dispatch} />

  if (!out.hasNew) {
    const items = safetyItems(s)
    const ready = result.status === 'ready'
    return (
      <Card>
        <h1 className="text-[22px] font-bold">{out.blocking ? 'הפנייה כבר נשלחה וממתינה להחלטה' : 'אין נושאים חדשים למחלקת הבטיחות'}</h1>
        <p className="mt-1 text-muted">
          {out.blocking ? 'אין צורך לשלוח שוב. אפשר לעקוב אחרי הסטטוס.'
            : ready && out.pendingCount > 0 ? 'כל השורות עומדות בכל רמות הבקרה. אימות מלאי שעדיין פתוח אצל מחלקת הבטיחות אינו מעכב את הדרישה.'
            : ready ? 'כל השורות עומדות בכל רמות הבקרה.' : 'נותרו שורות שדורשות טיפול במסך בדיקת המכסה.'}
        </p>
        {items.length > 0 && <StatusList items={items} />}
        <div className="mt-4 flex flex-wrap gap-2">
          {out.blocking && <Button onClick={() => dispatch({ type: 'goto', step: 5 })}>לסטטוס הפניות</Button>}
          {!out.blocking && ready && <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>}
          {!out.blocking && !ready && <Button onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</Button>}
        </div>
      </Card>
    )
  }

  const send = () => {
    if (out.failing) {
      if (!reason.trim()) return setError('יש לכתוב נימוק לבקשה.')
      if (!Number.isFinite(requested)) return setError('יש להזין מכסה מבוקשת.')
      if (requested < out.failing.totalKg) return setError(`המכסה המבוקשת צריכה לכסות את הדרישה: לפחות ${fmt(out.failing.totalKg)} ק״ג.`)
      if (requested > limits.maxQuotaKg) return setError(`המכסה המבוקשת גדולה ממה שהיתר הקמפוס מאפשר: לכל היותר ${fmt(limits.maxQuotaKg)} ק״ג.`)
      if (!until || until <= seed.DEMO_DATE) return setError('יש לבחור תאריך תוקף עתידי.')
    }
    const missingNote = [...out.materials.map((l) => ['material', l.materialId]), ...out.skus.map((l) => ['sku', l.n])]
      .find(([kind, key]) => returnedOf(kind, key) && !notes[`${kind}:${key}`]?.trim())
    if (missingNote) return setError('יש לכתוב מה הושלם בפנייה שהוחזרה.')
    return dispatch({
      type: 'send_to_safety',
      requests: {
        exception: out.failing
          ? { groupId: out.failing.groupId, fromKg: out.failing.limitKg, toKg: requested, until, reason: reason.trim(), status: 'pending' }
          : null,
        material: Object.fromEntries(out.materials.map((l) => [l.materialId, { n: l.n, status: 'pending', note: notes[`material:${l.materialId}`]?.trim() || undefined }])),
        sku: Object.fromEntries(out.skus.map((l) => [l.n, { materialId: l.materialId, status: 'pending', note: notes[`sku:${l.n}`]?.trim() || undefined }])),
      },
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
      <Card>
        <h1 className="text-[22px] font-bold">פנייה למחלקת הבטיחות</h1>
        <p className="mt-1 text-muted">פנייה אחת מובנית, עם כל הנתונים שהבטיחות צריכה כדי להחליט.</p>

        {out.failing && (
          <div className="mt-5">
            <h2 className="text-[17px] font-bold">בקשה להגדלת מכסת {group.name} במעבדה</h2>
            <p className="mt-1 text-muted">הדרישה מגיעה ל-{fmt(out.failing.totalKg)} ק״ג מול מכסה של {fmt(out.failing.limitKg)} ק״ג.</p>
            {again && again.status !== 'approved' && again.status !== 'withdrawn' && (
              <p className="mt-3 rounded-card bg-warn-soft p-3.5 text-warn" role="status">
                <strong>הבקשה הקודמת {again.status === 'rejected' ? 'נדחתה' : 'הוחזרה להשלמה'}.</strong> הערת מחלקת הבטיחות: {again.decisionReason}
              </p>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="מכסה מבוקשת, ק״ג" hint={`מכסה נוכחית: ${fmt(out.failing.limitKg)} ק״ג. לכל היותר ${fmt(limits.maxQuotaKg)} ק״ג, לפי המקום שנותר בהיתר הקמפוס.`}>
                <input className={`${inputCls} num`} type="number" min="0" value={toKgText} onChange={edit(setToKgText)} />
              </Field>
              <Field label="בתוקף עד" hint="הגדלה זמנית. פקיעת התוקף אינה ממומשת בהדגמה.">
                <input className={`${inputCls} num`} type="date" min={seed.DEMO_DATE} value={until} onChange={edit(setUntil)} />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="נימוק">
                <textarea className={inputCls} rows={3} value={reason} onChange={edit(setReason)} placeholder="למה נדרשת הכמות, ולכמה זמן" />
              </Field>
              <button type="button" className="mt-1 text-[13.5px] text-primary underline" onClick={() => setReason(SAMPLE_REASON)}>מילוי נימוק לדוגמה</button>
            </div>
          </div>
        )}

        {(out.materials.length > 0 || out.skus.length > 0) && (
          <div className="mt-6">
            <h2 className="text-[17px] font-bold">{out.failing ? 'נשלח יחד עם הפנייה' : 'מה נשלח'}</h2>
            <ul className="mt-2 space-y-2">
              {out.materials.map((l) => (
                <li key={l.n}>
                  <div className="flex flex-wrap items-center gap-2"><Pill tone="warn">חומר חדש</Pill>{allMaterials[l.materialId].name}: טיוטת רשומה לסיווג <Origin kind="ai" /></div>
                  <Completion request={returnedOf('material', l.materialId)} value={notes[`material:${l.materialId}`] ?? ''} onChange={(v) => setNotes({ ...notes, [`material:${l.materialId}`]: v })} />
                </li>
              ))}
              {out.skus.map((l) => (
                <li key={l.n}>
                  <div className="flex flex-wrap items-center gap-2"><Pill tone="info">מק״ט</Pill>{allMaterials[l.materialId].name}: אריזה חדשה של חומר מסווג</div>
                  <Completion request={returnedOf('sku', l.n)} value={notes[`sku:${l.n}`] ?? ''} onChange={(v) => setNotes({ ...notes, [`sku:${l.n}`]: v })} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && <p className="mt-4 font-semibold text-bad" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={send}>שליחה למחלקת הבטיחות</Button>
          <Button kind="quiet" onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</Button>
        </div>
        <p className="mt-3 text-[13.5px] text-muted">הדרישה כולה ממתינה להחלטה. האם אפשר להגיש את השורות שעברו בנפרד היא שאלה פתוחה ללקוח.</p>
      </Card>

      {out.failing && (
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-bold">סיכום לבטיחות</h2><Origin kind="ai" />
          </div>
          <dl className="mt-3 space-y-2.5">
            <div><dt className="text-[13.5px] text-muted">מה מבוקש</dt><dd>הגדלת מכסת {group.name} ב{seed.lab.name.split(' · ')[0]} מ-{fmt(out.failing.limitKg)} ל-{Number.isFinite(requested) ? fmt(requested) : '?'} ק״ג{until ? `, עד ${fmtDate(until)}` : ''}.</dd></div>
            <div><dt className="text-[13.5px] text-muted">המצב היום</dt><dd>{fmt(out.failing.heldKg)} ק״ג מוחזקים כבר, ועוד {fmt(out.failing.orderKg)} ק״ג בדרישה הזו.</dd></div>
            <div><dt className="text-[13.5px] text-muted">היתר הקמפוס</dt><dd className="num">{fmt(campus.totalKg)} מתוך {fmt(campus.limitKg)} ק״ג כולל הדרישה. נותרו {fmt(limits.campusHeadroomKg)} ק״ג.</dd></div>
            <div><dt className="text-[13.5px] text-muted">נימוק מגיש הדרישה</dt><dd>{reason.trim() || 'טרם נכתב'}</dd></div>
          </dl>
          <p className="mt-4 rounded-card bg-sunken p-3 text-[13.5px] text-muted">הסיכום מרכז נתונים שכבר קיימים במערכת ואת הנימוק כלשונו. הוא אינו ממליץ ואינו מוסיף נימוקים.</p>
        </Card>
      )}
    </div>
  )
}

function Task({ title, tag, status, decidedReason, children, canApprove = true, blockedWhy, needReasonToApprove, onDecide, previous, note }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const decide = (decision) => {
    if ((decision !== 'approved' || needReasonToApprove) && !reason.trim()) return setError('יש לכתוב נימוק להחלטה.')
    return onDecide(decision, reason.trim())
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {tag}<h2 className="text-[17px] font-bold">{title}</h2>
        {status !== 'pending' && <Pill tone={VERDICT[status][0]}>{VERDICT[status][1]}</Pill>}
      </div>
      {previous && (
        <p className="mt-3 rounded-card bg-sunken p-3 text-[14px]">
          <strong>פנייה חוזרת.</strong> הפנייה הקודמת {PREVIOUS[previous.status]}{previous.reason ? `, בנימוק: ${previous.reason}` : ''}.
          {note ? ` מה הושלם: ${note}` : ''}
        </p>
      )}
      {children && <div className="mt-3">{children}</div>}
      {status === 'pending' ? (
        <div className="mt-4 border-t border-line pt-4">
          <Field label={needReasonToApprove ? 'נימוק להחלטה' : 'נימוק (חובה בדחייה או בהחזרה)'}>
            <input className={inputCls} value={reason} onChange={(e) => { setReason(e.target.value); setError(null) }} />
          </Field>
          {blockedWhy && <p className="mt-2 font-semibold text-bad">{blockedWhy}</p>}
          {error && <p className="mt-2 font-semibold text-bad" role="alert">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={!canApprove} onClick={() => decide('approved')}>אישור</Button>
            <Button kind="secondary" onClick={() => decide('returned')}>החזרה להשלמה</Button>
            <Button kind="danger" onClick={() => decide('rejected')}>דחייה</Button>
          </div>
        </div>
      ) : decidedReason ? <p className="mt-3 text-muted">נימוק: {decidedReason}</p> : null}
    </Card>
  )
}

function MaterialTask({ s, id, request, dispatch }) {
  const m = allMaterials[id]
  const [quotaText, setQuotaText] = useState(String(m.proposedLabQuotaKg))
  const quota = quotaText.trim() === '' ? NaN : Number(quotaText)
  const valid = validateMaterialQuota(seed, m, quota)
  const line = s.lines.find((l) => l.materialId === id)
  const orderedKg = line ? toKg(m, line.pack, line.qty).countedKg : 0
  const blockedWhy = valid.ok ? null
    : valid.error === 'above_group_quota' ? `המכסה גדולה ממכסת קבוצת הרעל של המעבדה: לכל היותר ${fmt(valid.maxKg)} ק״ג.`
    : 'יש להזין מכסה חיובית בק״ג.'
  return (
    <Task title={`חומר חדש לקטלוג: ${m.name}`} tag={<Pill tone="warn">סיווג</Pill>} status={request.status} decidedReason={request.reason}
      previous={request.previous} note={request.note}
      canApprove={valid.ok} blockedWhy={request.status === 'pending' ? blockedWhy : null}
      onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'material', key: id, decision, reason, quotaKg: quota })}>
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
          {request.status === 'pending' ? (
            <div className="mt-3 max-w-[240px]">
              <Field label="מכסה למעבדה, ק״ג" hint={`בדרישה: ${fmt(orderedKg)} ק״ג`}>
                <input className={`${inputCls} num`} type="number" min="0" step="0.5" value={quotaText} onChange={(e) => setQuotaText(e.target.value)} />
              </Field>
              {valid.ok && quota < orderedKg && <p className="mt-1 text-[13.5px] text-warn">המכסה נמוכה מהכמות שבדרישה. מגיש הדרישה יצטרך להקטין את הכמות או להסיר את השורה.</p>}
            </div>
          ) : request.status === 'approved' ? <p className="num mt-3 font-semibold">מכסה שנקבעה למעבדה: {fmt(request.quotaKg)} ק״ג</p> : null}
        </div>
      </div>
    </Task>
  )
}

/** Screen 5, safety officer: the queue of items that are theirs to decide. */
export function SafetyDesk({ s, result, dispatch }) {
  const req = s.requests
  const items = safetyItems(s)
  if (!items.length) {
    return <Card><h1 className="text-[22px] font-bold">אין פניות פתוחות</h1><p className="mt-1 text-muted">פניות ממעבדות יופיעו כאן.</p></Card>
  }
  const e = req.exception
  const can = e ? canApproveLabGroupIncrease(currentData(s), engineState(s), e.groupId, e.toKg) : null
  const lab = e ? result.groups[e.groupId].lab : null
  const campus = e ? result.groups[e.groupId].campus : null
  const open = items.filter((i) => i.status === 'pending').length
  const policy = seed.declarationPolicy

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold">פניות לטיפול</h1>
          <p className="text-muted">{seed.lab.name}, דרישה של {seed.users.researcher.name}</p>
        </div>
        <Pill tone={open ? 'warn' : 'ok'}>{open ? count(open, 'פנייה אחת ממתינה להחלטה', 'פניות ממתינות להחלטה') : 'אין פניות פתוחות'}</Pill>
      </div>

      {Object.entries(req.material).map(([id, r]) => <MaterialTask key={id} s={s} id={id} request={r} dispatch={dispatch} />)}

      {Object.entries(req.sku).map(([n, r]) => {
        const line = seed.quote.lines.find((l) => l.n === Number(n))
        return (
          <Task key={n} title={`מק״ט לאריזה חדשה: ${allMaterials[r.materialId].name}, ${fmt(line.pack.size)} ליטר`} tag={<Pill tone="info">מק״ט</Pill>} status={r.status} decidedReason={r.reason} previous={r.previous} note={r.note}
            onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'sku', key: n, decision, reason })}>
            <p>החומר כבר מסווג בקטלוג, והמעבדה מוסמכת לו. האריזה החדשה נבדקה מול כל רמות הבקרה. נדרש רק מק״ט ב-Oracle.</p>
            <p className="mt-1 text-[14px] text-muted">הבקשה הגיעה מוכנה, עם החומר, גודל האריזה וההמרה לק״ג. במקום מייל והמתנה.</p>
          </Task>
        )
      })}

      {Object.entries(s.pendingInventory).map(([id, p]) => (
        <Task key={id} title={`אימות עדכון מלאי: ${allMaterials[id].name}`} tag={<Pill tone="warn">מלאי</Pill>} status="pending" needReasonToApprove previous={p.previous}
          onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'inventory', key: id, decision, reason })}>
          <p className="num">מלאי לפני העדכון {fmt(p.recordedKg)} ק״ג, מלאי מוצהר {fmt(p.actualKg)} ק״ג. {policy.eventTypes[p.eventType]}. {p.reason}</p>
          <p className="mt-1 text-[14px] text-muted">
            {p.verificationReason === 'repeat_update'
              ? `זה עדכון חוזר לאותו חומר, ולפי המדיניות עדכון חוזר דורש אימות. הוא אינו נספר עד אז.`
              : `ההפחתה (${fmt(p.recordedKg - p.actualKg)} ק״ג) גדולה מהסף שבמדיניות (${policy.verificationAboveKg} ק״ג), ולכן אינה נספרת עד לאימות.`}
          </p>
        </Task>
      ))}

      {Object.entries(s.inventoryDecisions).map(([id, d]) => (
        <Task key={id} title={`אימות עדכון מלאי: ${allMaterials[id].name}`} tag={<Pill tone="warn">מלאי</Pill>} status={d.status} decidedReason={d.reason}>
          <p className="num">מלאי מוצהר: {fmt(d.actualKg)} ק״ג.</p>
        </Task>
      ))}

      {req.pastExceptions.map((x, i) => (
        <Task key={i} title={`הגדלת מכסת ${seed.poisonGroups[x.groupId].name} במעבדה`} tag={<Pill tone="warn">חריגה</Pill>} status={x.status} decidedReason={x.decisionReason}>
          <p className="num">מ-{fmt(x.fromKg)} ל-{fmt(x.toKg)} ק״ג, עד {fmtDate(x.until)}.</p>
        </Task>
      ))}

      {e && (
        <Task title={`הגדלת מכסת ${seed.poisonGroups[e.groupId].name} במעבדה`} tag={<Pill tone="warn">חריגה</Pill>} status={e.status} decidedReason={e.decisionReason}
          previous={e.previous}
          needReasonToApprove canApprove={can.allowed}
          blockedWhy={e.status !== 'pending' ? null
            : !can.withinPermit ? 'אי אפשר לאשר: הדרישה חורגת מהיתר הקמפוס.'
            : !can.quotaWithinPermit ? `אי אפשר לאשר: המכסה המבוקשת גדולה ממה שהיתר הקמפוס מאפשר (לכל היותר ${fmt(can.maxQuotaKg)} ק״ג).`
            : !can.coversRequisition ? 'המכסה המבוקשת אינה מכסה את הדרישה.' : null}
          onDecide={(decision, reason) => dispatch({ type: 'safety_decision', kind: 'exception', decision, reason, source: `היתר הקמפוס: ${fmt(campus.totalKg)} מתוך ${fmt(campus.limitKg)} ק״ג` })}>
          <div className="grid gap-4 md:grid-cols-2">
            <dl className="space-y-2">
              <div><dt className="text-[13.5px] text-muted">מה מבוקש</dt><dd className="num">מ-{fmt(e.fromKg)} ל-{fmt(e.toKg)} ק״ג, עד {fmtDate(e.until)}</dd></div>
              <div><dt className="text-[13.5px] text-muted">נימוק מגיש הדרישה</dt><dd>{e.reason}</dd></div>
              <div><dt className="text-[13.5px] text-muted">מצב המעבדה כולל הדרישה</dt><dd className="num">{fmt(lab.totalKg)} ק״ג, מתוכם {fmt(lab.heldKg)} מוחזקים כבר</dd></div>
            </dl>
            <div className="rounded-card bg-sunken p-3.5">
              <p className="text-[13.5px] font-semibold text-muted">גבול הסמכות: היתר הקמפוס</p>
              <p className="num mt-1 text-[19px] font-bold">{fmt(campus.totalKg)} מתוך {fmt(campus.limitKg)} ק״ג</p>
              <p className="num mt-1">נותרו {fmt(can.campusHeadroomKg)} ק״ג בהיתר, כולל הדרישה הזו.</p>
              <p className="mt-2 text-[13.5px] text-muted">הגדלת מכסת מעבדה אפשרית רק בתוך ההיתר, ולכל היותר עד {fmt(can.maxQuotaKg)} ק״ג. את ההיתר עצמו משנה רק הרגולטור.</p>
            </div>
          </div>
        </Task>
      )}

      {open === 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p>{items.some((i) => ['approved', 'rejected', 'returned'].includes(i.status)) ? 'כל הפניות טופלו. ההחלטות נרשמו ביומן הביקורת, והדרישה חזרה למגיש הדרישה.' : 'אין פניות פתוחות. הפניות שנשלחו בוטלו, כי אינן נדרשות עוד.'}</p>
          <Button onClick={() => { dispatch({ type: 'role', role: 'researcher' }); dispatch({ type: 'goto', step: result.status === 'ready' ? 6 : 3 }) }}>חזרה לתצוגת החוקרת</Button>
        </Card>
      )}
    </div>
  )
}

/** Screen 5, researcher: what is waiting, and with whom. */
export function Waiting({ s, result, dispatch }) {
  if (s.erp?.ok) return <Submitted s={s} dispatch={dispatch} />
  const items = safetyItems(s)
  const ready = result.status === 'ready'
  const open = items.filter((i) => i.status === 'pending').length
  const approved = items.filter((i) => i.status === 'approved').length
  const out = sendable(s, result)
  // Whose move is it: lines that wait for the researcher come first.
  const yours = result.lines.filter((l) => bucketOf(s, l) === 'yours').length
  let heading = 'לא נשלחה פנייה למחלקת הבטיחות'
  let note = null
  if (ready && open) {
    heading = 'הדרישה מוכנה לשליחה'
    note = 'אימות מלאי שעדיין פתוח אצל מחלקת הבטיחות אינו מעכב את הדרישה.'
  } else if (ready) {
    heading = approved ? 'הפניות טופלו, והדרישה מוכנה לשליחה' : 'אין פניות פתוחות, והדרישה מוכנה לשליחה'
  } else if (yours > 0 || out.hasNew) {
    heading = open ? 'יש שורות שממתינות לטיפול שלך, ויש פניות אצל מחלקת הבטיחות' : 'יש שורות שממתינות לטיפול שלך'
    note = out.hasNew
      ? 'אפשר להשלים ולשלוח פנייה למחלקת הבטיחות, להקטין כמות או להסיר שורה. הפירוט במסך בדיקת המכסה.'
      : 'כדי להמשיך יש לטפל בשורות במסך בדיקת המכסה: להקטין כמות, לעדכן מלאי או להסיר שורה.'
  } else if (open) {
    heading = 'הדרישה ממתינה למחלקת הבטיחות'
  }
  return (
    <Card>
      <h1 className="text-[22px] font-bold">{heading}</h1>
      {note && <p className="mt-1 text-muted">{note}</p>}
      {items.length > 0 && <StatusList items={items} />}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {open > 0 && <Button onClick={() => dispatch({ type: 'role', role: 'safety' })}>לצורך ההדגמה: מעבר לתצוגת אחראי הרעלים</Button>}
        {ready && <Button kind={open ? 'secondary' : 'primary'} onClick={() => dispatch({ type: 'goto', step: 6 })}>המשך לשליחה</Button>}
        {!ready && (yours > 0 || out.hasNew || !open) && <Button kind={open ? 'secondary' : 'primary'} onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</Button>}
      </div>
    </Card>
  )
}
