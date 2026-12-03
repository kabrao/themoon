// A small, safe parser for Discord-style markdown. Produces a tree; rendering happens in React
// (no innerHTML anywhere), so message text can never inject HTML.

export type MdNode =
  | { t: 'text'; v: string }
  | { t: 'b' | 'i' | 'u' | 's' | 'spoiler'; c: MdNode[] }
  | { t: 'code'; v: string }
  | { t: 'codeblock'; lang: string; v: string }
  | { t: 'quote'; c: MdNode[] }
  | { t: 'h1' | 'h2' | 'h3' | 'subtext'; c: MdNode[] }
  | { t: 'list'; ordered: boolean; start: number; items: MdNode[][] }
  | { t: 'para'; c: MdNode[] }
  | { t: 'link'; href: string; c: MdNode[]; masked: boolean; suppress: boolean }
  | { t: 'user'; id: string }
  | { t: 'role'; id: string }
  | { t: 'channel'; id: string }
  | { t: 'everyone'; v: '@everyone' | '@here' }
  | { t: 'cemoji'; id: string; name: string; animated: boolean }
  | { t: 'uemoji'; v: string };

export const EMOJI_RE =
  /(?:\p{Regional_Indicator}\p{Regional_Indicator}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:[\u{E0020}-\u{E007F}]+)?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*)/gu;

function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url[url.length - 1];
    if (!last) break;
    if ('.,:;!?\'"*_~|'.includes(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')') {
      const open = (url.match(/\(/g) || []).length;
      const close = (url.match(/\)/g) || []).length;
      if (close > open) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return url;
}

const ESCAPABLE = '\\*_~`|<>#[]()-:@.!>';

interface Rule {
  re: RegExp;
  make: (m: RegExpExecArray, ctx: { prev: string }) => MdNode | MdNode[] | null;
}

function inlineRules(depth: number): Rule[] {
  const rec = (s: string) => (depth > 6 ? [{ t: 'text' as const, v: s }] : parseInline(s, depth + 1));
  return [
    // escapes
    { re: /^\\([^A-Za-z0-9\s])/, make: (m) => (ESCAPABLE.includes(m[1]) ? { t: 'text', v: m[1] } : { t: 'text', v: m[0] }) },
    // inline code (``a`b`` or `a`)
    { re: /^``([^`]|`(?!`))+?``|^`[^`]+`/, make: (m) => {
        const raw = m[0];
        const inner = raw.startsWith('``') ? raw.slice(2, -2) : raw.slice(1, -1);
        return { t: 'code', v: inner.length > 2 && inner.startsWith(' ') && inner.endsWith(' ') ? inner.slice(1, -1) : inner };
      } },
    // custom emoji <:name:id> / <a:name:id>
    { re: /^<(a?):([A-Za-z0-9_]{2,32}):(\d{1,20})>/, make: (m) => ({ t: 'cemoji', animated: m[1] === 'a', name: m[2], id: m[3] }) },
    // mentions
    { re: /^<@!?(\d{1,20})>/, make: (m) => ({ t: 'user', id: m[1] }) },
    { re: /^<@&(\d{1,20})>/, make: (m) => ({ t: 'role', id: m[1] }) },
    { re: /^<#(\d{1,20})>/, make: (m) => ({ t: 'channel', id: m[1] }) },
    // <https://...> = link without embed
    { re: /^<(https?:\/\/[^\s>]+)>/, make: (m) => {
        const href = safeHref(m[1]);
        return href ? { t: 'link', href, c: [{ t: 'text', v: m[1] }], masked: false, suppress: true } : { t: 'text', v: m[0] };
      } },
    // [text](https://url)
    { re: /^\[([^[\]\n]{1,256})\]\(\s*<?(https?:\/\/[^\s)<>]+)>?\s*\)/, make: (m) => {
        const href = safeHref(m[2]);
        if (!href) return { t: 'text', v: m[0] };
        return { t: 'link', href, c: rec(m[1]), masked: true, suppress: false };
      } },
    // bare URLs
    { re: /^https?:\/\/[^\s<]+/, make: (m) => {
        const url = trimUrl(m[0]);
        const href = safeHref(url);
        if (!href || url.length < 10) return null;
        const out: MdNode[] = [{ t: 'link', href, c: [{ t: 'text', v: url }], masked: false, suppress: false }];
        if (url.length < m[0].length) out.push({ t: 'text', v: m[0].slice(url.length) });
        return out;
      } },
    // spoiler
    { re: /^\|\|([\s\S]+?)\|\|/, make: (m) => ({ t: 'spoiler', c: rec(m[1]) }) },
    // bold (handles ***bold italic***)
    { re: /^\*\*([\s\S]+?)\*\*(?!\*)/, make: (m) => ({ t: 'b', c: rec(m[1]) }) },
    // underline
    { re: /^__([\s\S]+?)__(?!_)/, make: (m) => ({ t: 'u', c: rec(m[1]) }) },
    // italic *x*
    { re: /^\*(?=\S)((?:\*\*|\\[\s\S]|[^*\\])+?)\*(?!\*)/, make: (m) => (/\s$/.test(m[1]) ? null : { t: 'i', c: rec(m[1]) }) },
    // italic _x_ (not inside words, so snake_case stays plain)
    { re: /^_((?:__|\\[\s\S]|[^\\_])+?)_(?![\p{L}\p{N}_])/u, make: (m, ctx) => (/[\p{L}\p{N}]/u.test(ctx.prev) ? null : { t: 'i', c: rec(m[1]) }) },
    // strikethrough
    { re: /^~~([\s\S]+?)~~/, make: (m) => ({ t: 's', c: rec(m[1]) }) },
    // @everyone / @here
    { re: /^@(everyone|here)\b/, make: (m, ctx) => (/[\w@]/.test(ctx.prev) ? null : { t: 'everyone', v: `@${m[1]}` as '@everyone' | '@here' }) },
  ];
}

const SPECIAL = /[\\`<[h|*_~@]/g;

export function parseInline(src: string, depth = 0): MdNode[] {
  const rules = inlineRules(depth);
  const out: MdNode[] = [];
  let text = '';
  let i = 0;
  const flush = () => {
    if (text) {
      out.push({ t: 'text', v: text });
      text = '';
    }
  };
  while (i < src.length) {
    const rest = src.slice(i);
    let matched = false;
    const prev = i > 0 ? src[i - 1] : '';
    for (const rule of rules) {
      const m = rule.re.exec(rest);
      if (!m) continue;
      const node = rule.make(m, { prev });
      if (!node) continue;
      flush();
      if (Array.isArray(node)) out.push(...node);
      else out.push(node);
      i += m[0].length;
      matched = true;
      break;
    }
    if (matched) continue;
    // no rule at this char: copy text up to the next possibly-special char
    SPECIAL.lastIndex = i + 1;
    const next = SPECIAL.exec(src);
    const end = next ? next.index : src.length;
    text += src.slice(i, end);
    i = end;
  }
  flush();
  return out;
}

/** Full message: code blocks, quotes, headings, lists, then inline formatting. */
export function parseMarkdown(src: string): MdNode[] {
  const out: MdNode[] = [];
  const fence = /```(?:([A-Za-z0-9_+#.-]{1,24})\n)?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(src))) {
    if (m.index > last) out.push(...parseBlocks(src.slice(last, m.index)));
    let code = m[2];
    if (!m[1] && code.startsWith('\n')) code = code.slice(1);
    if (code.endsWith('\n')) code = code.slice(0, -1);
    out.push({ t: 'codeblock', lang: m[1] ?? '', v: code });
    last = m.index + m[0].length;
    if (src[last] === '\n') last++;
  }
  if (last < src.length) out.push(...parseBlocks(src.slice(last)));
  return out;
}

function parseBlocks(src: string): MdNode[] {
  const out: MdNode[] = [];
  const lines = src.split('\n');
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      const text = para.join('\n');
      if (text.length) out.push({ t: 'para', c: parseInline(text) });
      para = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // >>> quotes the rest of the message
    const multi = /^>>> ?([\s\S]*)$/.exec(line);
    if (multi) {
      flushPara();
      const restText = [multi[1], ...lines.slice(i + 1)].join('\n');
      out.push({ t: 'quote', c: parseBlocks(restText) });
      return out;
    }
    const quote = /^> ?(.*)$/.exec(line);
    if (quote && line.startsWith('>')) {
      flushPara();
      const q: string[] = [quote[1]];
      while (i + 1 < lines.length && /^>(?!>>)/.test(lines[i + 1])) {
        i++;
        q.push(lines[i].replace(/^> ?/, ''));
      }
      out.push({ t: 'quote', c: parseBlocks(q.join('\n')) });
      continue;
    }
    const h = /^(#{1,3}) +(\S.*)$/.exec(line);
    if (h) {
      flushPara();
      out.push({ t: (['h1', 'h2', 'h3'] as const)[h[1].length - 1], c: parseInline(h[2]) });
      continue;
    }
    const sub = /^-# +(\S.*)$/.exec(line);
    if (sub) {
      flushPara();
      out.push({ t: 'subtext', c: parseInline(sub[1]) });
      continue;
    }
    const li = /^ {0,4}([-*]|\d{1,3}\.) +(\S.*)$/.exec(line);
    if (li) {
      flushPara();
      const ordered = /\d/.test(li[1]);
      const start = ordered ? parseInt(li[1], 10) : 1;
      const items: MdNode[][] = [parseInline(li[2])];
      while (i + 1 < lines.length) {
        const n = /^ {0,4}([-*]|\d{1,3}\.) +(\S.*)$/.exec(lines[i + 1]);
        if (!n || /\d/.test(n[1]) !== ordered) break;
        items.push(parseInline(n[2]));
        i++;
      }
      out.push({ t: 'list', ordered, start, items });
      continue;
    }
    para.push(line);
  }
  flushPara();
  return out;
}

/** True when the message is only emoji (shown big, like Discord's "jumbo" emoji). */
export function isEmojiOnly(src: string): boolean {
  const s = src.trim();
  if (!s || s.length > 200) return false;
  const withoutCustom = s.replace(/<a?:[A-Za-z0-9_]{2,32}:\d{1,20}>/g, '');
  const customCount = (s.length - withoutCustom.length) > 0 ? (s.match(/<a?:[A-Za-z0-9_]{2,32}:\d{1,20}>/g) || []).length : 0;
  const unicode = withoutCustom.match(EMOJI_RE) || [];
  const leftover = withoutCustom.replace(EMOJI_RE, '').replace(/[\s️‍]/g, '');
  const count = customCount + unicode.length;
  return leftover.length === 0 && count > 0 && count <= 27;
}

/** All link targets in a message (for YouTube/GIF embeds), skipping <suppressed> links and code. */
export function collectLinks(nodes: MdNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.t === 'link' && !n.suppress && !n.masked) out.push(n.href);
    if ('c' in n && Array.isArray(n.c)) collectLinks(n.c, out);
    if (n.t === 'list') for (const item of n.items) collectLinks(item, out);
  }
  return out;
}

/** Plain-text version (for reply previews / notifications). */
export function toPlain(src: string, resolve: { user: (id: string) => string; channel: (id: string) => string; role: (id: string) => string }): string {
  return src
    .replace(/<a?:([A-Za-z0-9_]{2,32}):\d{1,20}>/g, ':$1:')
    .replace(/<@!?(\d{1,20})>/g, (_, id) => '@' + resolve.user(id))
    .replace(/<@&(\d{1,20})>/g, (_, id) => '@' + resolve.role(id))
    .replace(/<#(\d{1,20})>/g, (_, id) => '#' + resolve.channel(id))
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/[*_~|`]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
