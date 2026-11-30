import { finalCheck, RULES_VERSION } from '../engine/rules.js'
import { sendable } from '../requests.js'
import { allMaterials, count, engineState, erp, freshData, REQUISITION_ID, safetyItems } from '../state.js'
import { Button, Card, Origin } from '../ui.jsx'

const COMPARE = [
  ['הזנת הדרישה', 'כל שורה מוזנת ביד, אחת אחרי השנייה', 'קובץ אחד, והשורות מחולצות לבדיקה'],
  ['חומר או אריזה חדשים', 'מייל לבטיחות והמתנה למק״ט', 'בקשה מוכנה נשלחת מתוך הדרישה'],
  ['שורה שנחסמת', 'הודעת חסימה בלי הסבר', 'פירוק מלא: מה תופס את המכסה ומאיזה מסמך'],
  ['מלאי לא מעודכן', 'יציאה מהדרישה ועדכון במסך נפרד', 'עדכון בתוך הדרישה, לפי מדיניות ועם תיעוד'],
  ['בקשת חריגה', 'פנייה חופשית למחלקת הבטיחות', 'פנייה מובנית, נבחנת מול היתר הקמפוס'],
  ['שחזור החלטה', 'איסוף ידני ממסכים וממיילים', 'יומן ביקורת אחד, עם מקור הנתון וגרסת הכלל'],
]

function safetyNote(items, toSend) {
  if (toSend) return [items.length ? 'יש פנייה שעוד לא נשלחה למחלקת הבטיחות' : 'טרם נשלחה פנייה למחלקת הבטיחות', false]
  if (!items.length) return ['לא נדרשו', true]
  const n = (status) => items.filter((i) => i.status === status).length
  const parts = [
    n('pending') && count(n('pending'), 'פנייה אחת ממתינה', 'פניות ממתינות'),
    n('approved') && count(n('approved'), 'פנייה אחת אושרה', 'פניות אושרו'),
    n('rejected') && count(n('rejected'), 'פנייה אחת נדחתה', 'פניות נדחו'),
    n('returned') && count(n('returned'), 'פנייה אחת הוחזרה להשלמה', 'פניות הוחזרו להשלמה'),
    n('withdrawn') && count(n('withdrawn'), 'פנייה אחת בוטלה', 'פניות בוטלו'),
  ].filter(Boolean)
  return [parts.join(', '), n('pending') === 0]
}

function Timeline({ s, result }) {
  const sent = Boolean(s.erp?.ok)
  const ready = result.status === 'ready' || sent
  const items = safetyItems(s)
  const [note, settled] = safetyNote(items, !sent && sendable(s, result).hasNew)
  const steps = [
    ['בדיקות מקדימות', ready, ready ? 'כל רמות הבקרה והתנאים הנוספים תקינים' : 'יש שורות שעדיין לא עומדות בבקרה'],
    ['החלטות מחלקת הבטיחות', settled && ready, note],
    ['בדיקה חוזרת וקליטה ב-Oracle Fusion', sent, sent ? `מספר דרישה ${s.erp.erpNumber}` : 'טרם נשלח'],
    ['סבב האישורים הארגוני ב-Oracle', false, sent ? 'ממתין. קליטה ב-Oracle אינה אישור רכש.' : 'יתחיל אחרי הקליטה'],
  ]
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map(([label, done, note], i) => (
        <li key={label} className={`rounded-card border p-3.5 ${done ? 'border-ok bg-ok-soft' : sent && i === 3 ? 'border-warn bg-warn-soft' : 'border-line'}`}>
          <div className="flex items-center gap-2">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${done ? 'bg-ok' : 'bg-line'}`} />
            <strong>{label}</strong>
          </div>
          <p className="mt-1 text-[14px] text-muted">{note}</p>
          {i === 2 && sent && <div className="mt-1.5"><Origin kind="sim" /></div>}
        </li>
      ))}
    </ol>
  )
}

/** Screen 6: final re-check, hand-over to the ERP, and the audit trail. */
export function Submit({ s, result, dispatch }) {
  const ready = result.status === 'ready'
  const lineName = (n) => allMaterials[s.lines.find((l) => l.n === n)?.materialId]?.name ?? `שורה ${n}`
  const sent = Boolean(s.erp?.ok)

  const send = () => {
    const fc = finalCheck(freshData(s), engineState(s), result)
    if (!fc.canSubmit) {
      const names = fc.changedLines.map(lineName).join(', ')
      return dispatch({
        type: 'final_check', erp: { ok: false, error: 'changed', changedLines: fc.changedLines },
        result: names ? `נעצר: נתוני Oracle השתנו מאז הבדיקה, והתוצאה השתנתה עבור ${names}` : 'נעצר: הדרישה אינה עומדת עוד בבקרה',
      })
    }
    erp().setAvailable(!s.flags.erpDown)
    const res = erp().submit({ id: REQUISITION_ID }, { idempotencyKey: REQUISITION_ID })
    return dispatch({ type: 'final_check', erp: res, result: res.ok ? 'כל הבדיקות עברו, הדרישה נקלטה ב-Oracle' : 'Oracle אינה זמינה, הדרישה לא נשלחה' })
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold">שליחה ותיעוד</h1>
            <p className="text-muted">לפני ההעברה ל-Oracle כל הבדיקות רצות שוב על נתונים עדכניים, כי ייתכן שנוספו דרישות בינתיים.</p>
          </div>
          {!sent && <Button disabled={!ready} onClick={send}>בדיקה חוזרת ושליחה ל-Oracle</Button>}
        </div>

        {!ready && !sent && s.erp?.error !== 'changed' && (
          <p className="mt-4 rounded-card bg-warn-soft p-3.5 font-semibold text-warn">
            הדרישה עדיין לא מוכנה לשליחה. <button type="button" className="underline" onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</button>
          </p>
        )}
        {s.erp?.error === 'changed' && (
          <p className="mt-4 rounded-card bg-bad-soft p-3.5 text-bad" role="alert">
            <strong>השליחה נעצרה.</strong> {s.erp.changedLines.length ? `מאז הבדיקה השתנו הנתונים ב-Oracle (נכנסה דרישה נוספת), והתוצאה השתנתה עבור: ${s.erp.changedLines.map(lineName).join(', ')}.` : 'הדרישה אינה עומדת עוד בבקרה.'} שום דבר לא נשלח. <button type="button" className="underline" onClick={() => dispatch({ type: 'goto', step: 3 })}>חזרה לבדיקת המכסה</button>
          </p>
        )}
        {s.erp?.error === 'erp_unavailable' && (
          <p className="mt-4 rounded-card bg-bad-soft p-3.5 text-bad" role="alert">
            <strong>Oracle Fusion אינה זמינה כרגע{s.erp.attempts > 1 ? ` (ניסיון ${s.erp.attempts})` : ''}.</strong> הדרישה לא נשלחה ולא סומנה כנשלחה. אפשר לנסות שוב, וניסיון חוזר לא ייצור דרישה כפולה.
          </p>
        )}
        {sent && (
          <p className="mt-4 rounded-card bg-ok-soft p-3.5 text-ok">
            <strong>הדרישה נקלטה ב-Oracle Fusion, מספר {s.erp.erpNumber}.</strong> מכאן היא ממשיכה לסבב האישורים הרגיל של הרכש.
          </p>
        )}
        <div className="mt-4"><Timeline s={s} result={result} /></div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold">יומן ביקורת</h2>
          <span className="text-[13.5px] text-muted">כולל פעולות משתמשים ותוצאות של מנוע הכללים, לפי {RULES_VERSION}. רשומות אינן נמחקות ואינן נערכות.</span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-[14px]">
            <thead>
              <tr className="text-[13px] text-muted">
                {['מועד', 'מי', 'פעולה', 'ערך קודם', 'ערך חדש', 'נימוק', 'מקור הנתון', 'תוצאה'].map((h) => (
                  <th key={h} className="pb-1.5 pe-3 text-start font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.audit.map((a) => (
                <tr key={a.id} className="border-t border-line align-top">
                  <td className="num py-2 pe-3 whitespace-nowrap">{a.date} {a.t}</td>
                  <td className="py-2 pe-3 whitespace-nowrap">{a.who}</td>
                  <td className="py-2 pe-3 font-semibold">{a.action}</td>
                  <td className="num py-2 pe-3">{a.before ?? ''}</td>
                  <td className="num py-2 pe-3">{a.after ?? ''}</td>
                  <td className="py-2 pe-3">{a.reason ?? ''}</td>
                  <td className="py-2 pe-3 text-muted">{a.source ?? ''}</td>
                  <td className="py-2">{a.result ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h2 className="text-[17px] font-bold">מה השתנה ביחס לתהליך הקיים</h2>
        <div className="overflow-x-auto">
        <table className="mt-3 w-full min-w-[560px] border-collapse">
          <thead>
            <tr className="text-[13.5px] text-muted">
              <th className="pb-1.5 text-start font-medium">שלב</th>
              <th className="pb-1.5 text-start font-medium">היום, ב-Oracle Fusion</th>
              <th className="pb-1.5 text-start font-medium">עם Heter</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE.map(([stage, today, after]) => (
              <tr key={stage} className="border-t border-line align-top">
                <td className="py-2 pe-3 font-semibold">{stage}</td>
                <td className="py-2 pe-3 text-muted">{today}</td>
                <td className="py-2">{after}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="mt-3 text-[13.5px] text-muted">ההשוואה מבוססת על תיאור התהליך הקיים. חיסכון בזמן יימדד בפיילוט, לא מוצג כאן כנתון.</p>
        <p className="mt-2 rounded-card bg-sunken p-3 text-[14px] font-semibold text-muted">הבקרה עצמה לא השתנתה: אותן ארבע רמות מגבלה, אותם תנאים, ואותה סמכות לבטיחות.</p>
      </Card>
    </div>
  )
}
