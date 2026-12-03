import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { MoonMark } from '../components/Avatar';
import { Button, Field, Input } from '../components/ui';
import { errorMessage, post } from '../lib/api';
import { moonIllumination, moonPhase, moonPhaseName } from '../lib/moon';
import { loggedIn } from '../lib/session';
import { setConfig, useStore } from '../lib/store';
import type { SelfUser } from '../lib/types';
import { Limits } from '../lib/types';

/** Night-sky frame with tonight's moon. Shared by login, sign-up, invite and reset pages. */
export function MoonFrame({ children }: { children: ReactNode }) {
  const appName = useStore((s) => s.config?.appName ?? 'TheMoon');
  const p = moonPhase();
  return (
    <div className="min-h-full h-full overflow-y-auto bg-night-0 relative">
      <Stars />
      <div className="relative min-h-full flex flex-col lg:flex-row">
        <div className="lg:flex-1 flex flex-col items-center justify-center pt-12 pb-6 lg:py-16 px-6">
          <div className="w-32 h-32 sm:w-44 sm:h-44 lg:w-64 lg:h-64">
            <MoonMark size={256} glow craters />
          </div>
          <h1 className="mt-6 lg:mt-10 text-4xl lg:text-6xl font-semibold tracking-[-0.03em] text-regolith">{appName}</h1>
          <p className="mt-3 text-dust text-[15px]">
            Tonight: {moonPhaseName(p).toLowerCase()}, {Math.round(moonIllumination(p) * 100)}% lit
          </p>
        </div>
        <div className="lg:flex-1 flex items-start lg:items-center justify-center px-4 pb-12 lg:py-16">
          <div className="w-full max-w-[420px] bg-night-2 border border-white/5 rounded-2xl p-6 sm:p-8 shadow-[0_30px_90px_rgba(0,0,0,0.45)]">
            {children}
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
        <circle key={i} cx={`${s.x}%`} cy={`${s.y}%`} r={s.r} fill="#e8eaf2" opacity={s.o} />
      ))}
    </svg>
  );
}

/** Lets someone paste the invite link (or just its code) and takes them to the invite page. */
function InviteCodeForm() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const code = value.trim().replace(/^.*\/invite\//, '').replace(/[/?#].*$/, '');
  return (
    <form
      className="mt-3 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code) navigate(`/invite/${encodeURIComponent(code)}`);
      }}
    >
      <p className="text-dust text-[15px]">Sign-up here is by invite. Paste the invite link a friend sent you.</p>
      <Field label="Invite link">
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…/invite/abc123" autoFocus spellCheck={false} />
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={!code}>
        Continue
      </Button>
    </form>
  );
}

export function RegisterForm({ invite, onDone, submitLabel = 'Create account' }: { invite?: string; onDone: (u: SelfUser, guildId: string | null) => void; submitLabel?: string }) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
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
    <form onSubmit={submit} className="space-y-4">
      <Field label="Display name" hint="What friends see. You can use spaces, emoji, anything.">
        <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={Limits.DISPLAY_NAME_MAX} autoComplete="nickname" />
      </Field>
      <Field label="Username" hint="Lowercase letters, numbers, _ and . only. Used to log in.">
        <Input
          value={username}
          onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
          required
          minLength={Limits.USERNAME_MIN}
          maxLength={Limits.USERNAME_MAX}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
      </Field>
      <Field label="Password" hint={`At least ${Limits.PASSWORD_MIN} characters.`}>
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={Limits.PASSWORD_MIN} autoComplete="new-password" />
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
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await post<{ user: SelfUser }>('/auth/login', { username, password });
      onDone(r.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Username">
        <Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      </Field>
      <Field label="Password">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
      </Field>
      {error ? <p className="text-sm text-rose">{error}</p> : null}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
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
        <h2 className="text-2xl font-semibold tracking-tight">Set up {config?.appName}</h2>
        <p className="text-dust mt-2 mb-6 text-[15px]">You’re the first one here, so this account becomes the admin. After this, friends join with invite links.</p>
        <RegisterForm onDone={(u) => done(u)} submitLabel="Create admin account" />
      </MoonFrame>
    );
  }

  if (mode === 'register') {
    return (
      <MoonFrame>
        <h2 className="text-2xl font-semibold tracking-tight">Create your account</h2>
        {config?.registration === 'open' ? (
          <>
            <p className="text-dust mt-2 mb-6 text-[15px]">Pick a username to log in with.</p>
            <RegisterForm onDone={(u) => done(u)} />
          </>
        ) : (
          config?.registration === 'closed' ? (
            <p className="text-dust mt-3 text-[15px]">Sign-ups are closed here. Ask the person who runs this server to make you an account.</p>
          ) : (
            <InviteCodeForm />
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
      <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
      <p className="text-dust mt-2 mb-6 text-[15px]">Log in to see your friends.</p>
      <LoginForm onDone={done} />
      <p className="text-sm text-dust mt-6">
        New here?{' '}
        {config?.registration === 'open' ? (
          <Link to="/register" className="text-sky hover:underline">
            Create an account
          </Link>
        ) : config?.registration === 'invite' ? (
          <Link to="/register" className="text-sky hover:underline">
            I have an invite link
          </Link>
        ) : (
          <span>Ask the person who runs this server for an account.</span>
        )}
      </p>
    </MoonFrame>
  );
}
