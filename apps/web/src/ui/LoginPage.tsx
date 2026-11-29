import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { login as apiLogin } from '../data/api';
import { bootstrapLocalSession } from '../data/bootstrap';
import { openPosDatabase } from '../data/db';
import { useSession } from '../state/session';

const DEMO_TERMINALS: Record<string, { id: string; name: string }> = {
  T01: { id: '10000000-0000-4000-8000-000000000002', name: 'Front Counter' },
  T02: { id: '10000000-0000-4000-8000-000000000003', name: 'Fitting Room Counter' },
};

export function LoginPage() {
  const [email, setEmail] = useState('admin@darimac.local');
  const [password, setPassword] = useState('');
  const [terminalChoice, setTerminalChoice] = useState('T01');
  const [customTerminalId, setCustomTerminalId] = useState('');
  const [terminalSecret, setTerminalSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setSession = useSession((state) => state.setSession);
  const navigate = useNavigate();

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const terminal = DEMO_TERMINALS[terminalChoice];
      const terminalId = terminalChoice === 'CUSTOM' ? customTerminalId.trim() : terminal?.id;
      if (!terminalId) throw new Error('Enter the registered terminal ID.');
      const session = await apiLogin(email, password, terminalId, terminalSecret);
      await bootstrapLocalSession(openPosDatabase(session.terminal.id), session, session.accessToken);
      setSession(session);
      navigate('/', { replace: true });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign in failed'); }
    finally { setBusy(false); }
  }

  return <div className="login-shell">
    <div className="login-art"><div className="login-brand"><span className="brand-mark">D</span><span>darimac<small>OFFLINE POS</small></span></div><div className="login-art-copy"><span className="eyebrow">BUILT FOR THE SHOP FLOOR</span><h1>Every sale,<br />even offline.</h1><p>A reliable checkout, built around the way your store works.</p></div><div className="login-art-note">Your sales stay on this terminal until the cloud confirms them.</div></div>
    <div className="login-panel"><form className="login-form" onSubmit={(event) => void submit(event)}>
      <span className="eyebrow">WELCOME BACK</span><h2>Sign in to your store</h2><p className="muted">Use your cashier account and registered POS terminal.</p>
      <label>Email address<input autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label>Password<input autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      <label>Terminal<select value={terminalChoice} onChange={(event) => setTerminalChoice(event.target.value)}><option value="T01">T01 · Front Counter</option><option value="T02">T02 · Fitting Room Counter</option><option value="CUSTOM">Other registered terminal</option></select></label>
      {terminalChoice === 'CUSTOM' && <label>Terminal ID<input value={customTerminalId} onChange={(event) => setCustomTerminalId(event.target.value)} placeholder="UUID from terminal setup" required /></label>}
      <label>Terminal setup secret<input autoComplete="off" type="password" value={terminalSecret} onChange={(event) => setTerminalSecret(event.target.value)} required /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="button button-primary button-wide" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="login-footnote">First sign-in needs a connection. After catalog setup, cash checkout can continue offline.</p>
    </form></div>
  </div>;
}
