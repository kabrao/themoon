# TheMoon design

TheMoon should feel like being outside with friends late at night: calm, a little cinematic, never cartoonish. It's a chat app first, so the conversation is always the brightest, clearest thing on screen.

## Themes

A theme is a whole look, not a palette: it changes how home is laid out (halos or cards, sky or no sky) **and** the colors and surfaces of the whole app (tab strip, band, chat, composer, menus, popups). Pick one in Settings → Look and motion (a picture of each, applies right away, saved on the device in `themoon:prefs`). Code: `client/src/lib/theme.ts` (`THEMES`, `data-theme` on `<html>`), tokens in `client/src/styles.css`.

| Theme | id | Feel | Home rooms |
| --- | --- | --- | --- |
| **Cinematic night** (default) | `night` | A photo-like night sky: deep blue-black, a faint Milky Way, fine stars, film grain, silver moonlight from the moon's side. Muted silver text. | Soft halos of light with faces and name tags on a hairline orbit (`home/HaloRooms.tsx`) |
| **Quiet luxury** | `luxe` | Warm charcoal ink, one soft gold light from the top right, almost no sky. Upright editorial serif headings, generous spacing. | Glass cards: faces, names, who's talking, Join (`home/RoomCards.tsx`) |
| **Simple** | `simple` | Light and plain, a twilight-ink blue accent (`#2b4a8b`), clean amber for gold (`#985809`), teal-green live (`#096c53`), no sky. | Cards, on white |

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
- **Sizes:** nothing you're meant to read is under 12.5px. Meta text (times, counts, where) is 13.5px, controls 14.5px, chat rows 15.5 to 17px, messages 17px. Only the number inside a count badge is smaller.
- **JetBrains Mono** for code.

Scale (px): 11 meta · 12 small · 13 secondary · 14 UI · 15 messages (user setting) · 17 lead · 20 section title · 26–30 chat title · 40–60 greeting. Weights: 400 body, 500 UI labels and names, 600 titles. Times sit next to names in the normal font, not mono.

## Space and shape

- 4px grid: 4, 8, 12, 16, 20, 24, 32, 48.
- Radii: `rounded-chip` 8 (badges, small chips), `rounded-control` 12 (buttons, inputs, icon buttons), `rounded-card` 16 (rows, cards, the composer), `rounded-sheet` 22 (popovers, modals). Every picture is a circle: people, spaces, rooms. No rounded squares.
- Row height in lists: 58px (avatar 40). Message avatar 38.

## Empty space

Judge it with a nearly empty account (two friends, one space): that's the real site for a new group. Fill space with something useful that the app really knows, or use a layout that needs less of it. The review method is `.claude/skills/screen-review/SKILL.md`.

Pages and popups follow the same idea:

- **Sign-in, invite and reset** use the app's own sky. The moon and the card stand together as one group; on a phone the moon and name are one short row so the form comes first.
- **Rare changes are one line** (`SettingRow`): what it is, what it's set to, and a "Change" or "Delete…" button that opens the form. No open password or delete form waiting on a page.
- **Rows carry their everyday action in words** (Message, Copy, Reset link). Anything that removes, blocks or hands over power waits behind "…" and asks first, then returns to where you were (`back` on `confirmDialog`).
- **An open chat is laid out like home, never in columns.** Words on the left, starting on home's left line; people in the open sky on the right, with no panel, box or border around them. No list of chats, topics or people running the full height of the window, on either side. Say a thing once: while the big name shows who a chat is with, the top row doesn't.
- **Friends is one list**, online first. Requests show only when there are some.

## Elevation

| Token | Use |
| --- | --- |
| `shadow-rise` | raised controls (primary button, composer) |
| `shadow-pop` | menus, popovers, the message toolbar, toasts |
| `shadow-sheet` | modals, the switcher, settings |

Floating things (`.glass`) are nearly opaque (`--glass-bg` at 94%) with a blur behind, so text under them never shows through.

## Craft details

- **Lines:** on home, the chat list starts exactly on the greeting's line (`--list-in` = the moon + its gap). The small live rooms sit on one line, the same size, so their names and Join buttons are level.
- **Shadows** are the night's blue-black (`rgb(1 4 18)`), never grey, in two layers: a close one and a soft one far below.
- **Gradients that fade to nothing** (scrims, halos, masks) use several stops along a curve, not two, so there's no edge or banding in the dark.
- **Text:** headings use `text-wrap: balance`, paragraphs `pretty`. The text cursor and selection are moonlight.
- **Tooltips** draw a shortcut as a keycap: a label like "New tab (Ctrl T)" becomes "New tab [Ctrl T]".
- **Chats:** messages fade softly under the header (`.msg-scroll`) instead of being cut by its line.

## A pinch of salt (Dec 2026)

Three small personality flavors, all on (kabra picked all three). A device can keep its own list in localStorage `themoon:salt` (words separated by spaces, `none` for none) and read by `lib/salt.ts` (`data-salt` on `<html>`):

- `moonlight`: raised things (the box where you write, pills, buttons, keycaps, the gold button) get a lit edge on the moon's side and a soft sheen; faces get a thin rim of light on their upper left; the row you point at is lit from the left.
- `words`: the app speaks in nights. "Still up, Kabra?" after midnight, "Late one tonight" after 10 PM; day lines say Tonight, Last night, Thursday night; message times show only the time (the day line says the day); "New since you left".
- `moments`: your message gets a sweep of moonlight as it lands, the send arrow flies off and a new one rises, a reaction pops when it becomes yours and its count rolls, faces lift when you point at them, the moon turns a little toward you. Only things that change while you watch move.

## Motion

- Hover and press: 160ms, `--ease-glide`. Buttons press to 97%.
- Things that appear (menus, popovers, toasts): 180–220ms fade + 4–6px rise, `--ease-spring` for small things.
- Switching conversations: 220ms fade + tiny rise. New messages: 240ms rise.
- **Live sky** (Cinematic night, `sky/LiveSky.tsx`): the night sky sits behind the whole app (home and every chat, where a darker veil keeps text readable) and moves like a live wallpaper. All four pictures are real ESO photos, graded dark on the left and along the bottom where the words sit (`client/scripts/sky-photo/grade.py`; the credit in Settings and `public/sky/CREDITS.md` must stay). Never paint a sky: the painted ones looked low-res even at full size. The picture itself never turns or zooms (the GPU would resample it every frame and soften the stars), and every move lands on whole device pixels, so it stays sharp. What moves: stars that scintillate like real ones (a quick uneven flicker over a slow swell, stronger low in the sky, a hint of colour on the brightest; one canvas at device resolution, about 15 frames a second, each frame only redraws the little squares around the stars), the Milky Way's core breathing (the soft glows drift), a shooting star every 6 to 19 seconds (most faint), a faint satellite crossing every minute or two, a slight lean toward the mouse, and a small tilt down when you go into a chat. It holds still when Settings → Sky and motion → Live sky is off, while you share your screen, with reduced motion and in a hidden window.
- **Moving between places** (`lib/skyRouter.tsx`, `html[data-vt]` in `styles.css`): opening a chat, topic, room or space, or going home, plays a short View Transition. The page never blurs: it stays sharp and fades, and only the thing you tapped moves. The sky is its own layer underneath and keeps moving; the band on top stays put between chats. Styles, picked in Sky and motion: *Glide* (the chat row or space circle glides to the middle and grows as the new place appears; the new place is in by about 0.38 s), *Depth* (the page sinks back and what you tap comes forward, then the new place rises), *Lift* (the default, at Quick speed: it swells where it is; the quickest), *Impact* (for fun: a hit in the colour of what you tapped. It swells and glows, the page flinches, the sky dips and flares, a shockwave ring in that colour runs out, and the new place lands with a rumble that settles. At the hit the whole picture cuts to a few held, stark drawings for about a quarter of a second, impact frames (`lib/impactFrames.ts`): *Ink* (black and white flipping negative and positive), *Colour* (two tones of what you hit) or *Flash* (blown out, crushed, negative), picked with localStorage `themoon:impact-frame` for now. With Impact on, typing throws sparks from the cursor, rumbles the message box and counts hits in a big fighting-game counter in the empty corner under your picture (hot metal number, a shine on every hit, words like Nice, Brutal, Savage at milestones); sending sets off two shockwaves, impact frames on the chat, a spark shower and a shake, and the message slams in, in `lib/bossFx.ts`. The world reacts too (`lib/bossWorld.ts`, `lib/crackNet.ts`): the screen is a sheet of glass, and typing breaks it like a windshield: one impact point where you type (a second or third only once you've moved far along), a small milky crushed star, 7 to 11 nearly straight cracks that stop where they run into another crack, and rings joining them, spreading with every tap. Every piece between cracks and rings sits at its own slight angle (`lib/glassGL.ts`, a piece map and a WebGL shader), so each reflects a different patch of the night sky, and a light that follows the mouse makes whole pieces flash; the crack edges catch that light by how they face it. Sending breaks it and the pieces fall away. Idle for a while and black ice slowly freezes over the whole page in patches, thick at the edges and clear in the middle, and the mouse cracks it as it moves; now and then it snows instead, the snow pours in from the top edge like sifted flour (a powdery edge creeping down, fine grains dusting just ahead of it, no flakes falling across the page) until it covers the whole screen like a soft floor (fine grain, low light, rare glints that move with the mouse), and the mouse leaves a track like a tyre: flat and pressed, with tread marks and only a small lip along its edges (both drawn by WebGL in `lib/winterGL.ts`). A key, a click or the wheel clears them. Bending the page behind the glass cracks exists but is off (`themoon:boss-bend` = on), because the filter is too slow. Rarely (about 1 move in 40, never twice in 10 minutes) a painted wave rolls across (painted once into a canvas: streaked deep water, a see-through lip, lacy foam, spray) carrying a picture, `/easter/wave-rider.png` if present, otherwise a small boat of our own), *Off* (a quick fade). Speed: Relaxed, Normal or Quick (`--vt-k` scales every duration, so Quick keeps the same shape). Going home, text-only buttons, menus and dialogs, and jumps from search or the keyboard always get the quick plain fade, so looking for something never waits on an animation. Redirects, keys held down, Simple, reduced motion and browsers without View Transitions just switch.
- `prefers-reduced-motion` turns every animation and transition off (bottom of `styles.css`).

## Focus

Every interactive thing shows a 2px `moon` ring (silver, not gold) with 2px offset on keyboard focus (`:focus-visible`), never on mouse click.

## Components

Polish references (rules only, no brand copied): the Linear, Raycast, Arc and Vercel DESIGN.md files from VoltAgent/awesome-design-md. From them: a 4/8px spacing scale, the accent only on the brand mark, primary actions, focus and the current selection, elevation from the surface ladder instead of heavy shadows, tight negative tracking on display type, and shortcuts shown as keycaps.


- **Tabs** (`layout/TabStrip.tsx`, `lib/tabs.ts`): the top left starts with a locked **Tonight** button that always takes you home (it can't be closed or moved, and shows a small real moon only when you're not looking at home, so there's only ever one moon on screen). After a thin divider come your tabs, like a browser's. By default no tab is open: you're on Tonight. "+" (Ctrl T) opens a new tab on home (it reads "New tab" until you open something in it). Going anywhere (a row in All chats, a live room, a space, search, a notification, the topics row) moves the open tab there. From Tonight, going somewhere stays on Tonight: no tab is made by itself and Tonight keeps its name. A tab is only made by "+" or by dragging a chat (a row in All chats, a topic in the topics row) onto the tab row or the "+", where a moonlight bar shows where it lands ("Open in a new tab" on the right-click board does the same). Tabs can be dragged to reorder. Each tab remembers its own place (and, for this visit, how far you'd scrolled up). The × (on hover or the open tab), a middle click or Ctrl W closes a tab and opens its neighbour; closing the last one goes back to Tonight. Ctrl Tab / Ctrl Shift Tab (or Ctrl PageDown / PageUp) move through Tonight and the tabs. A chat tab shows a small circle icon, the title (and the space for a topic), a mint count for a live room, and a gold dot or rose count for unread. The address bar always shows where you are (`TabSync` in `AppShell.tsx`), and when the app opens on plain home it goes back to the open tab. Kept in localStorage (`themoon:tabs:v3`, up to 24; 1.11.9's tabs carry over, starting on Tonight).
- **Home** (`home/HomeView.tsx`): tabs on top (Find anything, friends and you on the right), tonight's real moon (`MoonMark`: a shaded moon with seas and craters, drawn once per size and phase in `lib/sky.ts`) beside the greeting, the line under it (your call first, then live rooms, else "First quarter moon tonight. Nobody's in a room yet, and 4 friends are online."). On the left "All chats" right on the page (no box): "N unread, M in all", a quiet New chat pill, unread first, an "Already read" divider, then the rest. The list ends on a whole row, never through one, with "5 more chats" under it (`useWholeRows`). With three chats or fewer each row is bigger and shows its last three messages, so a quiet home still has something to read, and with fewer than five friends there's a way to invite more under them. Live rooms on the right, drawn by the theme:
  - *Cinematic night* (`HaloRooms.tsx`): the sky is the app's live sky (`sky/LiveSky.tsx`, painted once per window size by `lib/sky.ts`, then moved by the GPU), with a scrim behind the list and along the bottom. Each live room is a soft halo of light with its people as faces on a thin orbit (faint at the back, brighter at the front), names under them (everyone on the front half of the orbit, spread evenly so faces never touch; the orbit fades out behind the room's name), mute/camera badges, "+N" when it's full. The busiest room (or yours) is big, with the screen's only gold button ("Join Late night") and "Nour is talking, Salma has the camera on"; the others are smaller with a quiet Join. A soft pool of night sits behind each halo, so the Milky Way never runs through names. Nobody in a room: your friends, big, on a dotted orbit right of the bright band (where a chat's people are), around "Nobody's in a room yet" and a gold Start a room (opens and joins your first space's first room).
  - *Quiet luxury and Simple* (`RoomCards.tsx`): "Live rooms, 12 people in 3 rooms", the big glass card (serif name, where and how many with a mint dot, faces with names, a gold Join room, a footer with a little wave and who's talking), the others two by two with a quiet Join. Nobody in a room: one card with who's online, a gold Start a room, and chips for "Or open one of your rooms".
  At the bottom "Your spaces" under a hairline, open on the page with no boxes: each space is its picture, name and a short line (what's new, who's around, Quiet tonight), and under it up to four of its topics and rooms as buttons (live rooms in mint and new topics first), so home opens any of them in one click. On phones they stay circles. When nobody's in a room, the quiet sky shows your friends (dimmed if they're offline) and your other rooms, and says "nobody's in a room" once. It grows with the window: at 1800px and wider everything scales up (`--z` 1.2, and 1.36 from 2300px), and halo text grows with the sky (`--tk`). On phones it stacks and scrolls as one page: greeting, a slim plate with each live room and a quiet Join (so a Join is on the first screen; the halo or card further down keeps the gold one), chats on a soft dark veil, rooms (halos one under another), then spaces. Galactic core shows its quieter arm on phones, so the bright core isn't behind the list.
- **Desktop window** (`desktop/main.js`): on Windows the page runs edge to edge, with no grey frame or title bar. The top band (on home, the tab row) is the title bar: you drag the window by its empty parts, and Windows draws its minimize, maximize and close buttons over its right end in the theme's `dusk-0` (`--wco-right` keeps the page clear of them).
- **Inside a chat** (`layout/AppShell.tsx`): one band at the top, in `dusk-0` (`layout/Horizon.tsx`): the tab strip, then on the right a live room card (a quiet Join: mint text on a hairline, never filled, so the page's gold action stays the only loud one) or your call, search and you. Under it, the conversation and its people:
  - *The people in the sky* (`chat/ChatSky.tsx`, from 1180px, 36% of the window, hidden with the people button in the top row, `showMembers`): the same orbits as home. A friend: their big picture with you as the small moon beside it, how they are, Call and Video. A group: its people, Call everyone, Add friends. A topic: one thing, never a stack: the space's busiest live room with Join and "7 more people around", or, with no live room, its people (five spots, the last one "+N"), Start a room and Invite friends. At the bottom, level with the message box: faces of other chats with something new, else the chat's newest pictures, else nothing.
  - *The chat*: plain rows, text at 17px (bigger from 1700px and 2200px), 46px faces, up to 86 characters a line. In a space, one 54px row (`layout/SpaceRow.tsx`) is the only bar: the space switcher, its topics and rooms (the open one is the title), and search, pins and the people button at the right end. Chats with friends have the name instead. Don't add a second bar that repeats the topic's name.
  - *A short chat* (a dozen messages or fewer) sits right above the message box, so you read and type in one place. Its name in big serif (`ChatHero`) and one line about it stand directly over the first words, and the rest of the window is open sky, nearly as clear as on home. Once it's longer than the window it's a normal chat with the name in the top row. Phones keep the centered cover (`chat/Cover.tsx`) with Call, Video and Profile. Never fill space with made-up content.
  - *A room before you join* (`voice/VoiceChannelView.tsx`): the same orbit as on home, close up: its people on it, its name inside, the gold Join under it. Nobody there: the moon, the name and Join.
- **Right-click a chat** (`chat/ChatBoard.tsx`, a row in All chats or a tab): a board, not a bare list. A friend's card (banner, picture, name, status, what they're up to, about them, spaces you share), then Open, Call, Video and Profile as four quiet tiles, then Open in a new tab, Mark as read, Copy username, friend and block. A group shows its faces; a topic or room its space, description and who's around, then the topic menu.
- **Keys and app feel**: Escape goes back to Tonight once nothing else wants it (a dialog, menu, panel, reply or text you're writing gets it first). Text can only be selected where you'd copy it: messages, what you type, about-me text and code (`styles/tabs-chat.css`); pictures and links can't be dragged loose. Settings has its own button beside your picture; your picture has no tooltip.
- **Shortcuts**: drawn as keys (`.keycap`).
- **Icons**: lucide, drawn with one 1.6px line at every size (1.4px at 13px and under, 1.3px in the badges on faces), set in `styles/polish-home.css`. Don't pass `strokeWidth`.
- **Sliders**: every `<input type="range">` gets a 4px `night-5` track filled with `moon` up to the thumb (pass `style={rangeFill(value, min, max)}` from `lib/format.ts`), an 18px thumb with a soft rim, `styles/polish-settings.css`.
- **Header**: 58px, a circle picture (person, group or room), title in Instrument Serif, description in `shade` (hidden on phones), pins, people and search as 36px icon buttons.
- **Message row**: avatar, name in the person's color, time next to it in `shade` (normal font; the date for older days); grouped messages hide the header and show the time on hover. Hover lights the row (`white/3%`). A small gold "New" divider marks where you left off. Mentions of you get a gold left bar (`.msg-mention`) and a faint, clearly warm gold wash (`--mention-wash-rgb`), and the @you chip turns gold (`.mention-me`, `--mention-me-fg/bg`); other people's mentions keep the lilac chip. The toolbar floats at the top right.
- **Composer**: a raised `rounded-card` surface on `night-3` with `shadow-rise` and a hairline edge; focus turns the edge moon. The placeholder reads "Message general" (the chat name).
- **Reactions**: pills, gold outline when you reacted.
- **Voice** (`voice/VoiceStage.tsx`): a spotlight with floating circles. One picture fills the stage and everyone else floats over its right edge as circles (camera inside, mint ring while talking, red mute/deafen badge, name under) in a frosted column that slides aside after 3.5 s without the mouse; on phones they're a frosted row over the bottom. Too many to fit: the column or row scrolls and fades at the edge (`[data-vfade]` / `[data-fade]`). Who's big: a screen share always (someone else's over your own; chips "Show Salma" and "Back to the screen" swap), else the friend who has kept talking for 1.5 s (the new one fades in), else the first friend with a camera on. Click anyone to pin them; click again or "Unpin" to go back to auto. Alone: one centered tile, at most 1040px wide. Someone else's stream isn't watched until you click it: until then it's a dimmed, blurred glimpse (drawn small, so only the stream's small copy is fetched) with a gold "Watch Hamza's screen" button, its sound stays off, and it doesn't count in the sharer's "What friends see" (`watching` in `voice.ts`). While you watch, the circles fold to a slim edge of coloured dots (a dot pulses softly while that person talks; talking never unfolds them); hovering the dots grows them back into the column (200ms, `--ease-glide`) and they fold 600ms after you leave. On phones they fold to a small "6 people" pill in the corner; a tap opens the row, a tap outside or 3 s folds it. "Stop watching" goes back. Corner items stay clear of the stream's sound slider; reduced motion switches instantly. The control bar floats at the bottom and is the room's only set of call buttons (while you look at the room you're in, the band's call card shows just where you are and who's there, and on phones it's hidden).
- **Modals**: `night-2` on a dimmed, blurred backdrop, `rounded-sheet`, `shadow-sheet`.
- **Settings** (`settings/SettingsShell.tsx`, used by your settings and a space's settings): a popup, not a page. A centered sheet (up to 980 x 800) over the dimmed, blurred app. On the left a quiet list, sunk one step (`night-1`): the title in serif (a space shows its picture beside its name), then the sections in groups under small `shade` labels (Your account / On this device / This server; This space / People / Just you), each row a lucide icon and a label, the open one lit (`--row-on`) with a short `moon` mark on its left. Up/Down, Home and End move through the list. The open section fills the right, its title in serif and the × at the top right. Phones: the list is its own page (48px rows in raised cards, a chevron on each); a row opens its section as the next page with a "‹ Settings" back button. Esc, × or a click outside closes it. `openModal({ type: 'userSettings', section })` (or `guildSettings`) opens a given section, straight to its page on phones. The version and "Check for updates"/"Reload" sit quietly at the bottom of your settings' list. Saving works one way: a floating "You have unsaved changes" bar (`SaveBar`) shows only once something changed. One right edge: every card runs the full width of the section, and the text fields inside keep 448px. Controls a theme can't use aren't shown (the live sky outside Cinematic night; in Simple, a short note replaces the motion choices).
- **Profile editor** (`settings/ProfileStudio.tsx`, Settings → Profile): not a form beside a preview. Your card sits on a stage (the real sky in Cinematic night, the theme's own page in the others) and is the editor: name, status (emoji button, clear) and about me are typed right on it and save by themselves ("Saving" / "Saved" top right; Esc puts a field back). It's the one section without the save bar: it's a live card, not a form. The banner and picture each open a small menu: pictures used before, Upload (straight to your files), Take a photo, Find a GIF, Pick a night sky (banners: strips cut from the real sky photos in `public/sky`, `lib/skyScenes.ts`), Remove (an Undo pill on the stage, no confirm). Beside it: profile color (muted night colors in circles; pointing tries one on, three from your picture), "See it in" another theme (the stage takes that theme), and Editing / As friends see it (the real card, buttons inert). No pronouns. The framer (`PictureFramer.tsx`) lays the picture out to fit and starts at the zoom that just fills the frame, so the whole picture shows when it can.
- **Theme picker** (`settings/LookAndSound.tsx`): three choices, each with a tiny drawing of that theme's home (drawn inside `data-theme`, so it uses the theme's own tokens), the name and one line.
- **Empty states**: the real moon, one serif line, one plain sentence, one action.
