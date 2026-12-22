import { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';

/** What the desktop app (1.2.0 and newer) reports about updates. */
type DesktopUpdate = {
  state: 'idle' | 'checking' | 'downloading' | 'ready' | 'manual' | 'error';
  current: string;
  version: string | null;
  percent: number;
  downloadUrl: string | null;
};
type UpdatesApi = {
  get: () => Promise<DesktopUpdate | null>;
  install: () => void;
  onChange: (cb: (s: DesktopUpdate) => void) => () => void;
};

const desktop = (window as any).themoonDesktop as { updates?: UpdatesApi } | undefined;
const FEED = '/downloads/desktop';

/** Is version a newer than version b? (plain x.y.z numbers) */
export function isNewer(a: string, b: string) {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

/** The newest desktop version on this server, from the updater's latest.yml. */
async function fetchLatest(): Promise<{ version: string; url: string } | null> {
  try {
    const res = await fetch(`${FEED}/latest.yml`, { cache: 'no-store' });
    if (!res.ok) return null;
    const yml = await res.text();
    const version = yml.match(/^version:\s*['"]?([^'"\s]+)/m)?.[1];
    const file = yml.match(/^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m)?.[1];
    return version && file ? { version, url: `${FEED}/${encodeURIComponent(file)}` } : null;
  } catch {
    return null;
  }
}

/**
 * The "new version" bar at the top of the app.
 * - Desktop app that can update itself: downloads quietly, then "Restart to update".
 * - Older desktop app, or the zip copy: "Download" opens the new installer.
 * - Website on a Windows computer: a one-time note that the desktop app has a new version.
 */
export function UpdateBanner() {
  const [notice, setNotice] = useState<
    { kind: 'restart'; version: string } | { kind: 'download'; version: string; url: string; web: boolean } | null
  >(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const updates = desktop?.updates;
    if (updates) {
      const apply = (s: DesktopUpdate | null) => {
        if (cancelled || !s) return;
        if (s.state === 'ready' && s.version) setNotice({ kind: 'restart', version: s.version });
        else if (s.state === 'manual' && s.version && s.downloadUrl) setNotice({ kind: 'download', version: s.version, url: s.downloadUrl, web: false });
      };
      void updates.get().then(apply);
      const off = updates.onChange(apply);
      return () => {
        cancelled = true;
        off();
      };
    }

    // Desktop apps from before 1.2.0 can't update themselves; their user agent says "TheMoon/1.1.0".
    const oldDesktop = desktop ? navigator.userAgent.match(/TheMoon\/(\d+\.\d+\.\d+)/)?.[1] : undefined;
    const windowsWeb = !desktop && /Windows NT/.test(navigator.userAgent);
    if (!oldDesktop && !windowsWeb) return;
    const check = async () => {
      const latest = await fetchLatest();
      if (cancelled || !latest) return;
      if (oldDesktop && isNewer(latest.version, oldDesktop)) setNotice({ kind: 'download', ...latest, web: false });
      if (windowsWeb && localStorage.getItem('themoon:desktop-seen') !== latest.version) setNotice({ kind: 'download', ...latest, web: true });
    };
    void check();
    const timer = window.setInterval(check, 2 * 60 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  if (!notice || dismissed) return null;

  const close = () => {
    if (notice.kind === 'download' && notice.web) localStorage.setItem('themoon:desktop-seen', notice.version);
    setDismissed(true);
  };

  return (
    <div className="shrink-0 flex items-center justify-center gap-3 bg-night-2 border-b border-[var(--line)] text-dust text-[14.5px] min-h-11 py-1.5 px-3">
      {notice.kind === 'restart' ? (
        <>
          <RefreshCw size={15} className="shrink-0 text-shade" />
          <span className="truncate">TheMoon {notice.version} is ready.</span>
          <button type="button" className="btn-moon press shrink-0 h-8 px-3.5 rounded-full text-[14.5px]" onClick={() => desktop?.updates?.install()}>
            Restart to update
          </button>
        </>
      ) : (
        <>
          <Download size={15} className="shrink-0 text-shade" />
          <span className="truncate">
            {notice.web ? `TheMoon for Windows ${notice.version} is out.` : `A new version of TheMoon is out (${notice.version}).`}
          </span>
          <a className="btn-moon press shrink-0 inline-flex items-center h-8 px-3.5 rounded-full text-[14.5px]" href={notice.url} target="_blank" rel="noreferrer" download>
            {notice.web ? 'Get it for Windows' : 'Download and install'}
          </a>
        </>
      )}
      <button type="button" className="ml-1 w-8 h-8 grid place-items-center rounded-control text-shade hover:text-regolith hover:bg-night-4 transition-colors" onClick={close} aria-label="Hide">
        <X size={15} />
      </button>
    </div>
  );
}
