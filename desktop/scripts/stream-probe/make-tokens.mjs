// Run inside the app container: prints two short tokens for a throwaway room (no keys printed).
import { AccessToken } from 'livekit-server-sdk';
const room = 'stream-probe-' + Date.now();
async function tok(id) {
  const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { identity: id, ttl: '15m' });
  at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
  return at.toJwt();
}
const base = (process.env.LIVEKIT_PUBLIC_URL || (process.env.PUBLIC_URL || 'https://' + process.env.DOMAIN).replace(/^http/, 'ws')).replace(/\/+$/, '');
console.log(JSON.stringify({ url: base, room, secs: 40, tokens: { pub: await tok('probe-sender'), sub: await tok('probe-viewer') } }));
