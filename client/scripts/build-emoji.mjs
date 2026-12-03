// Builds src/data/emoji.json from emojibase (run once; output is committed).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const data = require('emojibase-data/en/compact.json');
const github = require('emojibase-data/en/shortcodes/github.json');
const NAMES = { 0: 'Smileys & emotion', 1: 'People & body', 3: 'Animals & nature', 4: 'Food & drink', 5: 'Travel & places', 6: 'Activities', 7: 'Objects', 8: 'Symbols', 9: 'Flags' };
const groups = new Map();
for (const e of data.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
  if (e.group === undefined || e.group === 2) continue;
  const sc = github[e.hexcode];
  const shortcodes = sc ? (Array.isArray(sc) ? sc : [sc]) : [];
  const entry = [e.unicode, e.label, shortcodes, (e.tags ?? []).slice(0, 8)];
  if (e.skins?.length === 5) entry.push(e.skins.map((s) => s.unicode));
  if (!groups.has(e.group)) groups.set(e.group, { name: NAMES[e.group], emojis: [] });
  groups.get(e.group).emojis.push(entry);
}
const out = { groups: [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g) };
fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync('src/data/emoji.json', JSON.stringify(out));
console.log('emojis:', out.groups.reduce((n, g) => n + g.emojis.length, 0), 'bytes:', fs.statSync('src/data/emoji.json').size);
