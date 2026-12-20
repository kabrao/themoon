import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button, Field, Input, Spinner } from '../components/ui';
import { errorMessage, get, post } from '../lib/api';
import { loggedIn } from '../lib/session';
import type { LoginResponse, SelfUser } from '../lib/types';
import { MfaStep } from '../components/auth/MfaStep';
import { Limits } from '../lib/types';
import { MoonFrame } from './AuthPage';

export function ResetPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [username, setUsername] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);

  useEffect(() => {
    get<{ username: string }>(`/auth/reset/${encodeURIComponent(token)}`)
      .then((r) => setUsername(r.username))
      .catch((e) => setInvalid(errorMessage(e)));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < Limits.PASSWORD_MIN) {
      setError(`Use at least ${Limits.PASSWORD_MIN} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords don’t match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await post<LoginResponse>('/auth/reset', { token, password });
      if (r.mfaRequired) {
        setTicket(r.ticket);
        setBusy(false);
        return;
      }
      loggedIn(r.user);
      navigate('/channels/@me', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <MoonFrame>
      {ticket ? (
        <MfaStep
          ticket={ticket}
          onDone={(u: SelfUser) => {
            loggedIn(u);
            navigate('/channels/@me', { replace: true });
          }}
          onBack={() => navigate('/login', { replace: true })}
        />
      ) : invalid ? (
        <>
          <h2 className="font-display text-[28px] leading-tight font-semibold">Reset link expired</h2>
          <p className="text-dust mt-2 text-[15px]">{invalid} Ask the server admin for a new one.</p>
          <Link to="/login" className="inline-block mt-6 text-sky hover:underline">
            Back to log in
          </Link>
        </>
      ) : !username ? (
        <div className="flex justify-center py-10">
          <Spinner className="text-shade" />
        </div>
      ) : (
        <>
          <h2 className="font-display text-[28px] leading-tight font-semibold">Choose a new password</h2>
          <p className="text-dust mt-2 mb-6 text-[15px]">For the account @{username}. You’ll be logged out everywhere else.</p>
          <form onSubmit={submit} noValidate className="space-y-4">
            <Field label="New password" hint={`At least ${Limits.PASSWORD_MIN} characters.`}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={Limits.PASSWORD_MIN} autoComplete="new-password" autoFocus />
            </Field>
            <Field label="Type it again">
              <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
            </Field>
            {error ? <p className="text-sm text-rose">{error}</p> : null}
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              Save new password
            </Button>
          </form>
        </>
      )}
    </MoonFrame>
  );
}
