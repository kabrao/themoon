import { useEffect, type ReactNode } from 'react';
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
      <MoonScreen>
        <Spinner className="text-shade" />
      </MoonScreen>
    );
  }
  if (status === 'error') {
    return (
      <MoonScreen>
        <h1 className="font-display text-[28px] leading-tight font-semibold">Can’t reach the server</h1>
        <p className="text-dust max-w-sm">The app couldn’t connect. It keeps trying on its own every few seconds. If it doesn’t come back, check your internet, or ask whoever runs the server if it’s up.</p>
        <Button variant="secondary" onClick={() => location && window.location.reload()}>
          Try again
        </Button>
      </MoonScreen>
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

/** Loading and "can't reach the server" share this: the moon sits in the same spot on both, and whatever goes
 *  under it (a spinner or the error text) hangs below it, so going from one to the other doesn't move the moon. */
function MoonScreen({ children }: { children: ReactNode }) {
  return (
    <div className="sky h-full relative overflow-y-auto">
      <div className="absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2">
        <span className="drift block">
          <MoonMark size={72} glow />
        </span>
      </div>
      <div className="absolute inset-x-0 top-[calc(38%+60px)] flex flex-col items-center gap-4 text-center px-6 pb-6">{children}</div>
    </div>
  );
}
