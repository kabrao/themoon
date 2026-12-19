import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { Button, Spinner } from './components/ui';
import { ApiError, get, onUnauthorized } from './lib/api';
import { loggedIn, loggedOut, useSession } from './lib/session';
import { setConfig, useStore } from './lib/store';
import type { AppConfig, SelfUser } from './lib/types';
import { AuthPage } from './pages/AuthPage';
import { InvitePage } from './pages/InvitePage';
import { ResetPage } from './pages/ResetPage';
import { MoonMark } from './components/Avatar';

export default function App() {
  const status = useSession((s) => s.status);
  const config = useStore((s) => s.config);
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await get<AppConfig>('/config');
        if (cancelled) return;
        setConfig(cfg);
        document.title = cfg.appName;
      } catch {
        useSession.setState({ status: 'error' });
        return;
      }
      try {
        const me = await get<SelfUser>('/users/@me');
        if (!cancelled) loggedIn(me);
      } catch (err) {
        if (!cancelled) useSession.setState({ status: err instanceof ApiError && err.status === 401 ? 'anon' : 'error' });
      }
    })();
    const off = onUnauthorized(() => {
      if (useSession.getState().status === 'authed') loggedOut();
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  // When the server is briefly down (like during an update), keep retrying on our own.
  useEffect(() => {
    if (status !== 'error') return;
    const timer = window.setTimeout(() => window.location.reload(), 5000);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (status === 'loading') {
    return (
      <div className="sky h-full flex flex-col items-center justify-center gap-6">
        <span className="drift">
          <MoonMark size={72} glow />
        </span>
        <Spinner className="text-shade" />
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="sky h-full flex flex-col items-center justify-center gap-4 text-center px-6">
        <span className="drift">
          <MoonMark size={72} glow />
        </span>
        <h1 className="font-display text-[28px] leading-tight font-semibold">Can’t reach the server</h1>
        <p className="text-dust max-w-sm">The app couldn’t connect. It keeps trying on its own every few seconds. If it doesn’t come back, check your internet, or ask whoever runs the server if it’s up.</p>
        <Button variant="secondary" onClick={() => location && window.location.reload()}>
          Try again
        </Button>
      </div>
    );
  }

  const next = encodeURIComponent(location.pathname + location.search);
  return (
    <Routes>
      <Route path="/invite/:code" element={<InvitePage />} />
      <Route path="/reset/:token" element={<ResetPage />} />
      {status === 'anon' ? (
        <>
          <Route path="/login" element={<AuthPage mode={config?.needsSetup ? 'setup' : 'login'} />} />
          <Route path="/register" element={<AuthPage mode={config?.needsSetup ? 'setup' : 'register'} />} />
          <Route path="*" element={<Navigate to={location.pathname === '/' ? '/login' : `/login?next=${next}`} replace />} />
        </>
      ) : (
        <>
          <Route path="/channels/*" element={<AppShell />} />
          <Route path="*" element={<Navigate to="/channels/@me" replace />} />
        </>
      )}
    </Routes>
  );
}
