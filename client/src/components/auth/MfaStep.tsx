import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { ApiError, errorMessage, post } from '../../lib/api';
import type { SelfUser } from '../../lib/types';
import { toast } from '../../lib/ui';
import { Button, Input } from '../ui';

/**
 * Second step of logging in, for accounts with two-step login on.
 * Takes the ticket the password step gave us and trades it (plus a code) for a session.
 */
export function MfaStep({ ticket, onDone, onBack }: { ticket: string; onDone: (u: SelfUser) => void; onBack: (message?: string) => void }) {
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent, value = code) => {
    e?.preventDefault();
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ user: SelfUser; usedBackupCode: boolean }>('/auth/login/mfa', { ticket, code: value.trim() });
      if (r.usedBackupCode) toast('You used a backup code. Each one works only once.', 'info');
      onDone(r.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'mfa_ticket_expired') {
        onBack('That took too long. Enter your password again.');
        return;
      }
      setError(errorMessage(err));
      setCode('');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="view-in space-y-4">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-card bg-moon/10 ring-1 ring-moon/25 text-moon flex items-center justify-center shrink-0">
          {backup ? <KeyRound size={21} /> : <ShieldCheck size={21} />}
        </span>
        <div>
          <h2 className="font-display text-[24px] leading-tight font-semibold">Two-step login</h2>
          <p className="text-dust text-sm">{backup ? 'Enter one of your backup codes.' : 'Enter the 6-digit code from your authenticator app.'}</p>
        </div>
      </div>
      {backup ? (
        <Input
          key="backup"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="xxxx-xxxx"
          autoFocus
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          className="h-12 text-lg text-center font-mono tracking-widest"
          aria-label="Backup code"
        />
      ) : (
        <Input
          key="totp"
          value={code}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCode(v);
            if (v.length === 6) void submit(undefined, v);
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          autoFocus
          className="h-14 text-2xl text-center font-mono tracking-[0.5em]"
          aria-label="6-digit code"
        />
      )}
      {error ? <p className="text-sm text-rose">{error}</p> : null}
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!code.trim()}>
        Log in
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="text-dust hover:text-regolith inline-flex items-center gap-1" onClick={() => onBack()}>
          <ArrowLeft size={14} /> Back
        </button>
        <button
          type="button"
          className="text-sky hover:underline"
          onClick={() => {
            setBackup((b) => !b);
            setCode('');
            setError(null);
          }}
        >
          {backup ? 'Use my authenticator app' : 'Use a backup code instead'}
        </button>
      </div>
    </form>
  );
}
