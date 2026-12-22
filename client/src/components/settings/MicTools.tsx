import { useEffect, useState } from 'react';
import { cn } from '../../lib/format';
import { usePrefs } from '../../lib/prefs';
import { toast } from '../../lib/ui';
import { buildMicChain } from '../../voice/micProcessor';
import { micConstraints, sharedAudioContext, switchDevice } from '../../voice/voice';
import { Button, SwitchRow } from '../ui';

const toLevel = (rms: number) => (rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60)) : 0);

function rmsOf(an: AnalyserNode, buf: Float32Array<ArrayBuffer>) {
  an.getFloatTimeDomainData(buf);
  let sum = 0;
  let peak = 0;
  for (const v of buf) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  return { rms: Math.sqrt(sum / buf.length), peak };
}

function micErrorText(err: unknown) {
  const name = (err as any)?.name;
  if (name === 'NotAllowedError') return 'Microphone access is blocked. Allow it for this site (or in Windows: Settings → Privacy → Microphone).';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'That microphone isn’t plugged in any more. Pick another one.';
  if (name === 'NotReadableError') return 'Another app is holding on to that microphone. Close it and try again.';
  return 'Couldn’t open the microphone.';
}

/**
 * Mic test: runs your mic through the exact same clean-up your friends hear (noise suppression, volume),
 * shows the level, and can play it back to you.
 */
export function MicTest() {
  const [on, setOn] = useState(false);
  const [hear, setHear] = useState(false);
  const [level, setLevel] = useState(0);
  const [dead, setDead] = useState(false);
  const prefs = usePrefs();

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let chain: Awaited<ReturnType<typeof buildMicChain>> | null = null;
    let timer = 0;
    let cancelled = false;
    let out: AudioNode | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
        if (cancelled) return;
        const ctx = sharedAudioContext();
        chain = await buildMicChain(ctx, stream.getAudioTracks()[0], { strongNoise: prefs.strongNoise, gain: prefs.inputGain });
        if (cancelled) return;
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        chain.tail.connect(an);
        // raw input, to tell "silent room" apart from "this device gives us nothing at all"
        const raw = ctx.createAnalyser();
        raw.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(raw);
        if (hear) {
          out = chain.tail;
          chain.tail.connect(ctx.destination);
        }
        const buf = new Float32Array(an.fftSize);
        const rbuf = new Float32Array(raw.fftSize);
        let silentSince = performance.now();
        timer = window.setInterval(() => {
          setLevel(toLevel(rmsOf(an, buf).rms));
          const { peak } = rmsOf(raw, rbuf);
          if (peak > 1e-4) silentSince = performance.now();
          setDead(performance.now() - silentSince > 3000);
        }, 60);
      } catch (err) {
        toast(micErrorText(err), 'error');
        setOn(false);
      }
    })();
    return () => {
      cancelled = true;
      clearInterval(timer);
      try {
        if (out) out.disconnect(sharedAudioContext().destination);
      } catch {
        /* gone */
      }
      chain?.destroy();
      stream?.getTracks().forEach((t) => t.stop());
      setLevel(0);
      setDead(false);
    };
  }, [on, hear, prefs.inputDeviceId, prefs.noiseSuppression, prefs.echoCancellation, prefs.autoGainControl, prefs.strongNoise, prefs.inputGain]);

  return (
    <div>
      {/* fills the column like the input volume slider above it, so the bars and switches end on one edge */}
      <div className="flex items-center gap-4">
        <Button variant="secondary" size="sm" onClick={() => setOn(!on)}>
          {on ? 'Stop test' : 'Test my mic'}
        </Button>
        <div className="flex-1 h-2.5 rounded-full bg-night-0 overflow-hidden" aria-label="Mic level">
          <div className={cn('h-full transition-[width] duration-75', level > 0.85 ? 'bg-rose' : 'bg-mint')} style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      </div>
      {on && dead ? (
        <p className="text-sm text-amber mt-2">This mic isn’t giving us any sound at all. Pick another one above, or use “Find my mic” below.</p>
      ) : on && level > 0.85 ? (
        <p className="text-sm text-rose mt-2">You’re too loud and might sound crackly. Turn the input volume down a bit.</p>
      ) : on ? (
        <p className="text-sm text-dust mt-2">Talk normally. The bar should bounce to around the middle.</p>
      ) : null}
      <div className="mt-2">
        <SwitchRow
          title="Hear myself"
          description="Plays your mic back to you, with the same clean-up your friends hear. Wear headphones, or you’ll get feedback."
          checked={hear}
          onChange={(v) => {
            setHear(v);
            if (v) setOn(true);
          }}
        />
      </div>
    </div>
  );
}

interface Found {
  deviceId: string;
  label: string;
  level: number;
  error?: string;
}

/** Listens to every mic at once for a few seconds and shows which ones actually hear you. */
export function MicFinder() {
  const [state, setState] = useState<'idle' | 'listening' | 'done'>('idle');
  const [found, setFound] = useState<Found[]>([]);
  const current = usePrefs((p) => p.inputDeviceId);

  const run = async () => {
    setState('listening');
    setFound([]);
    try {
      // Ask once so device names show up.
      const first = await navigator.mediaDevices.getUserMedia({ audio: true });
      first.getTracks().forEach((t) => t.stop());
    } catch (err) {
      toast(micErrorText(err), 'error');
      setState('idle');
      return;
    }
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications',
    );
    const ctx = sharedAudioContext();
    type Probe = { d: MediaDeviceInfo; stream?: MediaStream; an?: AnalyserNode; best: number; error?: string };
    const probes: Probe[] = await Promise.all(
      devices.map(async (d): Promise<Probe> => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          });
          const an = ctx.createAnalyser();
          an.fftSize = 1024;
          ctx.createMediaStreamSource(stream).connect(an);
          return { d, stream, an, best: 0 };
        } catch (err) {
          return { d, best: 0, error: micErrorText(err) };
        }
      }),
    );
    const buf = new Float32Array(1024);
    const end = performance.now() + 4000;
    while (performance.now() < end) {
      for (const p of probes) if (p.an) p.best = Math.max(p.best, rmsOf(p.an, buf).rms);
      await new Promise((r) => setTimeout(r, 50));
    }
    for (const p of probes) p.stream?.getTracks().forEach((t) => t.stop());
    setFound(
      probes
        .map((p) => ({ deviceId: p.d.deviceId, label: p.d.label || 'Microphone', level: toLevel(p.best), error: p.error }))
        .sort((a, b) => b.level - a.level),
    );
    setState('done');
  };

  return (
    <div className="mt-4">
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="sm" onClick={() => void run()} loading={state === 'listening'}>
          {state === 'listening' ? 'Keep talking…' : 'Find my mic'}
        </Button>
        <span className="text-[14.5px] text-dust">{state === 'listening' ? 'Say something for a few seconds.' : 'Not sure which one is yours? Press this and talk for 4 seconds.'}</span>
      </div>
      {found.length ? (
        <div className="mt-3 divide-y divide-white/5 rounded-xl bg-night-1">
          {found.map((f, i) => (
            <div key={f.deviceId} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm truncate">
                  {f.label}
                  {i === 0 && f.level > 0.3 ? <span className="ml-2 text-xs text-mint">Heard you best</span> : null}
                </div>
                {f.error ? (
                  <div className="text-xs text-shade">{f.error}</div>
                ) : (
                  <div className="h-1.5 mt-1 rounded-full bg-night-0 overflow-hidden">
                    <div className="h-full bg-mint" style={{ width: `${Math.round(f.level * 100)}%` }} />
                  </div>
                )}
              </div>
              {current === f.deviceId ? (
                <span className="text-xs text-dust">In use</span>
              ) : (
                <Button size="sm" variant={i === 0 && f.level > 0.3 ? 'primary' : 'secondary'} disabled={!!f.error} onClick={() => void switchDevice('audioinput', f.deviceId)}>
                  Use this
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
