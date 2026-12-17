// Shared helpers for the integration tests: a tiny HTTP + Socket.IO client and a server launcher.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { io as ioc, type Socket } from 'socket.io-client';

export let BASE = '';

/** Boot the real server on its own port against a freshly created database. */
export async function startServer(port: number, dbUrl: string, uploads: string, env: Record<string, string> = {}): Promise<ChildProcess> {
  BASE = `http://127.0.0.1:${port}`;
  const dbName = new URL(dbUrl).pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(dbName)) throw new Error(`Unexpected test database name: ${dbName}`);
  const adminUrl = new URL(dbUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`drop database if exists ${dbName} with (force)`);
  await admin.query(`create database ${dbName}`);
  await admin.end();
  fs.rmSync(uploads, { recursive: true, force: true });
  return launchServer(port, dbUrl, uploads, env);
}

/** Start the server against an existing database (e.g. to test a restart). */
export async function launchServer(port: number, dbUrl: string, uploads: string, env: Record<string, string> = {}): Promise<ChildProcess> {
  BASE = `http://127.0.0.1:${port}`;
  const server = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      PORT: String(port),
      HOST: '127.0.0.1',
      UPLOAD_DIR: uploads,
      PUBLIC_URL: BASE,
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret_secret_secret_secret_secret_secret',
      LIVEKIT_URL: 'http://127.0.0.1:1', // not running in tests
      NODE_ENV: 'test',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    // Own process group, so kill() stops the whole npx -> tsx -> node chain. Otherwise the real
    // server outlives the test run and the next run talks to the old one on the same port.
    detached: true,
  });
  const killOne = server.kill.bind(server);
  server.kill = ((signal?: NodeJS.Signals | number) => {
    try {
      process.kill(-server.pid!, signal ?? 'SIGTERM');
      return true;
    } catch {
      return killOne(signal);
    }
  }) as typeof server.kill;
  let log = '';
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return server;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start:\n' + log);
}

export class Client {
  cookie = '';
  sockets: Socket[] = [];
  events: { name: string; data: any }[] = [];
  constructor(public name: string) {}

  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const init: RequestInit = { method, headers: { ...headers } };
    if (this.cookie) (init.headers as any).cookie = this.cookie;
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      (init.headers as any)['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(BASE + url, init);
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const pair = c.split(';')[0];
      if (pair.startsWith('tm_session=')) this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, body: json, headers: res.headers, raw: text };
  }
  get = (u: string) => this.req('GET', u);
  post = (u: string, b?: unknown, h?: Record<string, string>) => this.req('POST', u, b ?? {}, h);
  patch = (u: string, b?: unknown) => this.req('PATCH', u, b ?? {});
  put = (u: string, b?: unknown) => this.req('PUT', u, b ?? {});
  del = (u: string, b?: unknown) => this.req('DELETE', u, b);

  connect(): Promise<any> {
    return new Promise((resolve, reject) => {
      const s = ioc(BASE, { transports: ['websocket'], extraHeaders: { cookie: this.cookie }, forceNew: true });
      this.sockets.push(s);
      s.onAny((name, data) => this.events.push({ name, data }));
      s.once('ready', resolve);
      s.once('connect_error', reject);
    });
  }
  get socket() {
    return this.sockets[this.sockets.length - 1];
  }
  async waitFor(name: string, pred: (d: any) => boolean = () => true, ms = 8000): Promise<any> {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const e = this.events.find((x) => x.name === name && pred(x.data));
      if (e) {
        this.events.splice(this.events.indexOf(e), 1);
        return e.data;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`${this.name}: timed out waiting for ${name}`);
  }
  close() {
    for (const s of this.sockets) s.close();
  }
}

