import { useCallback, useEffect, useRef, useState } from 'react'

type Props = {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  /** Decimals shown and kept; typed values are rounded to this. */
  decimals?: number
  /** Unit inside the control: `10 m`, `5 mm`, `0 °`. */
  suffix?: string
  disabled?: boolean
  /** Reaches the input, so a `<label htmlFor>` and the E2E tests can find it. */
  id?: string
}

const INITIAL_DELAY = 400, SLOW_DELAY = 150, FAST_DELAY = 50, ACCEL_AFTER = 6
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)

/**
 * Free typing, commit on Enter or blur, Escape reverts, ↑/↓ step, − / + repeat while held (accelerating after six).
 * The unit sits inside the bordered control (frontend rules: "units live inside the control").
 */
export function Stepper({ value, onChange, min, max, step = 1, decimals = 0, suffix, disabled = false, id }: Props) {
  const [draft, setDraft] = useState<string | null>(null)   // null = not editing; the prop value is shown
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(value)
  const repeats = useRef(0)
  useEffect(() => { latest.current = value }, [value])

  const commit = useCallback((raw: number) => {
    if (!Number.isFinite(raw)) return
    const factor = 10 ** decimals
    onChange(clamp(Math.round(raw * factor) / factor, min, max))
  }, [onChange, min, max, decimals])

  const stopRepeat = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    repeats.current = 0
  }, [])
  useEffect(() => stopRepeat, [stopRepeat])   // unmounting while a button is held

  const startRepeat = (dir: 1 | -1) => {
    stopRepeat()   // a second pointer must not leave two chains sharing one `timer.current`
    commit(latest.current + dir * step)
    const tick = () => {
      // At the bound the button re-renders `disabled`, and a disabled button never fires
      // pointerup/pointerleave — without this the repeat timer would run until unmount.
      if (dir === 1 ? latest.current >= max : latest.current <= min) return stopRepeat()
      commit(latest.current + dir * step)
      repeats.current += 1
      timer.current = setTimeout(tick, repeats.current > ACCEL_AFTER ? FAST_DELAY : SLOW_DELAY)
    }
    timer.current = setTimeout(tick, INITIAL_DELAY)
  }

  const shown = draft ?? value.toFixed(decimals)
  const side = 'w-6 shrink-0 select-none text-dim hover:bg-line hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'
  return (
    <div className={`inline-flex h-7 items-stretch overflow-hidden rounded-md border border-line bg-control text-xs focus-within:border-accent ${disabled ? 'opacity-40' : ''}`}>
      <button type="button" tabIndex={-1} aria-label="decrease" className={side} disabled={disabled || value <= min}
        onPointerDown={(e) => { if (e.button === 0) startRepeat(-1) }} onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}>−</button>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={shown}
        className="w-14 bg-transparent text-center tabular-nums text-ink outline-none"
        onFocus={(e) => { setDraft(value.toFixed(decimals)); e.target.select() }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft?.trim()) commit(Number(draft)); setDraft(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { if (draft?.trim()) commit(Number(draft)); setDraft(null); e.currentTarget.blur() }
          else if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setDraft(null); commit(latest.current + step) }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); commit(latest.current - step) }
        }}
      />
      {suffix && <span className="self-center pr-1.5 text-dim">{suffix}</span>}
      <button type="button" tabIndex={-1} aria-label="increase" className={side} disabled={disabled || value >= max}
        onPointerDown={(e) => { if (e.button === 0) startRepeat(1) }} onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}>+</button>
    </div>
  )
}
