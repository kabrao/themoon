import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { MoonMark } from '../components/Avatar';
import { Button, Field, Input } from '../components/ui';
import { errorMessage, post } from '../lib/api';
import { moonIllumination, moonPhase, moonPhaseName } from '../lib/moon';
import { loggedIn } from '../lib/session';
import { setConfig, useStore } from '../lib/store';
import type { LoginResponse, SelfUser } from '../lib/types';
import { MfaStep } from '../components/auth/MfaStep';
import { Limits } from '../lib/types';

/** Night-sky frame with tonight's moon. Shared by login, sign-up, invite and reset pages. */
export function MoonFrame({ children }: { children: ReactNode }) {
  const appName = useStore((s) => s.config?.appName ?? 'TheMoon');
  const p = moonPhase();
  return (
    <div className="min-h-full h-full overflow-y-auto relative bg-night-0 bg-[radial-gradient(900px_600px_at_25%_40%,rgb(var(--accent-rgb)/0.10),transparent_65%),radial-gradient(1000px_700px_at_90%_110%,var(--aurora),transparent_60%),linear-gradient(180deg,#0d0f2a,var(--color-night-0))]">
      <Stars />
      <div className="relative min-h-full flex flex-col lg:flex-row">
        <div className="lg:flex-1 flex flex-col items-center justify-center pt-12 pb-6 lg:py-16 px-6">
          <div className="drift w-32 h-32 sm:w-44 sm:h-44 lg:w-64 lg:h-64">
            <MoonMark size="100%" glow craters />
          </div>
          <h1 className="view-in font-display mt-6 lg:mt-10 text-[44px] lg:text-[76px] leading-none font-bold text-regolith">{appName}</h1>
          <p className="mt-4 text-dust text-[17px] text-center">Chat, call and hang out with your friends.</p>
          <p className="mt-2 text-shade text-[13px]">
            Tonight: {moonPhaseName(p).toLowerCase()}, {Math.round(moonIllumination(p) * 100)}% lit
          </p>
        </div>
        {/* The card's top stays put (an error line under a field, or switching between log in and sign up,
            grows it downwards instead of making it jump). The login card's middle lines up with the middle of
            the moon side, and short cards (reset link expired) sit in the middle of that same band, not high up. */}
        <div className="lg:flex-1 flex items-start justify-center px-4 pb-12 lg:pb-16 lg:pt-[max(64px,calc(50vh-220px))]">
          <div className="w-full max-w-[420px] flex flex-col lg:justify-center lg:min-h-[400px]">
            <div className="slide-up w-full bg-night-2/90 backdrop-blur-xl rounded-sheet p-6 sm:p-8 shadow-sheet">
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stars() {
  // A fixed, sparse field (deterministic so it doesn't jump around between renders)
  const stars = Array.from({ length: 70 }, (_, i) => {
    const x = (i * 73.13) % 100;
    const y = (i * 37.71 + (i % 7) * 11) % 100;
    const r = i % 9 === 0 ? 1.4 : i % 3 === 0 ? 1 : 0.7;
    const o = 0.15 + ((i * 13) % 10) / 22;
    return { x, y, r, o };
  });
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden preserveAspectRatio="none">
      {stars.map((s, i) => (
        <circle key={i} cx={`${s.x}%`} cy={`${s.y}%`} r={s.r} fill="#e9e6ff" opacity={s.o} />
      ))}
    </svg>
  );
}

export function RegisterForm({ invite, onDone, submitLabel = 'Create account' }: { invite?: string; onDone: (u: SelfUser, guildId: string | null) => void; submitLabel?: string }) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ username?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    // our own friendly checks instead of the browser's grey bubbles
    const fe: { username?: string; password?: string } = {};
    if (!username) fe.username = 'Pick a username.';
    else if (username.length < Limits.USERNAME_MIN) fe.username = `Use at least ${Limits.USERNAME_MIN} characters.`;
    if (password.length < Limits.PASSWORD_MIN) fe.password = `Use at least ${Limits.PASSWORD_MIN} characters.`;
    setFieldError(fe);
    if (fe.username || fe.password) return;
    setBusy(true);
    try {
      const r = await post<{ user: SelfUser; guildId: string | null }>('/auth/register', {
        username,
        password,
        displayName: displayName || undefined,
        invite,
      });
      onDone(r.user, r.guildId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Display name" hint="What friends see. You can use spaces, emoji, anything.">
        <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={Limits.DISPLAY_NAME_MAX} autoComplete="nickname" />
      </Field>
      <Field label="Username" hint="Lowercase letters, numbers, _ and . only. Used to log in." error={fieldError.username}>
        <Input
          value={username}
          onChange={(e) => {
            setUsername(e.target.value.toLowerCase().replace(/\s/g, ''));
            if (fieldError.username) setFieldError((f) => ({ ...f, username: undefined }));
          }}
          required
          minLength={Limits.USERNAME_MIN}
          maxLength={Limits.USERNAME_MAX}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
      </Field>
      <Field label="Password" hint={`At least ${Limits.PASSWORD_MIN} characters.`} error={fieldError.password}>
        <Input
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldError.password) setFieldError((f) => ({ ...f, password: undefined }));
          }}
          required
          minLength={Limits.PASSWORD_MIN}
          autoComplete="new-password"
          aria-invalid={!!fieldError.password}
        />
      </Field>
      {error ? <p className="text-sm text-rose">{error}</p> : null}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}

export function LoginForm({ onDone }: { onDone: (u: SelfUser) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(!username.trim() ? 'Type your username.' : 'Type your password.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await post<LoginResponse>('/auth/login', { username, password });
      if (r.mfaRequired) {
        setTicket(r.ticket);
        setBusy(false);
        return;
      }
      onDone(r.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (ticket) {
    return (
      <MfaStep
        ticket={ticket}
        onDone={onDone}
        onBack={(msg) => {
          setTicket(null);
          setPassword('');
          setError(msg ?? null);
        }}
      />
    );
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Username">
        <Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      </Field>
      <Field
        label={
          <span className="flex items-baseline justify-between gap-3">
            Password
            {/* no reset flow on purpose: the admin makes a reset link in Settings → Admin */}
            <span className="text-[12px] font-normal text-shade">Forgot it? Ask the admin for a reset link.</span>
          </span>
        }
      >
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" aria-invalid={error ? true : undefined} />
      </Field>
      {/* the error has its own line, kept even when empty, so Log in never jumps when one appears */}
      <p className="-mt-2 min-h-5 text-sm leading-5 text-rose" role="alert">
        {error}
      </p>
      <Button type="submit" size="lg" className="w-full !mt-2" loading={busy}>
        Log in
      </Button>
    </form>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'register' | 'setup' }) {
  const config = useStore((s) => s.config);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const nextPath = params.get('next');
  const done = (u: SelfUser) => {
    if (config?.needsSetup) setConfig({ ...config, needsSetup: false });
    loggedIn(u);
    navigate(nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/channels/@me', { replace: true });
  };

  if (mode === 'setup') {
    return (
      <MoonFrame>
        <h2 className="font-display text-[28px] leading-tight font-semibold">Set up {config?.appName}</h2>
        <p className="text-dust mt-2 mb-6 text-[15px]">You’re the first one here, so this account becomes the admin. After this, friends join with invite links.</p>
        <RegisterForm onDone={(u) => done(u)} submitLabel="Create admin account" />
      </MoonFrame>
    );
  }

  if (mode === 'register') {
    return (
      <MoonFrame>
        <h2 className="font-display text-[28px] leading-tight font-semibold">Create your account</h2>
        {config?.registration === 'open' ? (
          <>
            <p className="text-dust mt-2 mb-6 text-[15px]">Pick a username to log in with.</p>
            <RegisterForm onDone={(u) => done(u)} />
          </>
        ) : (
          config?.registration === 'closed' ? (
            <p className="text-dust mt-3 text-[15px]">Sign-ups are closed here. Ask the person who runs this server to make you an account.</p>
          ) : (
            <p className="text-dust mt-3 text-[15px]">You can only join with an invite. Ask a friend to send you one, then open the link to make your account.</p>
          )
        )}
        <p className="text-sm text-dust mt-6">
          Already have an account?{' '}
          <Link to="/login" className="text-sky hover:underline">
            Log in
          </Link>
        </p>
      </MoonFrame>
    );
  }

  return (
    <MoonFrame>
      <h2 className="font-display text-[28px] leading-tight font-semibold">Welcome back</h2>
      <p className="text-dust mt-2 mb-6 text-[15px]">Log in to see your friends.</p>
      <LoginForm onDone={done} />
      <p className="text-sm text-dust mt-6">
        New here?{' '}
        {config?.registration === 'open' ? (
          <Link to="/register" className="text-sky hover:underline">
            Create an account
          </Link>
        ) : config?.registration === 'invite' ? (
          <span>Ask a friend for an invite and open the link.</span>
        ) : (
          <span>Ask the person who runs this server for an account.</span>
        )}
      </p>
    </MoonFrame>
  );
}
