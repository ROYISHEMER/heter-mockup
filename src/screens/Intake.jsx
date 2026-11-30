import { useEffect, useRef, useState } from 'react'

import * as seed from '../data/seed.js'
import { allMaterials, fmt, fmtDate } from '../state.js'
import { Button, Card, Origin, Pill } from '../ui.jsx'

const PRE_LABEL = {
  permit_valid: (v) => `היתר רעלים בתוקף עד ${fmtDate(v)}`,
  annual_count: (v) => `ספירה שנתית הוגשה ב-${fmtDate(v)}`,
  annual_declaration: (v) => `הצהרה שנתית הוגשה ב-${fmtDate(v)}`,
}

export function Preconditions({ result }) {
  return (
    <ul className="space-y-1.5">
      {result.preconditions.map((p) => (
        <li key={p.id} className="flex items-center gap-2">
          <Pill tone={p.pass ? 'ok' : 'bad'}>{p.pass ? 'תקין' : 'חוסם'}</Pill>
          <span>{PRE_LABEL[p.id](p.value)}</span>
        </li>
      ))}
    </ul>
  )
}

const STAGES = ['קורא את המסמך', 'מזהה שורות, כמויות ואריזות', 'מתאים לקטלוג החומרים']
// How long each stage stays on screen, so the lines have time to fill in.
const STAGE_MS = [700, 1400, 1500]
const NEXT_STEPS = [
  ['טיוטת דרישה מוכנה', 'השורות מחולצות מהמסמך ומותאמות לקטלוג החומרים. מה שלא ודאי מסומן לאימות.'],
  ['בדיקה מול המכסות וההיתר', 'כל שורה נבדקת בארבע רמות, ולכל חסימה יש הסבר: מה תופס את המכסה, ומה אפשר לעשות.'],
  ['פנייה אחת לבטיחות, ומשם ל-Oracle', 'מה שבסמכות מחלקת הבטיחות נשלח אליה מוכן. אחרי ההחלטה הדרישה עוברת ל-Oracle Fusion.'],
]

const SAMPLE = '/samples/Quote-Q-2026-4471'
const ACCEPTED = /\.(pdf|xlsx|xls)$/i
const sizeText = (bytes) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Screen 1: pick the lab and hand over the supplier quote. */
export function Upload({ s, result, dispatch }) {
  // The processing stage lives in the app state, so it survives a role switch
  // and is cleared by a reset.
  const { stage, file } = s.upload
  const [error, setError] = useState(null)
  const [over, setOver] = useState(false)
  const input = useRef(null)

  useEffect(() => {
    if (stage < 0) return undefined
    const t = setTimeout(() => {
      if (stage >= STAGES.length - 1) dispatch({ type: 'uploaded' })
      else dispatch({ type: 'upload_stage', stage: stage + 1 })
    }, STAGE_MS[stage])
    return () => clearTimeout(t)
  }, [stage, dispatch])

  // Lines, and then their matches, appear one after the other. How many are shown is
  // computed from the time since the stage began, so the list always completes on
  // time, even if the browser slows its timers down.
  const total = seed.quote.lines.length
  const [clock, setClock] = useState({ now: 0, rowsFrom: 0, namesFrom: 0 })
  useEffect(() => {
    if (stage < 1) return undefined
    const key = stage === 1 ? 'rowsFrom' : 'namesFrom'
    const tick = () => setClock((c) => ({ ...c, now: Date.now(), [key]: c[key] || Date.now() }))
    const first = setTimeout(tick, 0)
    const t = setInterval(tick, 70)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [stage])
  const since = (from) => (from ? Math.min(total, 1 + Math.floor((clock.now - from) / 140)) : 0)
  const rowsShown = stage >= 2 ? total : since(clock.rowsFrom)
  const namesShown = stage >= 2 ? since(clock.namesFrom) : 0

  const take = (f) => {
    if (!f) return
    if (!ACCEPTED.test(f.name)) {
      setError(`הקובץ "${f.name}" אינו נתמך. אפשר להעלות PDF או Excel.`)
      return
    }
    setError(null)
    dispatch({ type: 'upload_stage', stage: 0, file: { name: f.name, size: f.size } })
  }

  if (s.uploaded) {
    return (
      <Card>
        <h1 className="text-[22px] font-bold">הצעת המחיר כבר נטענה</h1>
        <p className="mt-1 text-muted">
          <span className="num">{file?.name ?? seed.quote.fileName}</span> נטען לדרישה הזו. כדי להתחיל דרישה חדשה יש לאפס את ההדגמה מתוך "בקרת הדגמה".
        </p>
        <Button className="mt-4" onClick={() => dispatch({ type: 'goto', step: 2 })}>חזרה לאימות השורות</Button>
      </Card>
    )
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
      <Card>
        <h1 className="text-[22px] font-bold">דרישת רכש חדשה</h1>
        <p className="mt-1 max-w-[62ch] text-[16px]">Heter מקצרת את הדרך מהצעת המחיר של הספק לדרישת רכש ב-Oracle, ושומרת על כל בקרה של היתר הרעלים.</p>

        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (stage < 0) take(e.dataTransfer.files[0]) }}
          className={`mt-5 rounded-card border-2 border-dashed p-8 text-center ${over ? 'border-primary bg-primary-soft' : 'border-line bg-sunken'}`}
        >
          {stage < 0 ? (
            <>
              <p className="text-[17px] font-semibold">גררו לכאן הצעת מחיר, PDF או Excel</p>
              <input ref={input} type="file" accept=".pdf,.xlsx,.xls" className="sr-only" aria-label="בחירת קובץ הצעת מחיר"
                onChange={(e) => { take(e.target.files[0]); e.target.value = '' }} />
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button onClick={() => input.current.click()}>בחירת קובץ</Button>
                <Button kind="secondary" onClick={() => { setError(null); dispatch({ type: 'upload_stage', stage: 0 }) }}>טעינת הצעת המחיר לדוגמה</Button>
              </div>
              {error && <p className="mt-3 font-semibold text-bad" role="alert">{error}</p>}
            </>
          ) : (
            <>
              <p className="num mb-3 font-semibold">{file ? `${file.name}, ${sizeText(file.size)}` : seed.quote.fileName}</p>
              <ol className="flex flex-wrap justify-center gap-x-6 gap-y-1">
                {STAGES.map((label, i) => (
                  <li key={label} className={`flex items-center gap-2 ${i > stage ? 'text-muted' : 'font-semibold'}`}>
                    <span className={`inline-block h-2.5 w-2.5 rounded-full ${i < stage ? 'bg-ok' : i === stage ? 'dot bg-primary' : 'bg-line'}`} />
                    {label}
                  </li>
                ))}
              </ol>
              {stage >= 1 && (
                <ul className="mx-auto mt-4 max-w-2xl divide-y divide-line rounded-card border border-line bg-surface text-start text-[14px]" aria-label="שורות שחולצו מהמסמך">
                  {seed.quote.lines.slice(0, Math.max(rowsShown, 1)).map((l, i) => {
                    const m = allMaterials[l.match.materialId ?? l.match.proposedId]
                    return (
                      <li key={l.n} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5">
                        <span className="num w-4 text-muted">{l.n}</span>
                        <span dir="ltr" className="min-w-0 flex-1 truncate text-end text-muted">{l.raw}</span>
                        <span className="num w-10 text-muted">× {l.qty}</span>
                        <span className="w-[190px] font-semibold">
                          {i < namesShown && (m?.name ?? 'לא חומר מסוכן')}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </div>
        <p className="mt-3 text-[14px]">
          אין קובץ בהישג יד? הורידו את הצעת המחיר לדוגמה של {seed.quote.supplier}:{' '}
          <a className="font-semibold text-primary underline" href={`${SAMPLE}.pdf`} download>PDF</a>{' או '}
          <a className="font-semibold text-primary underline" href={`${SAMPLE}.xlsx`} download>Excel</a>.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[14px] text-muted">
          <Origin kind="sim" />
          <span>תוצאת החילוץ קבועה מראש ואינה תלויה בקובץ שהועלה. במערכת אמיתית זה מודל שפה שמחזיר פלט מובנה.</span>
        </div>
        <p className="mt-3 text-[14px] text-muted">אין מסמך ספק? אפשר גם להזין שורות ביד (לא ממומש בהדגמה).</p>

        <h2 className="mt-7 text-[15px] font-bold">מה קורה אחרי ההעלאה</h2>
        <ol className="mt-2 grid gap-3 sm:grid-cols-3">
          {NEXT_STEPS.map(([title, text], i) => (
            <li key={title} className="rounded-card border border-line p-3.5">
              <div className="flex items-baseline gap-2">
                <span className="num text-[19px] font-bold text-primary">{i + 1}</span>
                <span className="font-semibold">{title}</span>
              </div>
              <p className="mt-1 text-[14px] text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <h2 className="text-[17px] font-bold">{seed.lab.name}</h2>
        <p className="text-muted">{seed.campus.name}, {seed.lab.building}</p>
        <h3 className="mt-4 mb-2 text-[14px] font-semibold text-muted">תנאים מקדימים להזמנה</h3>
        <Preconditions result={result} />
        <p className="mt-4 text-[13.5px] text-muted">מעבדה שלא הגישה ספירה או הצהרה שנתית נחסמת להזמנות, עוד לפני בדיקת המכסות.</p>
      </Card>
    </div>
  )
}

const MATCH = {
  exact: ['ok', 'התאמה ישירה'],
  needs_confirmation: ['warn', 'נדרש אימות'],
  no_match: ['bad', 'לא נמצאה התאמה'],
  not_hazardous: ['mute', 'לא חומר מסוכן'],
}

const packText = (l, qty = l.qty) => `${qty} × ${fmt(l.pack.size)} ${{ L: 'ל׳', kg: 'ק״ג', box: 'קופסה' }[l.pack.unit]}`

/** Screen 2: the source document next to what was extracted from it. */
export function Verify({ s, result, dispatch }) {
  const [sel, setSel] = useState(4)
  const q = seed.quote
  const line = q.lines.find((l) => l.n === sel)
  const mat = allMaterials[line.match.materialId ?? line.match.proposedId]
  const evalLine = result.lines.find((l) => l.n === sel)
  const removed = (n) => !s.lines.some((l) => l.n === n)
  const needsConfirm = q.lines.filter((l) => l.match.type === 'needs_confirmation' && !s.confirmed[l.n] && !removed(l.n))
  const confirmedNow = line.match.type === 'needs_confirmation' && s.confirmed[line.n]
  const materialDecision = s.requests.material[line.match.proposedId]?.status
  const qtyNow = (n) => s.lines.find((l) => l.n === n)?.qty
  const classified = (l) => Boolean(l.match.proposedId && s.approvedMaterials[l.match.proposedId])
  const skuRequest = s.requests.sku[line.n]?.status
  const total = q.lines.reduce((sum, l) => sum + l.qty * l.unitPriceIls, 0)

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-bold">המסמך המקורי</h2>
            <a className="text-[13.5px] text-primary underline" href="/samples/Quote-Q-2026-4471.pdf" target="_blank" rel="noreferrer">פתח את הקובץ המקורי</a>
          </div>
          <div dir="ltr" className="mt-3 rounded-card border border-line bg-white p-4 text-[13.5px] text-[#222]">
            <div className="flex items-baseline justify-between border-b border-[#ccc] pb-2">
              <strong className="text-[15px]">Alpha-Chem Lab Supply Ltd.</strong>
              <span>Quotation {q.id} · {q.date}</span>
            </div>
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr className="text-left text-[12.5px] text-[#666]">
                  <th className="py-1 font-medium">#</th><th className="font-medium">Description</th>
                  <th className="font-medium">CAS</th><th className="text-right font-medium">Qty</th>
                  <th className="text-right font-medium">Unit ₪</th>
                </tr>
              </thead>
              <tbody>
                {q.lines.map((l) => {
                  const m = allMaterials[l.match.materialId ?? l.match.proposedId]
                  const cas = l.match.type === 'needs_confirmation' ? '' : m?.cas ?? ''
                  return (
                    <tr key={l.n} onClick={() => setSel(l.n)}
                      className={`cursor-pointer border-t border-[#eee] ${l.n === sel ? 'bg-[#fff3bf]' : 'hover:bg-[#f6f6f6]'}`}>
                      <td className="py-1.5">{l.n}</td><td>{l.raw}</td><td>{cas}</td>
                      <td className="text-right">{l.qty}</td><td className="text-right">{l.unitPriceIls}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="mt-2 border-t border-[#ccc] pt-2 text-right">Total excl. VAT: ₪{total.toLocaleString('en-US')}</div>
          </div>
          <p className="mt-2 text-[13.5px] text-muted">בחירת שורה מדגישה את המקום במסמך שממנו נלקח המידע.</p>
        </Card>

        <Card>
          <h2 className="text-[17px] font-bold">מה חולץ מהמסמך</h2>
          <ul className="mt-3 divide-y divide-line">
            {q.lines.map((l) => {
              const m = allMaterials[l.match.materialId ?? l.match.proposedId]
              const [tone, text] = MATCH[l.match.type]
              const verified = l.match.type === 'exact' || l.match.type === 'not_hazardous' || s.confirmed[l.n] || classified(l)
              const qty = qtyNow(l.n) ?? l.qty
              return (
                <li key={l.n}>
                  <button type="button" onClick={() => setSel(l.n)}
                    className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2.5 text-start ${l.n === sel ? 'bg-primary-soft' : 'hover:bg-sunken'}`}>
                    <span className="num w-5 text-muted">{l.n}</span>
                    <span className={`min-w-0 flex-1 ${removed(l.n) ? 'line-through opacity-60' : ''}`}>
                      <span className="block font-semibold">{m?.name ?? 'כפפות ניטריל, קופסה של 100'}</span>
                      <span className="num block text-[13.5px] text-muted">
                        {packText(l, qty)}{qty !== l.qty ? ` (בהצעה: ${l.qty})` : ''}
                        {m ? (l.match.proposedId && !classified(l) ? `, CAS בהצעה: ${m.cas}` : `, בקטלוג: CAS ${m.cas}`) : ''}
                      </span>
                    </span>
                    {removed(l.n)
                      ? <Pill tone="mute">הוסרה מהדרישה</Pill>
                      : classified(l) ? <Pill tone="ok">סווג בבטיחות</Pill>
                      : <Pill tone={s.confirmed[l.n] ? 'ok' : tone}>{s.confirmed[l.n] ? 'אומת' : text}</Pill>}
                    {!verified && !removed(l.n) && <Origin kind="ai" />}
                    {s.confirmed[l.n] && !removed(l.n) && <Origin kind="user" who={seed.users.researcher.name} />}
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[17px] font-bold">שורה {line.n}: {mat?.name ?? 'כפפות ניטריל'}</h2>
          {removed(line.n) ? <Pill tone="mute">הוסרה מהדרישה</Pill>
            : confirmedNow ? <Pill tone="ok">אומת</Pill>
            : classified(line) ? <Pill tone="ok">סווג בבטיחות</Pill>
            : <Pill tone={MATCH[line.match.type][0]}>{MATCH[line.match.type][1]}</Pill>}
        </div>
        <p className="mt-1 text-muted">{classified(line) ? 'החומר לא היה בקטלוג. מחלקת הבטיחות סיווגה אותו במסגרת הדרישה הזו.' : `על מה מבוססת ההתאמה: ${line.match.by}.`}</p>
        {removed(line.n) && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-card bg-sunken p-3.5">
            <span>השורה הוסרה מהדרישה במסך בדיקת המכסה, ולא תישלח ל-Oracle.</span>
            {!s.erp?.ok && <Button kind="secondary" className="!py-1" onClick={() => dispatch({ type: 'restore_line', n: line.n })}>החזרת השורה לדרישה</Button>}
          </div>
        )}

        {line.match.type === 'exact' && evalLine?.sku?.status === 'exists' && (
          <p className="mt-3">התאמה ישירה לפי מספר CAS היא חיפוש רגיל בקטלוג, לא מודל שפה. מק״ט ב-Oracle: <span className="num font-semibold">{evalLine.sku.code}</span>.</p>
        )}

        {line.match.type === 'exact' && evalLine?.sku?.status === 'request_needed' && (
          <div className="mt-3 rounded-card bg-primary-soft p-4">
            <p className="font-semibold">החומר מוכר, אבל לאריזה של {fmt(line.pack.size)} ליטר אין מק״ט ב-Oracle.</p>
            <p className="mt-1">
              בדיקת המכסה לא מחכה למק״ט, כי היא רצה על החומר עצמו ועל הכמות בק״ג.{' '}
              {skuRequest === 'pending' ? 'בקשת המק״ט נשלחה וממתינה להחלטת מחלקת הבטיחות.'
                : skuRequest === 'rejected' ? 'בקשת המק״ט נדחתה על ידי מחלקת הבטיחות.'
                : skuRequest === 'returned' ? 'בקשת המק״ט הוחזרה להשלמה על ידי מחלקת הבטיחות.'
                : 'בקשת מק״ט מוכנה תישלח יחד עם הפנייה למחלקת הבטיחות, במקום מייל.'}
            </p>
          </div>
        )}

        {line.match.type === 'needs_confirmation' && (
          <div className="mt-3 rounded-card bg-warn-soft p-4">
            <p className="font-semibold text-warn">{s.confirmed[line.n] ? 'אומת: תמיסה 37%' : 'ה-AI לא בטוח, ולכן מבקש אימות'}</p>
            <p className="mt-1">{s.confirmed[line.n] ? 'ההתאמה הוצעה לפי שם בלבד, כי "פורמלין" משמש גם לתמיסה מדוללת 10%. האימות נרשם ביומן הביקורת.' : line.match.doubt}</p>
            <p className="mt-1 text-[14px] text-muted">הריכוז משפיע על החישוב: בתמיסה 37% רק 37% מהמשקל נספר בקבוצת הרעל.</p>
            {!s.confirmed[line.n] && !removed(line.n) && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => dispatch({ type: 'confirm_match', n: line.n, materialId: line.match.materialId })}>אישור: זו תמיסה 37%</Button>
                <Button kind="secondary" disabled title="לא ממומש בהדגמה">זה חומר אחר</Button>
              </div>
            )}
          </div>
        )}

        {line.match.type === 'no_match' && (
          <div className="mt-3 rounded-card border border-dashed border-primary p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">{classified(line) ? 'רשומת החומר, כפי שסווגה בבטיחות' : 'טיוטת רשומת חומר'}</p>
              {!classified(line) && <Origin kind="ai" />}
            </div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">שם</dt><dd>{mat.name} ({mat.en})</dd>
              <dt className="text-muted">CAS</dt><dd className="num">{mat.cas}</dd>
              <dt className="text-muted">צפיפות</dt><dd className="num">{mat.densityKgPerL} ק״ג לליטר</dd>
              <dt className="text-muted">{classified(line) ? 'קבוצת רעל' : 'קבוצת רעל מוצעת'}</dt><dd>{mat.groups.map((g) => seed.poisonGroups[g].name).join(', ')}</dd>
              {classified(line) && <><dt className="text-muted">מכסה למעבדה</dt><dd className="num">{fmt(s.approvedMaterials[line.match.proposedId].quotaKg)} ק״ג</dd></>}
              {classified(line) && <><dt className="text-muted">מק״ט ב-Oracle</dt><dd className="num">{s.approvedMaterials[line.match.proposedId].sku} (מדומה)</dd></>}
              <dt className="text-muted">הערה</dt><dd>{mat.note}</dd>
              <dt className="text-muted">מקור</dt><dd>{mat.source}</dd>
            </dl>
            <p className="mt-3 text-[14px] text-muted">
              {materialDecision === 'approved' ? 'מחלקת הבטיחות אישרה את הסיווג וקבעה מכסה. השורה נספרת מעכשיו כמו כל חומר אחר.'
                : materialDecision === 'rejected' ? 'מחלקת הבטיחות דחתה את הסיווג. השורה אינה נספרת ואינה נשלחת.'
                : materialDecision === 'returned' ? 'מחלקת הבטיחות החזירה את הטיוטה להשלמה. השורה אינה נספרת ואינה נשלחת עד לסיווג.'
                : 'זו טיוטה בלבד. את הסיווג ואת המכסה קובעת מחלקת הבטיחות, והשורה לא נספרת ולא נשלחת עד אז.'}
            </p>
          </div>
        )}

        {line.match.type === 'not_hazardous' && <p className="mt-3">הפריט אינו חומר מסוכן ולכן עובר בלי בדיקת מכסה.</p>}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">{s.erp?.ok ? 'הדרישה כבר נקלטה ב-Oracle ואינה ניתנת לשינוי כאן.' : needsConfirm.length ? `נותרה שורה אחת שדורשת אימות (שורה ${needsConfirm[0].n}).` : 'כל ההתאמות אומתו. אפשר להמשיך לבדיקת המכסה.'}</p>
        {s.erp?.ok
          ? <Button onClick={() => dispatch({ type: 'goto', step: 6 })}>לשליחה ותיעוד</Button>
          : <Button disabled={needsConfirm.length > 0} onClick={() => dispatch({ type: 'goto', step: 3 })}>המשך לבדיקת מכסה</Button>}
      </div>
    </div>
  )
}
