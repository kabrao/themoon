# TheMoon design

The look is called **Moonrise**. TheMoon should feel like being outside with friends late at night: deep blue-black sky, one warm source of light (the moon), and everything else calm. It's a chat app first, so the conversation is always the brightest, clearest thing on screen.

All values live as CSS variables in `client/src/styles.css` (`@theme` plus `:root`). Components use the Tailwind names (`bg-night-3`, `text-dust`, `rounded-card`, `shadow-pop`…), never raw hex values.

## Principles

1. **One light source.** Moon gold is the only warm color. It means "this needs you": your next action, unread, a mention of you. If everything is gold, nothing is.
2. **Depth, not lines.** Surfaces step up in lightness as they come closer (window → sidebar → conversation → raised → floating). Borders are hairlines at 6–8% white, only where two surfaces of the same depth meet.
3. **Messages are text, not boxes.** Messages sit on the page in rows, grouped by person. A row lights up on hover and shows its actions; there are no chat bubbles to fight with.
4. **Quiet motion that answers you.** Things move when you do something (open, send, react, switch). Nothing loops forever except "someone is talking" and "someone is typing".
5. **Friendly words.** Sentence case, plain English, no jargon (see `CLAUDE.md`).

## Color

Dark (default, "Moonrise"): a black-blue night, a pale real moon, and gold for "this needs you".

| Token | Value | Use |
| --- | --- | --- |
| `night-0` | `#06090f` | window, the deepest layer, inputs sunk into a surface |
| `night-1` | `#0a0e19` | the band and the active tab (`--tab-surf`) |
| `night-2` | `#0c1120` | conversation and pages |
| `night-3` | `#121829` | raised: rows, chips, the composer |
| `night-4` | `#1a2236` | hover on raised things, secondary buttons |
| `night-5` | `#262f47` | strong borders, scrollbars, pressed |
| `night-6` | `#3a4563` | the rare outline that must be seen |
| `regolith` | `#ece7da` | main text |
| `dust` | `#a8adbc` | secondary text |
| `shade` | `#858b9e` | hints, timestamps, placeholders |
| `moon` | `#f3ecd2` | the accent (hi `#fffaeb`, lo `#d9cfa9`); text on it is `ink` `#0a0e19` |
| `gold` | `#f2c75c` | unread dots, the "New" divider, the bar on mentions of you |
| `lilac` | `#b9a8ff` | activity, custom status, mentions of you in text |
| `mint` | `#7fd8be` | live: voice, calls, online, live rooms |
| `sky` | `#8fb4ff` | links |
| `rose` | `#ff5d78` (lo `#ec4463`) | danger, mention counts |
| `amber` | `#ffb547` | away, warnings |
| `snow` | `#ffffff` | the rare pure white (moon highlights) |

`--tab-surf` is the surface the active tab shares with the page under it, so the tab and the chat header read as one piece.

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


- **Tabs** (`layout/TabStrip.tsx`, `lib/tabs.ts`): the top left is a Chrome-style tab strip, on home and inside chats. A pinned "Tonight" tab (no close) goes home; it shows a small moon everywhere except home, so there is only ever one moon on screen. Then the chats, topics and rooms you have open: a small circle icon, the title (and the space for a topic), a mint count for a live room, a gold dot or rose count for unread, and a close button on hover or when active (middle-click closes too). "+" finds a chat, starts a new one or opens a space. Opening a chat adds or activates its tab; tabs are kept in localStorage (`themoon:tabs`, up to 12).
- **Home** (`home/HomeView.tsx`): the whole window is the night sky (`home/StarCanvas.tsx`; still with reduced motion). Top: the tab strip on the left, Find anything (Ctrl K), friends with a request badge and you on the right. Tonight's real moon sits beside the greeting; the line under it reads your call first, then the live rooms. On the left, "All chats" (`layout/ChatList.tsx`): "N unread, M in all", New chat by the heading, unread first, an "Earlier" divider, then the rest, scrolling inside itself with a fade. On the right, every live room is a planet (`home/Planets.tsx`) with the people in it as faces (about 46px) with name tags, mute/deafen/camera/screen badges and a "+N" chip; under it the room name, "N here" and Join room. Nobody around means a quiet sky. At the bottom, "Your spaces" (`home/SpacesBar.tsx`): circle space icons on a gentle arc, a mint ring when a room is live, a rose count for mentions, and New space at the end. Your call controls sit above the chat list while you're in a call. On phones it stacks: greeting, chats, then planets.
- **Inside a chat** (`layout/Horizon.tsx`): one band at the top: the tab strip, then on the right a live room card (Join) or your call (who you're with, mic, deafen, leave), search and you. Inside a topic, a slim row under the tabs (`layout/SpaceRow.tsx`) holds the space switcher (circle icon, name, menu) and that space's topics and rooms; DMs have no row. Spaces never appear in the top bar. The chat itself is one centered column (max 1120px).
- **Shortcuts**: drawn as keys (`.keycap`).
- **Header**: 58px, a circle picture (person, group or room), title in Instrument Serif, description in `shade` (hidden on phones), pins, people and search as 36px icon buttons.
- **Message row**: avatar, name in the person's color, time next to it in `shade` (normal font; the date for older days); grouped messages hide the header and show the time on hover. Hover lights the row (`white/3%`). A small gold "New" divider marks where you left off. Mentions of you get a gold left bar (`.msg-mention`) and a faint gold tint. The toolbar floats at the top right.
- **Composer**: a raised `rounded-card` surface on `night-3` with `shadow-rise` and a hairline edge; focus turns the edge moon. The placeholder reads "Message general" (the chat name).
- **Reactions**: pills, gold outline when you reacted.
- **Voice**: tiles are `rounded-card`, speaking draws a mint ring; the control bar floats.
- **Modals and settings**: `night-2` on a dimmed, blurred backdrop, `rounded-sheet`, `shadow-sheet`.
- **Empty states**: the moon, one Instrument Serif line, one plain sentence, one action.
