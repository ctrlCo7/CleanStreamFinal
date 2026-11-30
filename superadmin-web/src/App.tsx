import { useEffect, useState } from 'react';
import { Layout, ROUTES, Route } from './components/Layout';
import { LogoMark } from './components/Icons';
import { useAuth } from './lib/auth';
import { DataProvider } from './lib/data';
import { CrewRequestsProvider } from './lib/crewRequestsData';
import { Accounts } from './pages/Accounts';
import { Approvals } from './pages/Approvals';
import { AuditLog } from './pages/AuditLog';
import { CrewRequests } from './pages/CrewRequests';
import { Login } from './pages/Login';

// The Super Admin manages accounts only: Accounts, staff ID approvals, crew account requests
// and the audit log of account changes. "#/approvals" opens a page directly.
const readRoute = (): Route => {
  const name = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  return (ROUTES as string[]).includes(name) ? (name as Route) : 'accounts';
};

export function App() {
  const { state } = useAuth();
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (state.status === 'loading') {
    return <div className="splash"><LogoMark size={56} /><p className="muted">Loading…</p></div>;
  }
  if (state.status === 'signed-out') return <Login />;

  return (
    <DataProvider>
      <CrewRequestsProvider>
        <Layout route={route}>
          {route === 'accounts' && <Accounts />}
          {route === 'approvals' && <Approvals />}
          {route === 'requests' && <CrewRequests />}
          {route === 'audit' && <AuditLog />}
        </Layout>
      </CrewRequestsProvider>
    </DataProvider>
  );
}
