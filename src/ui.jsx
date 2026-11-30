import { fmt } from './state.js'

export const LEVEL_LABEL = {
  material_lab: 'חומר במעבדה',
  group_lab: 'קבוצת רעל במעבדה',
  group_campus: 'קבוצת רעל בקמפוס (ההיתר)',
  group_annual: 'כמות שנתית',
}

const TONES = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-primary-soft text-primary',
  mute: 'bg-sunken text-muted',
}

export function Pill({ tone = 'mute', children }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  )
}

export function Button({ kind = 'primary', className = '', ...props }) {
  const kinds = {
    primary: 'bg-primary text-primary-ink hover:brightness-110',
    secondary: 'bg-surface text-primary border border-primary hover:bg-primary-soft',
    quiet: 'text-primary hover:bg-primary-soft',
    danger: 'bg-surface text-bad border border-bad hover:bg-bad-soft',
  }
  return (
    <button
      type="button"
      className={`rounded-card px-4 py-2 text-[15px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${kinds[kind]} ${className}`}
      {...props}
    />
  )
}

export function Card({ className = '', children }) {
  return <section className={`card p-5 ${className}`}>{children}</section>
}

/** Marks where a piece of information came from: AI suggestion, a person, or the engine. */
export function Origin({ kind, who }) {
  const map = {
    ai: ['info', 'הוצע על ידי AI'],
    user: ['ok', `אומת על ידי ${who ?? 'משתמש'}`],
    engine: ['mute', 'חושב במנוע הכללים'],
    sim: ['warn', 'הדמיה'],
  }
  const [tone, text] = map[kind]
  return <Pill tone={tone}>{text}</Pill>
}

/**
 * The graduated scale. `parts` are [{kg, cls}] laid from the start edge; the dashed
 * marker shows the limit.
 */
export function Scale({ parts, limitKg, thin = false, label }) {
  const total = parts.reduce((s, p) => s + p.kg, 0)
  const max = Math.max(limitKg, total) * 1.12
  return (
    <div className="pt-1.5" role="img" aria-label={label}>
      <div className={`scale ${thin ? 'thin' : ''}`}>
        {parts.map((p, i) => (
          <i key={i} className={p.cls} style={{ width: `${(p.kg / max) * 100}%` }} />
        ))}
        <span className="limit" style={{ insetInlineStart: `${(limitKg / max) * 100}%` }} />
      </div>
    </div>
  )
}

export function Kg({ value, of }) {
  return (
    <span className="num">
      {fmt(value)}
      {of !== undefined && <span className="text-muted"> מתוך {fmt(of)}</span>} ק״ג
    </span>
  )
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[14px] font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-muted">{hint}</span>}
    </label>
  )
}

export const inputCls =
  'w-full rounded-card border border-line bg-surface px-3 py-2 text-[15px] text-ink placeholder:text-muted'
