import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, useId } from 'react';

/** Shared staff-app building blocks (admin now, outlet console later). Plain elements plus styles.css; no design system yet. */

export function Button({ variant = 'primary', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  return <button type="button" {...p} className={`ui-btn ui-btn-${variant} ${p.className ?? ''}`} />;
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="ui-field">
      <span>{label}</span>
      <input {...p} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Select({ label, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  // Label beside, not around, the select: a wrapping label would fold the option texts into its name.
  return (
    <div className="ui-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} {...p}>{children}</select>
    </div>
  );
}

export const Card = ({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <section className="ui-card">
    {(title || actions) && <header><h2>{title}</h2><div>{actions}</div></header>}
    {children}
  </section>
);

export const ErrorText = ({ error }: { error?: string | null }) => (error ? <p role="alert" className="ui-error">{error}</p> : null);

export function Shell({ brand, nav, current, onSignOut, children }: { brand: string; nav: Array<{ href: string; label: string }>; current: string; onSignOut: () => void; children: ReactNode }) {
  return (
    <div className="ui-shell">
      <nav aria-label="Main">
        <strong>{brand}</strong>
        <ul>{nav.map((n) => <li key={n.href}><a href={n.href} aria-current={current.startsWith(n.href) ? 'page' : undefined}>{n.label}</a></li>)}</ul>
        <Button variant="secondary" onClick={onSignOut}>Sign out</Button>
      </nav>
      <main>{children}</main>
    </div>
  );
}

/** Paise to "₹1,234.50". */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
