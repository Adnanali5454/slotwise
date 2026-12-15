import type { ReactNode } from "react"

/** The public booking page's headline block. Styled by app/book/theme.css. */
export function PageHero({ eyebrow, title, lede, actions, className = "" }: { eyebrow?: string; title: ReactNode; lede?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={`hero ${className}`.trim()}>
      <div className="wrap">
        {eyebrow && <p className="hero__eyebrow">{eyebrow}</p>}
        <h1 className="hero__title">{title}</h1>
        {lede && <p className="hero__lede">{lede}</p>}
        {actions && <div className="hero__actions">{actions}</div>}
      </div>
    </header>
  )
}
