import { create } from 'zustand';
import { post } from './api';
import { disconnectSocket } from './socket';
import { resetStore, setMe } from './store';
import type { SelfUser } from './types';

type Status = 'loading' | 'anon' | 'authed' | 'error';
export const useSession = create<{ status: Status }>(() => ({ status: 'loading' }));

export function loggedIn(user: SelfUser) {
  setMe(user);
  useSession.setState({ status: 'authed' });
}

export function loggedOut() {
  disconnectSocket();
  resetStore(true);
  useSession.setState({ status: 'anon' });
}

export async function logout() {
  try {
    await post('/auth/logout');
  } catch {
    /* already gone */
  }
  loggedOut();
}
