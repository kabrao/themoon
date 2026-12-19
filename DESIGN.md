# TheMoon design

TheMoon should feel like being outside with friends late at night: calm, a little cinematic, never cartoonish. It's a chat app first, so the conversation is always the brightest, clearest thing on screen.

## Themes

A theme is a whole look, not a palette: it changes how home is laid out (halos or cards, sky or no sky) **and** the colors and surfaces of the whole app (tab strip, band, chat, composer, menus, popups). Pick one in Settings → Look, sound and updates (a picture of each, applies right away, saved on the device in `themoon:prefs`). Code: `client/src/lib/theme.ts` (`THEMES`, `data-theme` on `<html>`), tokens in `client/src/styles.css`.

| Theme | id | Feel | Home rooms |
| --- | --- | --- | --- |
| **Cinematic night** (default) | `night` | A photo-like night sky: deep blue-black, a faint Milky Way, fine stars, film grain, silver moonlight from the moon's side. Muted silver text. | Soft halos of light with faces and name tags on a hairline orbit (`home/HaloRooms.tsx`) |
| **Quiet luxury** | `luxe` | Warm charcoal ink, one soft gold light from the top right, almost no sky. Upright editorial serif headings, generous spacing. | Glass cards: faces, names, who's talking, Join (`home/RoomCards.tsx`) |
| **Simple** | `simple` | Light and plain, indigo accent, no sky. | Cards, on white |

The first dark theme's id was `signal` (and later the twilight look); saved `signal` (or anything unknown) becomes Cinematic night (`lib/prefs.ts`). The desktop app's window buttons follow the theme: the page sends its id over `app:theme`, `desktop/main.js` has a `TITLE_BAR_COLORS` entry per theme (the color of `dusk-0`).

## Principles

1. **One light source.** Moon gold is the only warm color. It means "this needs you": your next action, unread, a mention of you. If everything is gold, nothing is.
2. **Depth, not lines.** Surfaces step up in lightness as they come closer (window → sidebar → conversation → raised → floating). Borders are hairlines at 6–8% white, only where two surfaces of the same depth meet.
3. **Messages are text, not boxes.** Messages sit on the page in rows, grouped by person. A row lights up on hover and shows its actions; there are no chat bubbles to fight with.
4. **Quiet motion that answers you.** Things move when you do something (open, send, react, switch). Nothing loops forever except "someone is talking", "someone is typing" and Cinematic night's live sky (slow, behind everything, and it can be turned off).
5. **Friendly words.** Sentence case, plain English, no jargon (see `CLAUDE.md`).

## Color

Components use the Tailwind names (`bg-night-3`, `text-dust`, `bg-badge`…) or CSS variables, never raw hex. Each theme sets the same tokens: `@theme` holds Cinematic night (repeated under `[data-theme='night']` so its preview looks right inside another theme), `[data-theme='luxe']` and `[data-theme='simple']` swap them.

| Token | Cinematic night | Quiet luxury | Use |
| --- | --- | --- | --- |
| `night-0` | `#04060c` | `#0e0c0a` | deepest layer, inputs sunk into a surface |
| `night-1` | `#070a13` | `#161411` | the page behind a chat, home |
| `night-2` | `#0b0f1a` | `#1b1815` | conversation, popups |
| `night-3` | `#121726` | `#24201c` | raised: rows, chips, the composer |
| `night-4` | `#1a2032` | `#2d2823` | hover on raised things |
| `night-5` | `#262d42` | `#3b352e` | strong borders, pressed |
| `night-6` | `#3c445c` | `#564d43` | the rare outline that must be seen |
| `dusk-0` | `#04060c` | `#0b0a08` | the top band (tab strip), the desktop app's window buttons |
| `regolith` | `#e6e8ee` | `#f0ebe1` | main text |
| `dust` | `#a9afbe` | `#b8af9f` | secondary text |
| `shade` | `#8a91a3` | `#9a9282` | hints, times, counts (AA on night-3) |
| `moon` | `#e4e7ee` | `#efe5cf` | the accent: focus rings, the open tab's underline, selection |
| `gold` | `#e9c46f` | `#e8c272` | the one key action on a screen (`.btn-moon`): Join Late night, Start a room |
| `badge` / `badge-ink` | `#dfe3ec` / `#0b0e17` | `#efe5cf` / `#17130c` | counts and unread dots (Simple: rose and white) |
| `mint` | `#8fd0bb` | `#a6d3b8` | live: rooms, online, calls |
| `lilac`, `sky`, `amber`, `rose` | | | mentions, links, away, danger |

Other variables per theme: `--line` / `--line-strong` (hairlines), `--tab-surf` (the open tab and the page under it, so they read as one piece), `--halo-rgb`, `--orbit-*`, `--face-ring`, `--talk-ring` (halos and faces), `--card-bg`, `--card-edge`, `--card-shadow` (glass cards), `--av-filter` (pictures sit a little quieter), `--grain` (film grain over the app), `--moon-glow`.

People keep their **signature hue** (`lib/signature.ts`) for names in chat and typing dots, a little muted in Quiet luxury.

## Type

- **Hanken Grotesk** (variable) for everything you read and click. Readex Pro stays as the fallback for Arabic.
- **Instrument Serif** (`.font-display`) for display only: the greeting, headings (All chats, Your spaces, Live rooms), chat titles, room names, empty states. Italic in Cinematic night and Simple, upright and a little tighter in Quiet luxury. Never for body text, buttons or the composer.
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
- **Live sky** (Cinematic night, `sky/LiveSky.tsx`): the night sky sits behind the whole app (home and every chat, where a darker veil keeps text readable) and moves like a live wallpaper: a very slow drift and turn, twinkling stars (one canvas, about 15 frames a second, each frame only redraws the little square around each star), the Milky Way's core breathing, a shooting star every 10 to 30 seconds, a slight lean toward the mouse, and a small tilt down when you go into a chat. It holds still when Settings → Sky and motion → Live sky is off, while you share your screen, with reduced motion and in a hidden window.
- **Moving between places** (`lib/skyRouter.tsx`, `html[data-vt]` in `styles.css`): opening a chat, topic, room or space, or going home, plays a short View Transition. The page never blurs: it stays sharp and fades, and only the thing you tapped moves. The sky is its own layer underneath and keeps moving; the band on top stays put between chats. Styles, picked in Sky and motion: *Glide* (the default: the chat row or space circle glides to the middle and grows as the new place appears), *Depth* (the page sinks back and what you tap comes forward, then the new place rises), *Lift* (it swells where it is; the quickest), *Impact* (for fun: a hit in the colour of what you tapped. It swells and glows, the page flinches, the sky dips and flares, a shockwave ring in that colour runs out, and the new place lands with a rumble that settles. At the hit the whole picture cuts to a few held, stark drawings for about a quarter of a second, impact frames (`lib/impactFrames.ts`): *Ink* (black and white flipping negative and positive), *Colour* (two tones of what you hit) or *Flash* (blown out, crushed, negative), picked with localStorage `themoon:impact-frame` for now. With Impact on, typing throws sparks from the cursor, rumbles the message box and counts hits in a big fighting-game counter in the empty corner under your picture (hot metal number, a shine on every hit, words like Nice, Brutal, Savage at milestones); sending sets off two shockwaves, impact frames on the chat, a spark shower and a shake, and the message slams in, in `lib/bossFx.ts`. The world reacts too (`lib/bossWorld.ts`, `lib/crackNet.ts`): the screen is a sheet of glass, and typing breaks it like a windshield: one impact point where you type (a second or third only once you've moved far along), a small milky crushed star, 7 to 11 nearly straight cracks that stop where they run into another crack, and rings joining them, spreading with every tap. Every piece between cracks and rings sits at its own slight angle (`lib/glassGL.ts`, a piece map and a WebGL shader), so each reflects a different patch of the night sky, and a light that follows the mouse makes whole pieces flash; the crack edges catch that light by how they face it. Sending breaks it and the pieces fall away. Hop between places fast (3 moves in 12 seconds, at most every 25 seconds) and the chat melts like a lava flow (`lib/melt.ts`, one WebGL canvas over the message list only): the messages ahead of it heat up, turn orange and sag, a bright molten edge with a nearly white rim creeps down in rounded toes, some toes stretch into heavy drips that pinch off into falling beads, and behind it the surface crusts into dark plates that glow only in their cracks, brightest near the edge; then it cools to black and lifts away. Idle for a while and black ice slowly freezes over the whole page in patches, thick at the edges and clear in the middle, and the mouse cracks it as it moves; now and then it snows instead, the snow covering the whole screen like a soft floor (fine grain, low light, blue shadows in hollows, rare glints that move with the mouse) that the mouse ploughs a groove through, with banks and clumps along its sides (both drawn by WebGL in `lib/winterGL.ts`). A key, a click or the wheel clears them. Bending the page behind the glass cracks exists but is off (`themoon:boss-bend` = on), because the filter is too slow. Rarely (about 1 move in 40, never twice in 10 minutes) a painted wave rolls across (painted once into a canvas: streaked deep water, a see-through lip, lacy foam, spray) carrying a picture, `/easter/wave-rider.png` if present, otherwise a small boat of our own), *Off* (a quick fade). Speed: Relaxed, Normal or Quick (`--vt-k` scales every duration, so Quick keeps the same shape). Going home, text-only buttons, menus and dialogs, and jumps from search or the keyboard always get the quick plain fade, so looking for something never waits on an animation. Redirects, keys held down, Simple, reduced motion and browsers without View Transitions just switch.
- `prefers-reduced-motion` turns every animation and transition off (bottom of `styles.css`).

## Focus

Every interactive thing shows a 2px moon-gold ring with 2px offset on keyboard focus (`:focus-visible`), never on mouse click.

## Components

Polish references (rules only, no brand copied): the Linear, Raycast, Arc and Vercel DESIGN.md files from VoltAgent/awesome-design-md. From them: a 4/8px spacing scale, the accent only on the brand mark, primary actions, focus and the current selection, elevation from the surface ladder instead of heavy shadows, tight negative tracking on display type, and shortcuts shown as keycaps.


- **Tabs** (`layout/TabStrip.tsx`, `lib/tabs.ts`): the top left starts with a locked **Tonight** button that always takes you home (it can't be closed or moved, and shows a small real moon only when you're not looking at home, so there's only ever one moon on screen). After a thin divider come your tabs, like a browser's. By default no tab is open: you're on Tonight. "+" (Ctrl T) opens a new tab on home (it reads "New tab" until you open something in it). Going anywhere (a row in All chats, a live room, a space, search, a notification, the topics row) moves the open tab there; from Tonight it opens the chat in a new tab instead, or goes to the tab that already has it. Each tab remembers its own place (and, for this visit, how far you'd scrolled up). The × (on hover or the open tab), a middle click or Ctrl W closes a tab and opens its neighbour; closing the last one goes back to Tonight. Ctrl Tab / Ctrl Shift Tab (or Ctrl PageDown / PageUp) move through Tonight and the tabs. A chat tab shows a small circle icon, the title (and the space for a topic), a mint count for a live room, and a gold dot or rose count for unread. The address bar always shows where you are (`TabSync` in `AppShell.tsx`), and when the app opens on plain home it goes back to the open tab. Kept in localStorage (`themoon:tabs:v3`, up to 24; 1.11.9's tabs carry over, starting on Tonight).
- **Home** (`home/HomeView.tsx`): tabs on top (Find anything, friends and you on the right), tonight's real moon (`MoonMark`: a shaded moon with seas and craters, drawn once per size and phase in `lib/sky.ts`) beside the greeting, the line under it (your call first, then live rooms, else "First quarter moon tonight. Nobody's in a room yet, and 4 friends are online."). On the left "All chats" right on the page (no box): "N unread, M in all", a quiet New chat pill, unread first, an "Earlier" divider, then the rest, scrolling inside itself and fading out at the bottom. Live rooms on the right, drawn by the theme:
  - *Cinematic night* (`HaloRooms.tsx`): the sky is the app's live sky (`sky/LiveSky.tsx`, painted once per window size by `lib/sky.ts`, then moved by the GPU), with a scrim behind the list and along the bottom. Each live room is a soft halo of light with its people as faces on a thin orbit (faint at the back, brighter at the front), names under them (over them behind the orbit), mute/camera badges, "+N" when it's full. The busiest room (or yours) is big, with the screen's only gold button ("Join Late night") and "Nour is talking, Salma has the camera on"; the others are smaller with a quiet Join. Nobody in a room: the friends who are online on a dotted orbit around "Nobody's in a room yet" and a gold Start a room (opens and joins your first space's first room).
  - *Quiet luxury and Simple* (`RoomCards.tsx`): "Live rooms, 12 people in 3 rooms", the big glass card (serif name, where and how many with a mint dot, faces with names, a gold Join room, a footer with a little wave and who's talking), the others two by two with a quiet Join. Nobody in a room: one card with who's online, a gold Start a room, and chips for "Or open one of your rooms".
  At the bottom "Your spaces" under a hairline: the label on the left, then circle space icons (56px) with name and a short line (a live room in mint, new topics, who's online, Quiet tonight), a mint ring when a room is live, a count badge, and New space. It grows with the window: at 1800px and wider everything scales up (`--z` 1.2, and 1.36 from 2300px), and halo text grows with the sky (`--tk`). On phones it stacks: greeting, chats, rooms (halos one under another), spaces.
- **Desktop window** (`desktop/main.js`): on Windows the page runs edge to edge, with no grey frame or title bar. The top band (on home, the tab row) is the title bar: you drag the window by its empty parts, and Windows draws its minimize, maximize and close buttons over its right end in the theme's `dusk-0` (`--wco-right` keeps the page clear of them).
- **Inside a chat** (`layout/Horizon.tsx`): one band at the top, in `dusk-0`: the tab strip, then on the right a live room card (Join) or your call (who you're with, mic, deafen, leave), search and you. Inside a topic, a slim row under the tabs (`layout/SpaceRow.tsx`) holds the space switcher (circle icon, name, menu) and that space's topics and rooms; DMs have no row. Spaces never appear in the top bar. The chat itself is one centered column (max 1120px).
- **Shortcuts**: drawn as keys (`.keycap`).
- **Header**: 58px, a circle picture (person, group or room), title in Instrument Serif, description in `shade` (hidden on phones), pins, people and search as 36px icon buttons.
- **Message row**: avatar, name in the person's color, time next to it in `shade` (normal font; the date for older days); grouped messages hide the header and show the time on hover. Hover lights the row (`white/3%`). A small gold "New" divider marks where you left off. Mentions of you get a gold left bar (`.msg-mention`) and a faint gold tint. The toolbar floats at the top right.
- **Composer**: a raised `rounded-card` surface on `night-3` with `shadow-rise` and a hairline edge; focus turns the edge moon. The placeholder reads "Message general" (the chat name).
- **Reactions**: pills, gold outline when you reacted.
- **Voice**: tiles are `rounded-card`, speaking draws a mint ring; the control bar floats.
- **Modals**: `night-2` on a dimmed, blurred backdrop, `rounded-sheet`, `shadow-sheet`.
- **Settings** (`settings/SettingsShell.tsx`, used by your settings and a space's settings): a popup, not a page. A centered sheet (up to 980 x 820) over the dimmed, blurred app; the title in serif, Log out and × on the right; the sections as tabs along the top (groups split by a thin line, arrow keys move between them, the open one underlined in `moon`); the section scrolls inside. Esc, × or a click outside closes it. On phones it's a full-height sheet with the tabs scrolling sideways. Anything that opened the old page opens the popup, and `openModal({ type: 'userSettings', section })` still opens a given section. The admin section is called "Admin".
- **Theme picker** (`settings/LookAndSound.tsx`): three choices, each with a tiny drawing of that theme's home (drawn inside `data-theme`, so it uses the theme's own tokens), the name and one line.
- **Empty states**: the real moon, one serif line, one plain sentence, one action.
