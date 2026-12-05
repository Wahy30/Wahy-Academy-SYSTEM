import type { ReactNode } from 'react';
import './form.css';

/** A presentation container, not an HTML form. Submit/validation stay with the caller. */
export function FormSheet({ children }: { children: ReactNode }) {
  return <div className="wahy-form-sheet">{children}</div>;
}
