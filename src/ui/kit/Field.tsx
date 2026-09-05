import type { ReactNode } from 'react'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-dim">{title}</h4>
      {children}
    </section>
  )
}

/** Label left, control right — the panel's one row shape. `htmlFor` ties the label to a Stepper's input id. */
export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5">
      <label htmlFor={htmlFor} className="text-xs text-dim">{label}</label>
      {children}
    </div>
  )
}

/** §4.2: grey, never editable. */
export function Derived({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5 text-xs text-derived">
      <span>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[11px] leading-snug text-derived">{children}</p>
}
