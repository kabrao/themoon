# TheMoon design

The look is called **Moonrise**. TheMoon should feel like being outside with friends late at night: a twilight sky (indigo overhead, violet lower down, warm dusk light along the horizon), one warm source of light (the moon), and everything else calm. Never a black, empty void: it should feel warm and welcoming. It's a chat app first, so the conversation is always the brightest, clearest thing on screen.

All values live as CSS variables in `client/src/styles.css` (`@theme` plus `:root`). Components use the Tailwind names (`bg-night-3`, `text-dust`, `rounded-card`, `shadow-pop`…), never raw hex values.

## Principles

1. **One light source.** Moon gold is the only warm color. It means "this needs you": your next action, unread, a mention of you. If everything is gold, nothing is.
2. **Depth, not lines.** Surfaces step up in lightness as they come closer (window → sidebar → conversation → raised → floating). Borders are hairlines at 6–8% white, only where two surfaces of the same depth meet.
3. **Messages are text, not boxes.** Messages sit on the page in rows, grouped by person. A row lights up on hover and shows its actions; there are no chat bubbles to fight with.
4. **Quiet motion that answers you.** Things move when you do something (open, send, react, switch). Nothing loops forever except "someone is talking" and "someone is typing".
5. **Friendly words.** Sentence case, plain English, no jargon (see `CLAUDE.md`).

## Color

Dark (default, "Moonrise"): an indigo-to-violet twilight, a pale real moon, and gold for "this needs you".

| Token | Value | Use |
| --- | --- | --- |
| `night-0` | `#090c1c` | window, the deepest layer, inputs sunk into a surface |
| `night-1` | `#0d1126` | the bottom of the page behind a chat |
| `night-2` | `#11162e` | conversation and pages |
| `night-3` | `#181e38` | raised: rows, chips, the composer |
| `night-4` | `#212946` | hover on raised things, secondary buttons |
| `night-5` | `#2d3656` | strong borders, scrollbars, pressed |
| `night-6` | `#424d72` | the rare outline that must be seen |
| `dusk-0` | `#141a40` | the top of the sky: the band over a chat, the top of home, the desktop app's window buttons |
| `dusk-1` | `#1d1f55` | home, a third of the way down |
| `dusk-2` | `#2f2662` | home, lower: violet |
| `dusk-3` | `#4a2c63` | home, at the horizon: warm plum |
| `regolith` | `#ece7da` | main text |
| `dust` | `#a8adbc` | secondary text |
| `shade` | `#8e94a9` | hints, timestamps, placeholders |
| `moon` | `#f3ecd2` | the accent (hi `#fffaeb`, lo `#d9cfa9`); text on it is `ink` `#0a0e19` |
| `gold` | `#f2c75c` | unread dots, the "New" divider, the bar on mentions of you |
| `lilac` | `#b9a8ff` | activity, custom status, mentions of you in text |
| `mint` | `#7fd8be` | live: voice, calls, online, live rooms |
| `sky` | `#8fb4ff` | links |
| `rose` | `#ff5d78` (lo `#ec4463`) | danger, mention counts |
| `amber` | `#ffb547` | away, warnings |
| `snow` | `#ffffff` | the rare pure white (moon highlights) |

`--tab-surf` is the surface the active tab shares with the page under it (the sky's top, `--sky-top`, in a chat; a 7.5% white glass on home), so the tab and the page read as one piece. There are no hairlines under the tabs or the band.

Dusk light (`:root`): `--dusk-warm` (gold-orange) and `--dusk-rose` glow up from the horizon, `--aurora-a` (teal) and `--aurora-b` (violet) drift slowly across the top of home (`.home-aurora`, 48s, off with reduced motion), and `--moon-halo` is the moonlight around the real moon. `lib/theme.ts` moves `--sky-top` through the hours (indigo night, violet dawn, blue day, rose dusk; never black). The frosted card on home is `--home-card` (`--home-card-solid` where a solid color is needed, like a badge cutout).

Warm actions: `.btn-moon` (a gold gradient with a soft glow, `ink` text) is for the one thing that moves you forward on a screen: Open a room, Start a chat. New chat and New tab light up gold on hover.

Light ("Simple", `[data-theme='simple']`): white and grey surfaces, dark text, an indigo accent (gold fails contrast on white). Same rules.

People keep their **signature hue** (`lib/signature.ts`): avatars without a picture use a two-stop gradient of it, names in chat, typing dots and room planets (`.planet-dot`) use it.

## Type

- **Hanken Grotesk** (variable) for everything you read and click. Readex Pro stays as the fallback for Arabic.
- **Instrument Serif** italic (`.font-display`) for display only: the greeting, chat titles, room names on planets and in the band, empty states. Never for body text, buttons or the composer.
- **JetBrains Mono** for code.

Scale (px): 11 meta · 12 small · 13 secondary · 14 UI · 15 messages (user setting) · 17 lead · 20 section title · 26–30 chat title · 40–60 greeting. Weights: 400 body, 500 UI labels and names, 600 titles. Times sit next to names in the normal font, not mono.

## Space and shape

- 4px grid: 4, 8, 12, 16, 20, 24, 32, 48.
- Radii: `rounded-chip` 8 (badges, small chips), `rounded-control` 12 (buttons, inputs, icon buttons), `rounded-card` 16 (rows, cards, the composer), `rounded-sheet` 22 (popovers, modals). Every picture is a circle: people, spaces, rooms. No rounded squares.
- Row height in lists: 58px (avatar 40). Message avatar 38.

## Elevation

| Token | Use |
| --- | --- |
| `shadow-rise` | raised controls (primary button, composer) |
| `shadow-pop` | menus, popovers, the message toolbar, toasts |
| `shadow-sheet` | modals, the switcher, settings |

Floating things (`.glass`) are nearly opaque (`--glass-bg` at 94%) with a blur behind, so text under them never shows through.

## Motion

- Hover and press: 160ms, `--ease-glide`. Buttons press to 97%.
- Things that appear (menus, popovers, toasts): 180–220ms fade + 4–6px rise, `--ease-spring` for small things.
- Switching conversations: 220ms fade + tiny rise. New messages: 240ms rise.
- `prefers-reduced-motion` turns every animation and transition off (bottom of `styles.css`).

## Focus

Every interactive thing shows a 2px moon-gold ring with 2px offset on keyboard focus (`:focus-visible`), never on mouse click.

## Components

Polish references (rules only, no brand copied): the Linear, Raycast, Arc and Vercel DESIGN.md files from VoltAgent/awesome-design-md. From them: a 4/8px spacing scale, the accent only on the brand mark, primary actions, focus and the current selection, elevation from the surface ladder instead of heavy shadows, tight negative tracking on display type, and shortcuts shown as keycaps.


- **Tabs** (`layout/TabStrip.tsx`, `lib/tabs.ts`): the top left works exactly like a browser's tabs, on home and inside chats. Every tab is equal and remembers its own place: home or a chat, topic or room (and, for this visit, how far you'd scrolled up in it). "+" (Ctrl T) opens a new tab on home, the menu: greeting, All chats, planets, spaces. Going anywhere (a row in All chats, a planet, a space, search, a notification, the topics row) moves the open tab there; it never jumps to another tab. Clicking a tab brings back exactly where it was. The × (on hover or the open tab), a middle click or Ctrl W closes a tab and opens its neighbour; closing the last one leaves a fresh home tab. Ctrl Tab / Ctrl Shift Tab (or Ctrl PageDown / PageUp) move between tabs (browsers keep some of these keys for themselves; the desktop app gets them all). A tab on home reads "Tonight" with a small moon, except while you're looking at home, so there is only ever one moon on screen. A chat tab shows a small circle icon, the title (and the space for a topic), a mint count for a live room, and a gold dot or rose count for unread. The address bar always shows the open tab's place (`TabSync` in `AppShell.tsx`), and when the app opens on plain home (the desktop app always does) it goes back to where the open tab was. Kept in localStorage (`themoon:tabs:v2`, up to 24).
- **Home** (`home/HomeView.tsx`): the whole window is a twilight sky: the dusk gradient, a slow aurora, stars (`home/StarCanvas.tsx`; still with reduced motion), moonlight around the real moon, and warm dusk light rising from the horizon. It grows with the window: at 1800px and wider everything on the left and the spaces bar scale up (`--z` 1.2, and 1.36 from 2300px) and the planets get a bigger sky, so a 1440p screen is full, not a few small things in a corner. Top: the tab strip on the left, Find anything (Ctrl K), friends with a request badge and you on the right. Tonight's real moon sits beside the greeting; the line under it reads your call first, then the live rooms. On the left, "All chats" (`layout/ChatList.tsx`) on a frosted card that runs down to the horizon: "N unread" in gold, "M in all", New chat by the heading, unread first, an "Earlier" divider, then the rest, scrolling inside itself. Names are in the main text color, the last line in `dust` (brighter for unread). A short list (under 8) ends with the friends who are around (one click to message them) or, if nobody is, "Start a chat". On the right, every live room is a planet (`home/Planets.tsx`) with the people in it as faces (about 46px) with name tags, mute/deafen/camera/screen badges and a "+N" chip; under it the room name, "N here" and Join room. No live rooms means "A quiet sky": a little ringed world lit by the moon, the friends who are around as small moons on its orbit, and a gold Open a room button. At the bottom, "Your spaces" (`home/SpacesBar.tsx`), centered and standing on a glowing horizon (warm light behind, a dark violet hill in front, no hard line): the label, then circle space icons (64px, with a soft warm halo; gold on hover) on a gentle arc, a mint ring when a room is live, a rose count for mentions, and New space at the end. Your call controls sit above the chat list while you're in a call. On phones it stacks: greeting, chats, then planets.
- **Desktop window** (`desktop/main.js`): on Windows the page runs edge to edge, with no grey frame or title bar. The top band (on home, the tab row) is the title bar: you drag the window by its empty parts, and Windows draws its own minimize, maximize and close buttons over its right end in `dusk-0` (`--wco-right` keeps the page clear of them; the page sends its theme so they match Simple too).
- **Inside a chat** (`layout/Horizon.tsx`): one band at the top, in `dusk-0`: the tab strip, then on the right a live room card (Join) or your call (who you're with, mic, deafen, leave), search and you. Inside a topic, a slim row under the tabs (`layout/SpaceRow.tsx`) holds the space switcher (circle icon, name, menu) and that space's topics and rooms; DMs have no row. Spaces never appear in the top bar. The chat itself is one centered column (max 1120px).
- **Shortcuts**: drawn as keys (`.keycap`).
- **Header**: 58px, a circle picture (person, group or room), title in Instrument Serif, description in `shade` (hidden on phones), pins, people and search as 36px icon buttons.
- **Message row**: avatar, name in the person's color, time next to it in `shade` (normal font; the date for older days); grouped messages hide the header and show the time on hover. Hover lights the row (`white/3%`). A small gold "New" divider marks where you left off. Mentions of you get a gold left bar (`.msg-mention`) and a faint gold tint. The toolbar floats at the top right.
- **Composer**: a raised `rounded-card` surface on `night-3` with `shadow-rise` and a hairline edge; focus turns the edge moon. The placeholder reads "Message general" (the chat name).
- **Reactions**: pills, gold outline when you reacted.
- **Voice**: tiles are `rounded-card`, speaking draws a mint ring; the control bar floats.
- **Modals and settings**: `night-2` on a dimmed, blurred backdrop, `rounded-sheet`, `shadow-sheet`.
- **Empty states**: the moon, one Instrument Serif line, one plain sentence, one action.
