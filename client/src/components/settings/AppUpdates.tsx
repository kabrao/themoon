import { useEffect, useState } from 'react';
import { Button } from '../ui';
import { SectionTitle } from './SettingsShell';

type DesktopUpdate = {
  state: 'idle' | 'checking' | 'downloading' | 'ready' | 'manual' | 'error';
  current: string;
  version: string | null;
  percent: number;
  downloadUrl: string | null;
};
type UpdatesApi = {
  get: () => Promise<DesktopUpdate | null>;
  check: () => void;
  install: () => void;
  onChange: (cb: (s: DesktopUpdate) => void) => () => void;
};

const updates = ((window as any).themoonDesktop as { updates?: UpdatesApi } | undefined)?.updates;

/** Version, "Check for updates" (desktop app) and a reload button, at the bottom of Appearance. */
export function AppUpdates() {
  const [s, setS] = useState<DesktopUpdate | null>(null);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (!updates) return;
    let live = true;
    void updates.get().then((v) => live && setS(v));
    const off = updates.onChange((v) => setS(v));
    return () => {
      live = false;
      off();
    };
  }, []);

  const status = !s
    ? null
    : s.state === 'checking'
      ? 'Checking…'
      : s.state === 'downloading'
        ? `Downloading ${s.version ?? 'the new version'}… ${s.percent}%`
        : s.state === 'ready'
          ? `Version ${s.version} is ready.`
          : s.state === 'manual'
            ? `Version ${s.version} is out. This copy can’t update itself, so download the installer.`
            : s.state === 'error'
              ? 'Couldn’t check for updates. Try again in a bit.'
              : asked
                ? 'You’re up to date.'
                : null;

  return (
    <div className="mt-8">
      <SectionTitle
        sub={
          <>
            {updates && s ? `You have version ${s.current}. ` : ''}
            {updates
              ? 'The app checks for updates by itself every couple of hours. Press F5 to reload, or Ctrl+F5 to reload and clear the cache.'
              : 'The website updates itself. If something looks stuck, reload it.'}
          </>
        }
      >
        {updates ? 'Desktop app' : 'Updates'}
      </SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        {updates ? (
          s?.state === 'ready' ? (
            <Button size="sm" onClick={() => updates.install()}>
              Restart to update
            </Button>
          ) : s?.state === 'manual' && s.downloadUrl ? (
            <Button size="sm" onClick={() => window.open(s.downloadUrl!, '_blank')}>
              Download {s.version}
            </Button>
          ) : (
            <Button
              size="sm"
              loading={s?.state === 'checking'}
              disabled={s?.state === 'downloading'}
              onClick={() => {
                setAsked(true);
                updates.check();
              }}
            >
              Check for updates
            </Button>
          )
        ) : null}
        <Button size="sm" variant="secondary" onClick={() => location.reload()}>
          Reload TheMoon
        </Button>
        {status ? <span className="text-sm text-dust">{status}</span> : null}
      </div>
    </div>
  );
}
