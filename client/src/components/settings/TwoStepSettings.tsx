import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Download, KeyRound, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { cn } from '../../lib/format';
import { getState, setMe } from '../../lib/store';
import { copyText, toast } from '../../lib/ui';
import { Button, Field, Input, Spinner } from '../ui';
import { Card, SectionTitle } from './SettingsShell';

interface MfaInfo {
  enabled: boolean;
  backupCodesLeft: number;
}
interface SetupInfo {
  secret: string;
  otpauthUrl: string;
  qrSvg: string;
}

function markMe(enabled: boolean) {
  const me = getState().me;
  if (me) setMe({ ...me, mfaEnabled: enabled });
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([`TheMoon backup codes. Each one works once.\n\n${text}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'themoon-backup-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Card className="pop-in">
      <div className="flex items-center gap-2 font-semibold">
        <KeyRound size={18} className="text-moon" /> Save your backup codes
      </div>
      <p className="text-sm text-dust mt-1">
        If you lose your phone, each of these codes logs you in once. Keep them somewhere safe, like a password manager. You won’t see them again.
      </p>
      <div className="grid grid-cols-2 gap-2 mt-4 stagger">
        {codes.map((c) => (
          <code key={c} className="font-mono text-[15px] text-center py-2 rounded-lg bg-night-0 border border-white/[0.06] tracking-wider">
            {c}
          </code>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <Button variant="secondary" size="sm" onClick={() => void copyText(text, 'Backup codes copied')}>
          <Copy size={15} /> Copy
        </Button>
        <Button variant="secondary" size="sm" onClick={download}>
          <Download size={15} /> Download
        </Button>
        <Button size="sm" className="ml-auto" onClick={onDone}>
          I saved them
        </Button>
      </div>
    </Card>
  );
}

/** Password + code form, used to turn two-step login off or to make new backup codes. */
function ConfirmForm({ label, danger, onSubmit, onCancel }: { label: string; danger?: boolean; onSubmit: (password: string, code: string) => Promise<void>; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(password, code.trim());
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="slide-up space-y-3 mt-4 max-w-md">
      <Field label="Your password">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
      </Field>
      <Field label="Code from your app, or a backup code">
        <Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="text" required className="font-mono tracking-widest" />
      </Field>
      {error ? <p className="text-sm text-rose">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy} disabled={!password || !code.trim()}>
          {label}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function TwoStepSettings() {
  const [info, setInfo] = useState<MfaInfo | null>(null);
  const [step, setStep] = useState<'idle' | 'password' | 'scan' | 'codes' | 'disable' | 'regen'>('idle');
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    get<MfaInfo>('/users/@me/mfa')
      .then(setInfo)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    void load();
  }, []);

  const startSetup = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSetup(await post<SetupInfo>('/users/@me/mfa/setup', { password }));
      setPassword('');
      setStep('scan');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e?: FormEvent, value = code) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ enabled: true; backupCodes: string[] }>('/users/@me/mfa/enable', { code: value.trim() });
      markMe(true);
      setCodes(r.backupCodes);
      setSetup(null);
      setCode('');
      setStep('codes');
      toast('Two-step login is on', 'success');
      void load();
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setStep('idle');
    setError(null);
    setPassword('');
    setCode('');
  };

  return (
    <>
      <SectionTitle sub="Even if someone learns your password, they can’t log in without your phone.">Two-step login</SectionTitle>

      {!info ? (
        error ? (
          <p className="text-sm text-rose">{error}</p>
        ) : (
          <div className="py-6 flex justify-center text-shade">
            <Spinner />
          </div>
        )
      ) : step === 'codes' ? (
        <BackupCodes codes={codes} onDone={reset} />
      ) : (
        <Card>
          <div className="flex items-center gap-4">
            <span
              className={cn(
                'w-12 h-12 rounded-card flex items-center justify-center shrink-0 transition-colors duration-500',
                info.enabled ? 'bg-mint/12 text-mint ring-1 ring-mint/30' : 'bg-night-4 text-dust',
              )}
            >
              {info.enabled ? <ShieldCheck size={24} /> : <ShieldOff size={24} />}
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{info.enabled ? 'On' : 'Off'}</div>
              <div className="text-sm text-dust">
                {info.enabled
                  ? `You’ll need a code from your authenticator app when you log in. ${info.backupCodesLeft} backup ${info.backupCodesLeft === 1 ? 'code' : 'codes'} left.`
                  : 'Use an app like Google Authenticator, Microsoft Authenticator, 2FAS or Aegis.'}
              </div>
            </div>
            {step === 'idle' ? (
              info.enabled ? null : (
                <Button onClick={() => setStep('password')}>Turn on</Button>
              )
            ) : null}
          </div>

          {info.enabled && step === 'idle' ? (
            <div className="flex flex-wrap gap-2 mt-4">
              <Button variant="secondary" size="sm" onClick={() => setStep('regen')}>
                <KeyRound size={15} /> New backup codes
              </Button>
              <Button variant="ghost" size="sm" className="text-rose hover:text-rose" onClick={() => setStep('disable')}>
                Turn off
              </Button>
            </div>
          ) : null}

          {step === 'password' ? (
            <form onSubmit={startSetup} className="slide-up space-y-3 mt-5 max-w-md">
              <Field label="Your password" hint="To make sure it’s really you.">
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
              </Field>
              {error ? <p className="text-sm text-rose">{error}</p> : null}
              <div className="flex gap-2">
                <Button type="submit" loading={busy} disabled={!password}>
                  Continue
                </Button>
                <Button type="button" variant="ghost" onClick={reset}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}

          {step === 'scan' && setup ? (
            <div className="slide-up mt-5 grid gap-6 sm:grid-cols-[auto_1fr] items-start">
              <div className="w-[184px] h-[184px] p-3 rounded-card bg-snow mx-auto [&_svg]:w-full [&_svg]:h-full" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} aria-label="QR code for your authenticator app" />
              <div className="min-w-0 space-y-3">
                <div>
                  <div className="font-medium">1. Scan this with your authenticator app</div>
                  <p className="text-sm text-dust mt-0.5">Can’t scan it? Type this key in instead:</p>
                  <button
                    type="button"
                    onClick={() => void copyText(setup.secret, 'Key copied')}
                    className="press mt-1.5 max-w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-night-0 border border-white/[0.06] font-mono text-sm break-all text-left hover:border-white/15"
                  >
                    {setup.secret.replace(/(.{4})/g, '$1 ').trim()} <Copy size={14} className="shrink-0 text-shade" />
                  </button>
                  <a href={setup.otpauthUrl} className="md:hidden mt-2 flex items-center gap-1.5 text-sm text-sky hover:underline">
                    <Smartphone size={14} /> Open in my authenticator app
                  </a>
                </div>
                <form onSubmit={(e) => void enable(e)}>
                  <div className="font-medium">2. Enter the 6-digit code it shows</div>
                  <div className="flex gap-2 mt-2 max-w-xs">
                    <Input
                      value={code}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setCode(v);
                        if (v.length === 6) void enable(undefined, v);
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      autoFocus
                      className="font-mono text-lg tracking-[0.35em] text-center"
                      aria-label="6-digit code"
                    />
                    <Button type="submit" loading={busy} disabled={code.length !== 6}>
                      Turn on
                    </Button>
                  </div>
                  {error ? <p className="text-sm text-rose mt-2">{error}</p> : null}
                </form>
                <button type="button" className="text-sm text-dust hover:text-regolith" onClick={reset}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {step === 'disable' ? (
            <ConfirmForm
              label="Turn off two-step login"
              danger
              onCancel={reset}
              onSubmit={async (pw, c) => {
                await post('/users/@me/mfa/disable', { password: pw, code: c });
                markMe(false);
                toast('Two-step login is off');
                reset();
                await load();
              }}
            />
          ) : null}

          {step === 'regen' ? (
            <ConfirmForm
              label="Make new codes"
              onCancel={reset}
              onSubmit={async (pw, c) => {
                const r = await post<{ backupCodes: string[] }>('/users/@me/mfa/backup-codes', { password: pw, code: c });
                setCodes(r.backupCodes);
                setStep('codes');
                await load();
              }}
            />
          ) : null}
        </Card>
      )}
    </>
  );
}
