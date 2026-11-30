import { useEffect, useMemo, useReducer, useRef } from 'react'

import * as seed from './data/seed.js'
import { Check } from './screens/Check.jsx'
import { Upload, Verify } from './screens/Intake.jsx'
import { Request, SafetyDesk, Waiting } from './screens/Safety.jsx'
import { Submit } from './screens/Submit.jsx'
import { evaluateState, initialState, reducer, safetyItems, unconfirmedLines } from './state.js'

const STEPS = ['הצעת מחיר', 'אימות שורות', 'בדיקת מכסה', 'פנייה לבטיחות', 'מחלקת הבטיחות', 'שליחה ותיעוד']

function DemoControls({ s, dispatch }) {
  const box = useRef(null)
  // Close the popover on a click outside it, on Escape, and after a reset.
  useEffect(() => {
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.type === 'pointerdown' && box.current?.contains(e.target)) return
      if (box.current) box.current.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details ref={box} className="relative">
      <summary className="cursor-pointer list-none rounded-card border border-current/30 px-3 py-1.5 text-[13.5px] font-semibold">בקרת הדגמה</summary>
      <div className="card z-20 mt-2 w-72 p-4 text-ink shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-16 max-sm:w-auto sm:absolute sm:end-0">
        <p className="text-[13px] font-semibold text-muted">תרחישי שגיאה, לפני השליחה ל-Oracle</p>
        {[['concurrent', 'דרישה נוספת נכנסה בינתיים'], ['erpDown', 'Oracle אינה זמינה']].map(([name, label]) => (
          <label key={name} className="mt-1.5 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={s.flags[name]} disabled={Boolean(s.erp?.ok) || (name === 'concurrent' && s.refreshed)} onChange={(e) => dispatch({ type: 'flag', name, value: e.target.checked })} />
            {label}
          </label>
        ))}
        {s.refreshed && !s.erp?.ok && <p className="mt-1.5 text-[13px] text-muted">הדרישה הנוספת כבר נכנסה ונספרת. היא תוסר רק באיפוס.</p>}
        <button type="button" onClick={() => { dispatch({ type: 'reset' }); box.current.open = false }}
          className="mt-4 w-full rounded-card border border-bad px-3 py-1.5 text-[14px] font-semibold text-bad">
          אפס הדגמה
        </button>
      </div>
    </details>
  )
}

export default function App() {
  const [s, dispatch] = useReducer(reducer, undefined, initialState)
  const result = useMemo(() => evaluateState(s), [s])
  const user = seed.users[s.role]
  const isSafety = s.role === 'safety'

  useEffect(() => { window.scrollTo(0, 0) }, [s.step, s.role])

  // Later steps open only once every AI match that needed confirmation was confirmed.
  const confirmedAll = unconfirmedLines(s).length === 0
  const reachable = (n) => {
    if (n === 1) return true
    if (!s.uploaded) return false
    if (n === 2) return true
    if (!confirmedAll) return false
    return n !== 5 || safetyItems(s).length > 0
  }
  // Never render a step that is not reachable (for example after a line was removed).
  const step = reachable(s.step) ? s.step : s.uploaded ? 2 : 1

  return (
    <div className="min-h-screen">
      <header style={{ background: 'var(--header-bg)', color: 'var(--header-ink)' }} className="border-b border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-[19px] font-bold whitespace-nowrap" style={{ color: 'var(--header-accent)' }}>Heter</span>
            <span className="text-[13.5px] opacity-80 max-sm:hidden">רכש חומרים מסוכנים, {seed.campus.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex overflow-hidden rounded-card border border-current/30 text-[13.5px] font-semibold">
              {[['researcher', 'חוקרת'], ['safety', 'בטיחות']].map(([role, label]) => (
                <button key={role} type="button" onClick={() => dispatch({ type: 'role', role })} aria-pressed={s.role === role}
                  className="px-3 py-1.5" style={s.role === role ? { background: 'var(--primary)', color: 'var(--primary-ink)' } : undefined}>
                  {label}
                </button>
              ))}
            </div>
            <div className="text-[13.5px] leading-tight">
              <div className="font-semibold">{user.name}</div>
              <div className="opacity-80 max-sm:hidden">{user.role}</div>
            </div>
            <DemoControls s={s} dispatch={dispatch} />
          </div>
        </div>
      </header>

      {!isSafety && (
        <nav aria-label="שלבי הדרישה" className="border-b border-line bg-surface">
          <ol className="mx-auto flex max-w-[1180px] gap-x-1 overflow-x-auto px-5 whitespace-nowrap sm:flex-wrap">
            {STEPS.map((label, i) => {
              const n = i + 1
              const state = n === step ? 'now' : n < step ? 'done' : 'todo'
              return (
                <li key={label}>
                  <button type="button" disabled={!reachable(n)} onClick={() => dispatch({ type: 'goto', step: n })}
                    aria-current={state === 'now' ? 'step' : undefined}
                    className={`num px-3 py-2.5 text-[14px] disabled:cursor-not-allowed disabled:opacity-45 ${state === 'now' ? 'font-semibold text-primary shadow-[inset_0_-2px_0_var(--primary)]' : state === 'done' ? 'text-ink' : 'text-muted'}`}>
                    {n}. {label}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
      )}

      <main key={s.resetKey} className="mx-auto max-w-[1180px] min-w-0 px-5 py-6">
        {isSafety ? <SafetyDesk s={s} result={result} dispatch={dispatch} />
          : step === 1 ? <Upload s={s} result={result} dispatch={dispatch} />
          : step === 2 ? <Verify s={s} result={result} dispatch={dispatch} />
          : step === 3 ? <Check s={s} result={result} dispatch={dispatch} />
          : step === 4 ? <Request s={s} result={result} dispatch={dispatch} />
          : step === 5 ? <Waiting s={s} result={result} dispatch={dispatch} />
          : <Submit s={s} result={result} dispatch={dispatch} />}
      </main>

      <footer className="mx-auto max-w-[1180px] px-5 pb-8 text-[13px] text-muted">
        Mockup להדגמה. הנתונים בדויים, יכולות ה-AI והחיבור ל-Oracle Fusion מדומים. מנוע הכללים אמיתי ונבדק אוטומטית.
      </footer>
    </div>
  )
}
