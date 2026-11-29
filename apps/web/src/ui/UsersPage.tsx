import { useEffect, useState, type FormEvent } from 'react';
import { request } from '../data/api';
import { usePosContext } from './common';
import { PageHeading } from './common';

interface UserRow { id: string; email: string; displayName: string; active: boolean; userRoles: Array<{ role: { code: string } }> }
export function UsersPage() {
  const { session } = usePosContext(); const [users, setUsers] = useState<UserRow[]>([]); const [displayName, setDisplayName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [role, setRole] = useState('CASHIER'); const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const refresh = async () => setUsers(await request<UserRow[]>('/users', {}, session.accessToken));
  useEffect(() => { void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load users')); }, [session.accessToken]);
  const roleOptions = session.user.role === 'ADMIN' ? ['CASHIER', 'MANAGER', 'ADMIN'] : ['CASHIER', 'MANAGER'];
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await request('/users', { method: 'POST', body: JSON.stringify({ displayName, email, password, role }) }, session.accessToken); setDisplayName(''); setEmail(''); setPassword(''); setMessage('User account created.'); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create user'); }
    finally { setBusy(false); }
  }
  async function setActive(user: UserRow) {
    setError(''); try { await request(`/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ active: !user.active }) }, session.accessToken); await refresh(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update user'); }
  }
  return <>
    <PageHeading eyebrow="ACCESS CONTROL" title="Team accounts" description="Store-scoped users with role-based access. Passwords are stored as Argon2id hashes." />
    <div className="user-page-grid"><section className="surface list-surface"><div className="section-heading"><div><span className="eyebrow">STORE TEAM</span><h2>Users</h2></div></div>{error && <div className="form-error">{error}</div>}{message && <div className="success-message">{message}</div>}
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><strong>{user.displayName}</strong></td><td>{user.email}</td><td>{user.userRoles.map((entry) => entry.role.code).join(', ')}</td><td><span className={`pill ${user.active ? 'pill-good' : 'pill-neutral'}`}>{user.active ? 'Active' : 'Inactive'}</span></td><td className="align-right">{session.user.role === 'ADMIN' && user.id !== session.user.id && <button className="text-button" onClick={() => void setActive(user)}>{user.active ? 'Deactivate' : 'Activate'}</button>}</td></tr>)}</tbody></table></div>
    </section><section className="surface create-form"><span className="eyebrow">NEW LOGIN</span><h2 className="form-title">Add a team member</h2><form className="stack-form" onSubmit={(event) => void create(event)}><label>Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required minLength={2} /></label><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Temporary password<input type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required /><small>At least 12 characters. Share it securely.</small></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value)}>{roleOptions.map((value) => <option key={value}>{value}</option>)}</select></label><button className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button></form></section></div>
  </>;
}
