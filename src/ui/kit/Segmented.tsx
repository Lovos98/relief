type Option<T extends string> = { value: T; label: string }
type Props<T extends string> = { options: readonly Option<T>[]; value: T; onChange: (v: T) => void; ariaLabel: string }

/** A radio group drawn as one control; the selected segment is the accent block (mockup `.seg`). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel }: Props<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-7 overflow-hidden rounded-md border border-line bg-control text-xs">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={`px-2.5 transition-colors ${o.value === value ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
