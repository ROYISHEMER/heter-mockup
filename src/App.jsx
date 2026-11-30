import { useEffect, useMemo, useReducer } from 'react'

import * as seed from './data/seed.js'
import { Check } from './screens/Check.jsx'
import { Upload, Verify } from './screens/Intake.jsx'
import { Request, SafetyDesk, Waiting } from './screens/Safety.jsx'
import { Submit } from './screens/Submit.jsx'
import { evaluateState, initialState, reducer } from './state.js'

const STEPS = ['הצעת מחיר', 'אימות שורות', 'בדיקת מכסה', 'פנייה לבטיחות', 'מחלקת הבטיחות', 'שליחה ותיעוד']
const THEMES = [['a', 'מקורי'], ['b', 'כותרת כהה'], ['c', 'כחול'], ['d', 'רך ומעוגל'], ['e', 'ירקרק, גופן Heebo']]

function DemoControls({ s, dispatch }) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-card border border-current/30 px-3 py-1.5 text-[13.5px] font-semibold">בקרת הדגמה</summary>
      <div className="card absolute end-0 z-10 mt-2 w-72 p-4 text-ink shadow-lg">
        <p className="text-[13px] font-semibold text-muted">גרסת עיצוב</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {THEMES.map(([id, label]) => (
            <button key={id} type="button" onClick={() => dispatch({ type: 'theme', theme: id })}
              className={`rounded-card border px-2 py-1 text-[13px] ${s.theme === id ? 'border-primary bg-primary text-primary-ink' : 'border-line'}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="mt-4 text-[13px] font-semibold text-muted">תרחישי שגיאה</p>
        {[['concurrent', 'דרישה נוספת נכנסה בינתיים'], ['erpDown', 'Oracle אינה זמינה']].map(([name, label]) => (
          <label key={name} className="mt-1.5 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={s.flags[name]} onChange={(e) => dispatch({ type: 'flag', name, value: e.target.checked })} />
            {label}
          </label>
        ))}
        <button type="button" onClick={() => dispatch({ type: 'reset' })}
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

  useEffect(() => { document.documentElement.dataset.theme = s.theme }, [s.theme])
  useEffect(() => { window.scrollTo(0, 0) }, [s.step, s.role])

  const reachable = (n) => n === 1 || (s.uploaded && (n !== 5 || Boolean(s.requests)))

  return (
    <div className="min-h-screen">
      <header style={{ background: 'var(--header-bg)', color: 'var(--header-ink)' }} className="border-b border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-[19px] font-bold whitespace-nowrap" style={{ color: 'var(--header-accent)' }}>LabGuard AI</span>
            <span className="text-[13.5px] opacity-80">רכש חומרים מסוכנים, {seed.campus.name}</span>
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
              <div className="opacity-80">{user.role}</div>
            </div>
            <DemoControls s={s} dispatch={dispatch} />
          </div>
        </div>
      </header>

      {!isSafety && (
        <nav aria-label="שלבי הדרישה" className="border-b border-line bg-surface">
          <ol className="mx-auto flex max-w-[1180px] flex-wrap gap-x-1 px-5">
            {STEPS.map((label, i) => {
              const n = i + 1
              const state = n === s.step ? 'now' : n < s.step ? 'done' : 'todo'
              return (
                <li key={label}>
                  <button type="button" disabled={!reachable(n)} onClick={() => dispatch({ type: 'goto', step: n })}
                    aria-current={state === 'now' ? 'step' : undefined}
                    className={`num px-3 py-2.5 text-[14px] disabled:cursor-not-allowed ${state === 'now' ? 'font-semibold text-primary shadow-[inset_0_-2px_0_var(--primary)]' : state === 'done' ? 'text-ink' : 'text-muted'}`}>
                    {n}. {label}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
      )}

      <main className="mx-auto max-w-[1180px] px-5 py-6">
        {isSafety ? <SafetyDesk s={s} result={result} dispatch={dispatch} />
          : s.step === 1 ? <Upload result={result} dispatch={dispatch} />
          : s.step === 2 ? <Verify s={s} result={result} dispatch={dispatch} />
          : s.step === 3 ? <Check s={s} result={result} dispatch={dispatch} />
          : s.step === 4 ? <Request s={s} result={result} dispatch={dispatch} />
          : s.step === 5 ? <Waiting s={s} dispatch={dispatch} />
          : <Submit s={s} result={result} dispatch={dispatch} />}
      </main>

      <footer className="mx-auto max-w-[1180px] px-5 pb-8 text-[13px] text-muted">
        Mockup להדגמה. הנתונים בדויים, יכולות ה-AI והחיבור ל-Oracle Fusion מדומים. מנוע הכללים אמיתי ונבדק אוטומטית.
      </footer>
    </div>
  )
}
