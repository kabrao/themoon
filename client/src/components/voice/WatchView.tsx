// Watch together, on screen: the page sits in the call where a stream would, with a slim bar above it
// that says what's on and who has the remote.
import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Hand, LogOut, Maximize2, Play, RotateCw, Square } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { desktopWatch, forgetSignIns, fullScreenCopy, joinWatch, leaveWatch, placeCopy, reloadCopy, setFriendsControl, startWatch, useWatch, wakeCopy } from '../../voice/watch';
import { Button, Input, Popover, Switch, Tooltip } from '../ui';

export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The "watch together" popover from the call buttons: paste a link, press start. */
export function WatchMenu({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const go = async () => {
    setBusy(true);
    const err = await startWatch(url);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };
  return (
    <Popover anchor={anchor} onClose={onClose} side="top" align="center">
      <form
        className="w-[340px] max-w-[calc(100vw-24px)] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <div className="flex items-center gap-2 text-[15px] font-semibold text-snow mb-1">
          <Clapperboard size={17} className="text-moon" /> Watch together
        </div>
        <p className="text-[13px] text-dust mb-3">Paste the page with the video. Everyone in the call gets their own copy, and it plays in step with yours.</p>
        <Input autoFocus value={url} onChange={(e) => (setUrl(e.target.value), setError(null))} placeholder="https://..." aria-label="Page address" />
        {error ? <div className="text-[13px] text-rose mt-2">{error}</div> : null}
        <p className="text-[12px] text-shade mt-2">
          Works with most video sites. Netflix and other paid services block it. Ads are blocked or skipped when possible, and you can sign in to your own account (YouTube Premium, say) right in the page: it stays signed in on this computer.
        </p>
        <Button type="submit" className="w-full mt-3" loading={busy} disabled={!url.trim()}>
          Start watching
        </Button>
        {desktopWatch()?.forgetSignIns ? (
          <button type="button" onClick={() => (forgetSignIns(), setError(null), setForgot(true))} className="mt-2 w-full text-center text-[12px] text-shade hover:text-regolith">
            {forgot ? 'Signed out of every site here.' : 'Sign out of every site in watch together'}
          </button>
        ) : null}
      </form>
    </Popover>
  );
}

/**
 * Keeps the desktop app's page lined up with `box`, and hides it while something (a menu, a dialog)
 * sits on top of that spot: the page is drawn above everything on this page, so it would cover them.
 */
function usePlacement(box: React.RefObject<HTMLDivElement | null>, on: boolean) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!on) return;
    let last = '';
    const check = () => {
      const el = box.current;
      if (!el || document.hidden) return;
      const r = el.getBoundingClientRect();
      // something on top? look at a few spots inside the box
      let hidden = false;
      for (const fx of [0.2, 0.5, 0.8])
        for (const fy of [0.2, 0.5, 0.8]) {
          const top = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
          if (top && !el.contains(top)) hidden = true;
        }
      setCovered(hidden);
      const key = hidden ? 'hidden' : `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      if (key === last) return;
      last = key;
      placeCopy(hidden ? null : r);
    };
    check();
    const id = window.setInterval(check, 150);
    window.addEventListener('resize', check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', check);
      placeCopy(null);
    };
  }, [box, on]);
  return covered;
}

/** The big spot of the call while someone is watching something. */
export function WatchView({ guildId }: { guildId: string | null }) {
  const w = useWatch((s) => s);
  const me = useStore((s) => s.me?.id ?? null);
  const host = useStore((s) => (w.session ? displayName(s, w.session.hostId, guildId) : ''));
  const box = useRef<HTMLDivElement>(null);
  const session = w.session;
  const leader = !!session && session.hostId === me;
  const covered = usePlacement(box, !!session && w.joined);
  if (!session) return null;
  const desktop = !!desktopWatch();
  const site = siteName(w.joined ? w.url || session.url : session.url);
  const title = (w.joined && w.title) || session.title || site;

  return (
    <div className="relative h-full min-h-0 flex flex-col rounded-card overflow-hidden bg-night-1 ring-1 ring-white/[0.06]">
      <div className="h-12 shrink-0 flex items-center gap-3 px-3 bg-night-2/90">
        <Clapperboard size={17} className="text-moon shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium text-snow truncate">{title}</div>
          <div className="text-[12px] text-dust truncate">
            {site} · {leader ? 'you have the remote' : `${host} has the remote`}
            {session.allowControl && !leader ? ', and you can use it too' : ''}
          </div>
        </div>
        {w.joined && w.video?.ad ? (
          <span className="text-[12px] text-shade shrink-0">{leader ? 'Ad playing, everyone waits…' : 'Ad playing, you’ll catch up after…'}</span>
        ) : w.joined && w.signingIn ? (
          <span className="text-[12px] text-shade shrink-0">Signing in (only on your copy)…</span>
        ) : w.joined && !leader && w.drift != null && Math.abs(w.drift) > 1.5 ? (
          <span className="text-[12px] text-shade shrink-0">catching up…</span>
        ) : null}
        {w.joined && w.video?.asleep ? (
          <Button size="sm" variant="secondary" onClick={wakeCopy}>
            <Play size={14} /> Press play
          </Button>
        ) : null}
        {leader ? (
          <label className="flex items-center gap-2 text-[13px] text-regolith shrink-0 cursor-pointer">
            <Hand size={15} className="text-dust" />
            <span className="hidden md:inline">Let friends control</span>
            <Switch checked={session.allowControl} onChange={setFriendsControl} label="Let friends control" />
          </label>
        ) : null}
        {w.joined && desktopWatch()?.fullScreen ? (
          <Tooltip label="Full screen (Esc to leave)">
            <button aria-label="Full screen" onClick={() => fullScreenCopy(true)} className="press w-8 h-8 rounded-full flex items-center justify-center text-dust hover:text-snow hover:bg-night-4 shrink-0">
              <Maximize2 size={15} />
            </button>
          </Tooltip>
        ) : null}
        {w.joined ? (
          <Tooltip label="Reload the page">
            <button aria-label="Reload the page" onClick={reloadCopy} className="press w-8 h-8 rounded-full flex items-center justify-center text-dust hover:text-snow hover:bg-night-4 shrink-0">
              <RotateCw size={15} />
            </button>
          </Tooltip>
        ) : null}
        {w.joined ? (
          <Button size="sm" variant={leader ? 'danger' : 'secondary'} onClick={leaveWatch}>
            {leader ? <Square size={13} /> : <LogOut size={14} />} {leader ? 'Stop' : 'Leave'}
          </Button>
        ) : null}
      </div>

      {w.joined ? (
        <div ref={box} className="relative flex-1 min-h-0 bg-black">
          {/* the desktop app draws the page right here; this only shows while it's covered or loading */}
          <div className="absolute inset-0 flex items-center justify-center text-[13px] text-shade text-center px-6">
            {w.error ? (
              <div>
                <div className="text-regolith mb-2">{w.error}</div>
                <Button size="sm" variant="secondary" onClick={reloadCopy}>
                  <RotateCw size={14} /> Reload
                </Button>
              </div>
            ) : covered ? (
              'The page is behind this menu.'
            ) : (
              'Opening the page…'
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex items-center justify-center p-6 text-center sky">
          <div className="max-w-sm">
            <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-moon/15 flex items-center justify-center">
              <Clapperboard size={26} className="text-moon" />
            </div>
            <div className="text-[17px] font-semibold text-snow mb-1">{leader ? 'You’re showing this' : `${host} is watching something`}</div>
            <div className="text-[14px] text-dust mb-4 break-words">{title}</div>
            {desktop ? (
              <Button onClick={leader ? () => void startWatch(session.url) : joinWatch}>
                <Play size={15} /> Watch together
              </Button>
            ) : (
              <div className={cn('text-[13px] text-shade')}>
                Watching together needs the newest TheMoon desktop app.{' '}
                <a className="text-moon hover:underline" href="/downloads/desktop/latest">
                  Get it here
                </a>
                .
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
