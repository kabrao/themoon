import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { GuildIcon, Avatar } from '../components/Avatar';
import { Button, Spinner } from '../components/ui';
import { errorMessage, get, post } from '../lib/api';
import { loggedIn, useSession } from '../lib/session';
import type { InvitePreview, SelfUser } from '../lib/types';
import { LoginForm, MoonFrame, RegisterForm } from './AuthPage';

export function InvitePage() {
  const { code = '' } = useParams();
  const status = useSession((s) => s.status);
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    get<InvitePreview>(`/invites/${encodeURIComponent(code)}`)
      .then(setInvite)
      .catch((e) => setError(errorMessage(e)));
  }, [code]);

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      const r = await post<{ guildId: string }>(`/invites/${encodeURIComponent(code)}`);
      navigate(`/channels/${r.guildId}`, { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setJoining(false);
    }
  };

  const afterLogin = async (u: SelfUser) => {
    loggedIn(u);
    await join();
  };

  if (error && !invite) {
    return (
      <MoonFrame>
        <h2 className="font-display text-[28px] leading-tight font-semibold">This invite doesn’t work</h2>
        <p className="text-dust mt-2 text-[15px]">{error} Ask your friend for a new link.</p>
        <Link to="/" className="inline-block mt-6 text-sky hover:underline">
          Go to the app
        </Link>
      </MoonFrame>
    );
  }
  if (!invite) {
    return (
      <MoonFrame>
        <div className="flex justify-center py-10">
          <Spinner className="text-shade" />
        </div>
      </MoonFrame>
    );
  }

  const inviter = invite.inviter;
  return (
    <MoonFrame>
      <div className="flex flex-col items-center text-center">
        <GuildIcon guild={invite.guild} size={72} animate />
        {inviter ? (
          <p className="mt-4 text-dust text-[15px] flex items-center gap-2">
            <Avatar user={{ ...inviter, avatarAnimated: inviter.avatarAnimated }} size={20} />
            {inviter.displayName || inviter.username} invited you to
          </p>
        ) : (
          <p className="mt-4 text-dust text-[15px]">You’re invited to</p>
        )}
        <h2 className="font-display text-[28px] leading-tight font-semibold mt-1">{invite.guild.name}</h2>
        <p className="text-sm text-shade mt-2 flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-mint" />
            {invite.onlineCount} online
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-shade" />
            {invite.memberCount === 1 ? '1 person' : `${invite.memberCount} people`}
          </span>
        </p>
      </div>
      <div className="mt-6">
        {status === 'authed' ? (
          <>
            {error ? <p className="text-sm text-rose mb-3">{error}</p> : null}
            <Button size="lg" className="w-full" onClick={join} loading={joining}>
              Join {invite.guild.name}
            </Button>
          </>
        ) : mode === 'register' ? (
          <>
            <RegisterForm
              invite={code}
              submitLabel="Create account and join"
              onDone={(u, guildId) => {
                loggedIn(u);
                navigate(guildId ? `/channels/${guildId}` : '/channels/@me', { replace: true });
              }}
            />
            <p className="text-sm text-dust mt-6 text-center">
              Already have an account?{' '}
              <button type="button" className="text-sky hover:underline" onClick={() => setMode('login')}>
                Log in to join
              </button>
            </p>
          </>
        ) : (
          <>
            <LoginForm onDone={afterLogin} />
            <p className="text-sm text-dust mt-6 text-center">
              New here?{' '}
              <button type="button" className="text-sky hover:underline" onClick={() => setMode('register')}>
                Create an account
              </button>
            </p>
          </>
        )}
      </div>
    </MoonFrame>
  );
}
