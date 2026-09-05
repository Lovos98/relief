import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' }

const STYLE = {
  default: 'bg-control text-ink border-line hover:border-dim',
  primary: 'bg-accent text-white border-accent hover:bg-accent-strong',
} as const

/** gridplanner's Button on the relief tokens. Native `disabled` styling: opacity, not a colour change alone. */
export function Button({ variant = 'default', className = '', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      {...props}
      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${STYLE[variant]} ${className}`}
    />
  )
}
