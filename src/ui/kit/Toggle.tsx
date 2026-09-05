type Props = { checked: boolean; onChange: (checked: boolean) => void; ariaLabel: string; disabled?: boolean }

/** A switch (mockup `.tog`). The visually hidden on/off text keeps colour from being the only signal. */
export function Toggle({ checked, onChange, ariaLabel, disabled = false }: Props) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={ariaLabel} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-[18px] w-[34px] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'bg-accent' : 'bg-line'}`}>
      <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-[left] ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      <span className="sr-only">{checked ? 'on' : 'off'}</span>
    </button>
  )
}
