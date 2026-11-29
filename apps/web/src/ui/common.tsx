import { useOutletContext } from 'react-router-dom';
import type { PosDatabase } from '../data/db';
import type { Session } from '../data/types';

export interface PosContext { db: PosDatabase; session: Session; apiUp: boolean; refreshCatalog: () => Promise<void> }
export const usePosContext = () => useOutletContext<PosContext>();

export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div>{action}</div>}</div>;
}
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <div className="empty-state"><div className="empty-icon">◇</div><strong>{title}</strong><p>{detail}</p></div>; }
export function ErrorMessage({ children }: { children: React.ReactNode }) { return children ? <div className="form-error" role="alert">{children}</div> : null; }
