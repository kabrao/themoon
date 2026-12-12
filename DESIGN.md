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

Dark (default, "Moonrise"):

| Token | Value | Use |
| --- | --- | --- |
| `night-0` | `#07081a` | window, the deepest layer, inputs sunk into a surface |
| `night-1` | `#0c0e22` | sidebar |
| `night-2` | `#10132b` | conversation and pages |
| `night-3` | `#171a36` | raised: rows, chips, the composer |
| `night-4` | `#1f2344` | hover on raised things, secondary buttons |
| `night-5` | `#2b2f58` | strong borders, scrollbars, pressed |
| `night-6` | `#40457a` | the rare outline that must be seen |
| `regolith` | `#f2f1fa` | main text |
| `dust` | `#b1b3d0` | secondary text |
| `shade` | `#7b7ea3` | hints, timestamps, placeholders |
| `moon` | `#ffc94d` | the accent (hi `#ffda80`, lo `#f0b429`); text on it is `ink` `#1b1300` |
| `lilac` | `#a898ff` | activity, custom status, mentions of you in text |
| `mint` | `#3ddc97` | live: voice, calls, online |
| `sky` | `#7db2ff` | links |
| `rose` | `#ff5d78` | danger, mention counts |
| `amber` | `#ffb547` | away, warnings |

The **aurora** (`--aurora`, a violet `#7c6cff` at low alpha) is only used as ambient light behind the top of the sidebar and the conversation, never on controls.

Light ("Simple"): white and lavender-grey surfaces, `regolith #14152a`, accent indigo `#4f46e5` (gold fails contrast on white). Same rules.

People keep their **signature hue** (`lib/signature.ts`): avatars without a picture use a two-stop gradient of it, names in chat and typing dots use it.

## Type

- **Onest** (variable) for everything you read and click. Readex Pro stays as the fallback for Arabic.
- **Bricolage Grotesque** (variable) for display only: page titles, the channel title, the greeting, the sign-in heading, empty states. Never for body text or buttons.
- JetBrains Mono for code.

Scale (px): 11 meta · 12 small · 13 secondary · 14 UI · 15 messages (user setting) · 17 lead · 20 section title · 26 page title · 34 hero. Weights: 400 body, 500 UI labels and names, 600 titles. Display text gets `letter-spacing: -0.02em`.

## Space and shape

- 4px grid: 4, 8, 12, 16, 20, 24, 32, 48.
- Radii: `rounded-chip` 8 (badges, small chips), `rounded-control` 12 (buttons, inputs, icon buttons), `rounded-card` 16 (rows, cards, the composer), `rounded-sheet` 22 (popovers, modals). Avatars are circles, spaces are rounded squares.
- Row height in lists: 52px (avatar 40). Message avatar 38.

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


- **Home ("Living sky", 1.10.0)**: the whole window is the night sky, with no horizon line (`home/HomeView.tsx`). A canvas draws three layers of slowly twinkling stars that drift with the mouse, and a rare shooting star (`home/StarCanvas.tsx`; still with reduced motion, paused when hidden). Tonight's real moon sits beside the greeting and breathes softly; hover it for the phase. The line under the greeting reads your call first, so it never says nobody's around while you're talking. Every live room is a planet (`home/Planets.tsx`): its tint comes from the room, its ring from the space, and the people in it are moons on tilted orbits. You and your friends are big and bright on the inner orbit, everyone else is small and soft on the outer one, and a busy room gets a "+N" pill. Hovering a planet slows its orbit, lights it up and shows who's there with Join room / Open the room. No rooms means "A quiet sky" and an "Open a room" button. "New for you", "Earlier" and "Spaces" live in a frosted dock along the bottom (`home/HomeDock.tsx`) that shows only the headings until you hover it, scroll down or click the handle; Esc puts it away. Your call controls ride on its top edge.
- **Layout ("Horizon", 1.9.0)**: no sidebars. Anywhere else the sky folds into the band (`layout/Horizon.tsx`): a top row (Tonight, lens chips for Everything, Chats and each space, search, friends, you) and a row of chat moons along the horizon. Recent chats rise a little higher, a gold crescent on the rim means something new (`.chat-moon[data-new]`), hovering a moon peeks at the last lines, and a live room or your call sits on the right. Clicking the active space chip opens the space menu. The chat itself is one centered column (max 1120px).
- **Shortcuts**: drawn as keys (`.keycap`).
- **Header**: 56px, title in Bricolage, subtitle in `shade`, actions as 36px icon buttons.
- **Message row**: avatar, name in the person's color, time in `shade`; grouped messages hide the header and show the time in the gutter on hover. Hover lights the row (`white/3%`). Mentions of you get a gold left bar and a faint gold tint. The toolbar floats at the top right.
- **Composer**: a raised `rounded-card` surface with `shadow-rise`; focus brightens its edge.
- **Reactions**: pills, gold outline when you reacted.
- **Voice**: tiles are `rounded-card`, speaking draws a mint ring; the control bar floats.
- **Modals and settings**: `night-2` on a dimmed, blurred backdrop, `rounded-sheet`, `shadow-sheet`.
- **Empty states**: the moon, one Bricolage line, one plain sentence, one action.
