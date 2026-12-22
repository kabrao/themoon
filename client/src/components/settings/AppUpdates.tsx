import { useEffect, useState } from 'react';
import { cn } from '../../lib/format';
import { Button } from '../ui';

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

/**
 * The app's version and updates, quiet at the bottom of the settings list: "Check for updates"
 * (or "Restart to update" / "Download") in the desktop app, and "Reload" everywhere.
 */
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

  const help = updates
    ? 'The app checks for updates by itself every couple of hours. Press F5 to reload, or Ctrl+F5 to reload and clear the cache.'
    : 'The website updates itself. If something looks stuck, reload it.';
  const link = 'press text-[13.5px] font-medium text-dust hover:text-regolith underline-offset-4 hover:underline disabled:opacity-50 disabled:no-underline';

  return (
    <div className="text-[13.5px] leading-relaxed text-shade" title={help}>
      <div>{updates ? (s ? `TheMoon ${s.current}` : 'TheMoon desktop app') : 'TheMoon website, updates itself'}</div>
      {status ? (
        <div className={cn('mt-0.5', s?.state === 'ready' ? 'text-mint' : s?.state === 'error' ? 'text-rose' : 'text-dust')} aria-live="polite">
          {status}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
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
            <button
              className={link}
              disabled={s?.state === 'checking' || s?.state === 'downloading'}
              onClick={() => {
                setAsked(true);
                updates.check();
              }}
            >
              Check for updates
            </button>
          )
        ) : null}
        <button className={link} onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    </div>
  );
}
