// Quick checks for the markdown parser: npx tsx scripts/test-markdown.ts
import assert from 'node:assert/strict';
import { collectLinks, isEmojiOnly, parseMarkdown, type MdNode } from '../src/lib/markdown';

function show(nodes: MdNode[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
          return n.v;
        case 'para':
          return show(n.c);
        case 'b':
        case 'i':
        case 'u':
        case 's':
        case 'spoiler':
        case 'quote':
        case 'h1':
        case 'h2':
        case 'h3':
        case 'subtext':
          return `<${n.t}>${show(n.c)}</${n.t}>`;
        case 'code':
          return `<code>${n.v}</code>`;
        case 'codeblock':
          return `<pre${n.lang ? ' ' + n.lang : ''}>${n.v}</pre>`;
        case 'link':
          return `<a ${n.href}${n.masked ? ' masked' : ''}${n.suppress ? ' nosuppress' : ''}>${show(n.c)}</a>`;
        case 'user':
          return `<@${n.id}>`;
        case 'role':
          return `<@&${n.id}>`;
        case 'channel':
          return `<#${n.id}>`;
        case 'everyone':
          return `{${n.v}}`;
        case 'cemoji':
          return `{:${n.name}:}`;
        case 'uemoji':
          return `{${n.v}}`;
        case 'list':
          return `<${n.ordered ? 'ol' : 'ul'}>${n.items.map((i) => `<li>${show(i)}</li>`).join('')}</${n.ordered ? 'ol' : 'ul'}>`;
      }
    })
    .join('');
}

const cases: [string, string][] = [
  ['hello **world**', 'hello <b>world</b>'],
  ['***both***', '<b><i>both</i></b>'],
  ['__under__ and _it_ and *it*', '<u>under</u> and <i>it</i> and <i>it</i>'],
  ['snake_case_name stays', 'snake_case_name stays'],
  ['~~gone~~ ||secret **bold**||', '<s>gone</s> <spoiler>secret <b>bold</b></spoiler>'],
  ['`**not bold**` here', '<code>**not bold**</code> here'],
  ['a * b * c', 'a * b * c'],
  ['2*3*4', '2<i>3</i>4'],
  ['see https://en.wikipedia.org/wiki/Moon_(disambiguation).', 'see <a https://en.wikipedia.org/wiki/Moon_(disambiguation)>https://en.wikipedia.org/wiki/Moon_(disambiguation)</a>.'],
  ['https://example.com/a_b_c_d', '<a https://example.com/a_b_c_d>https://example.com/a_b_c_d</a>'],
  ['[click](https://ex.com/x) ok', '<a https://ex.com/x masked>click</a> ok'],
  ['[bad](javascript:alert(1))', '[bad](javascript:alert(1))'],
  ['<https://quiet.com>', '<a https://quiet.com/ nosuppress>https://quiet.com</a>'],
  ['hi <@123> and <@&456> in <#789>', 'hi <@123> and <@&456> in <#789>'],
  ['yo @everyone', 'yo {@everyone}'],
  ['mail me@everyone.com', 'mail me@everyone.com'],
  ['<:moon:111> <a:spin:222>', '{:moon:} {:spin:}'],
  ['\\*not italic\\*', '*not italic*'],
  ['> quoted\n> more\nafter', '<quote>quoted\nmore</quote>after'],
  ['>>> all\nof this', '<quote>all\nof this</quote>'],
  ['# Big\n## Mid\n-# tiny', '<h1>Big</h1><h2>Mid</h2><subtext>tiny</subtext>'],
  ['- one\n- two\n1. a\n2. b', '<ul><li>one</li><li>two</li></ul><ol><li>a</li><li>b</li></ol>'],
  ['```js\nconst a = 1;\n```', '<pre js>const a = 1;</pre>'],
  ['before ```inline code``` after', 'before <pre>inline code</pre> after'],
  ['**unclosed bold', '**unclosed bold'],
  ['<script>alert(1)</script>', '<script>alert(1)</script>'],
  ['line1\n\nline3', 'line1\n\nline3'],
];

let fail = 0;
for (const [input, want] of cases) {
  const got = show(parseMarkdown(input));
  if (got !== want) {
    fail++;
    console.log(`FAIL: ${JSON.stringify(input)}\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`);
  }
}
assert.equal(isEmojiOnly('🔥🔥'), true);
assert.equal(isEmojiOnly('<:moon:1> 👍🏽'), true);
assert.equal(isEmojiOnly('hi 🔥'), false);
assert.equal(isEmojiOnly('🇲🇦'), true);
assert.equal(isEmojiOnly('👨‍👩‍👧‍👦'), true);
assert.deepEqual(collectLinks(parseMarkdown('a https://youtu.be/x <https://no.com> [m](https://m.com)')), ['https://youtu.be/x']);
console.log(fail ? `${fail} markdown case(s) failed` : `all ${cases.length} markdown cases passed`);
process.exit(fail ? 1 : 0);
