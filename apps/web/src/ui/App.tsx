import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { apiUrl, downloadCatalog, request } from '../data/api';
import { openPosDatabase, requestPersistentStorage } from '../data/db';
import { replaceCatalog } from '../data/local-workflows';
import { synchronize } from '../data/sync';
import { useSession } from '../state/session';
import { Dashboard } from './Dashboard';
import { InventoryPage } from './InventoryPage';
import { LoginPage } from './LoginPage';
import { PosPage } from './PosPage';
import { ProductsPage } from './ProductsPage';
import { ReceiptPage } from './ReceiptPage';
import { ReturnsPage } from './ReturnsPage';
import { SalesPage } from './SalesPage';
import { SettingsPage } from './SettingsPage';
import { UsersPage } from './UsersPage';
import { SyncPage } from './SyncPage';

export function usePos() {
  const session = useSession((state) => state.session);
  return useMemo(() => session ? { session, db: openPosDatabase(session.terminal.id) } : null, [session]);
}

function PwaUpdatePrompt() {
  const location = useLocation();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  if (!needRefresh) return null;
  const duringCheckout = location.pathname === '/pos';
  return <div className="update-banner" role="status"><span>A new app version is ready.</span><button disabled={duringCheckout} onClick={() => void updateServiceWorker(true)}>{duringCheckout ? 'Finish checkout first' : 'Update app'}</button></div>;
}

function LoginRoute() {
  const session = useSession((state) => state.session);
  return session ? <Navigate to="/" replace /> : <LoginPage />;
}

function AuthenticatedShell() {
  const session = useSession((state) => state.session);
  const signOut = useSession((state) => state.signOut);
  const pos = usePos();
  const location = useLocation();
  const [online, setOnline] = useState(navigator.onLine);
  const [apiUp, setApiUp] = useState(false);
  const [catalogMessage, setCatalogMessage] = useState('');
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const pendingCount = useLiveQuery(() => pos?.db.outbox.where('status').notEqual('SYNCED').count() ?? 0, [pos?.db], 0);

  const refreshCatalog = useCallback(async () => {
    if (!pos) return;
    const reachable = await fetch(apiUrl('/health'), { cache: 'no-store' }).then((response) => response.ok).catch(() => false);
    setApiUp(reachable);
    if (!reachable) return;
    try {
      const variants = await downloadCatalog(session!.accessToken);
      await replaceCatalog(pos.db, variants);
      setCatalogMessage(`${variants.length.toLocaleString()} variants ready for offline checkout`);
      void synchronize(pos.db, session!.accessToken);
    } catch (error) { setCatalogMessage(error instanceof Error ? error.message : 'Catalog refresh failed'); }
  }, [pos, session]);

  useEffect(() => {
    let active = true;
    void requestPersistentStorage().then((value) => { if (active) setPersistent(value); });
    void refreshCatalog();
    const onOnline = () => { setOnline(true); void refreshCatalog(); };
    const onOffline = () => { setOnline(false); setApiUp(false); };
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline);
    return () => { active = false; window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, [refreshCatalog]);

  if (!session || !pos) return <Navigate to="/login" replace />;
  const navigation = [
    ['/', 'Overview'], ['/pos', 'Checkout'], ['/sales', 'Sales'], ['/returns', 'Returns'], ['/products', 'Products'], ['/inventory', 'Inventory'], ['/users', 'Team'], ['/sync', 'Sync status'], ['/settings', 'Settings'],
  ];
  const isCashier = session.user.role === 'CASHIER';
  return <div className="app-frame">
    <PwaUpdatePrompt />
    <aside className="sidebar">
      <Link className="brand" to="/"><span className="brand-mark">D</span><span>darimac<small>OFFLINE POS</small></span></Link>
      <div className="terminal-chip"><span className={`status-dot ${online && apiUp ? 'good' : 'warn'}`} />{online && apiUp ? 'Connected' : 'Offline mode'}<small>{session.terminal.code}</small></div>
      <nav>{navigation.filter(([path]) => !(isCashier && ['/products', '/inventory', '/users'].includes(path)) && (!(path === '/users') || ['ADMIN', 'MANAGER'].includes(session.user.role))).map(([path, label]) => <Link key={path} to={path} className={location.pathname === path ? 'active' : ''}>{label}{path === '/sync' && pendingCount ? <b className="nav-count">{pendingCount}</b> : null}</Link>)}</nav>
      <div className="sidebar-bottom">
        <div className="sync-mini"><span>{pendingCount} waiting to sync</span><small>{catalogMessage || (persistent === false ? 'Browser storage may be cleared' : 'Terminal data stays on this device')}</small></div>
        <div className="profile-row"><div className="avatar">{session.user.displayName.slice(0, 1)}</div><div><strong>{session.user.displayName}</strong><small>{session.user.role}</small></div><button className="icon-button" aria-label="Sign out" onClick={() => signOut()}>↗</button></div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><span className="eyebrow">DARIMAC CLOTHING</span><span className="topbar-terminal">{session.terminal.name}</span></div><div className="topbar-right"><span className={`connection-label ${apiUp ? 'connected' : ''}`}><i />{apiUp ? 'Cloud connected' : 'Working locally'}</span><span className="topbar-date">{new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium' }).format(new Date())}</span></div></header>
      {!apiUp && <div className="offline-strip">Internet sync is unavailable. Cash sales will save on this terminal and sync when connection returns.</div>}
      {persistent === false && <div className="storage-strip">Browser could not confirm persistent storage. Keep this POS device profile dedicated to the store.</div>}
      <div className="page-content"><Outlet context={{ db: pos.db, session, apiUp, refreshCatalog }} /></div>
    </main>
  </div>;
}

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginRoute />} />
    <Route element={<AuthenticatedShell />}>
      <Route path="/" element={<Dashboard />} />
      <Route path="/pos" element={<PosPage />} />
      <Route path="/receipt/:saleId" element={<ReceiptPage />} />
      <Route path="/sales" element={<SalesPage />} />
      <Route path="/returns" element={<ReturnsPage />} />
      <Route path="/products" element={<ProductsPage />} />
      <Route path="/inventory" element={<InventoryPage />} />
      <Route path="/sync" element={<SyncPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/users" element={<UsersPage />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

export { request };
