# Loker web design system

Design Read: an admin monitor and a phone app for a PLC locker system, used by building admins at a desk or on a lobby wall and by locker users who keep their barcode on the phone, in a black and white instrument-panel language where colour only ever means a locker or device state. Dial: ENERGY 2 / RHYTHM 2 / MOTION 1.

The owner supplied an IoT device dashboard as the reference: a row of pastel figure cards, a large dark panel with a map of device cells coloured by state, white cards with a "needs attention" list below. The owner kept black and white as the base and asked for cards, strokes and colour in some parts. What was taken from the reference is the structure (figure row, dark map panel, attention list) and the idea of state colours. Hexagons, its fonts and its own colours were not taken.

## Principles

1. **Neutral base, coloured states.** Pages, panels and text are black, white and greys. The four pastel families appear only where they say what state a locker or device is in.
2. **Depth from layers and strokes.** Page, panel, inset and the dark hero panel are separate steps, each panel has a 1px stroke. No glow, gradient, glass, or large shadows. Dialogs and menus keep a small shadow because they float above the page.
3. **Colour is never the only carrier.** Every coloured cell, chip and card also says its state in words or with an icon, and disabled or unread things use stripes.
4. **One focal element per screen.** The locker map on the monitor, the barcode on the user's Status page, the table on Kelola, the connection panel on Sistem, the password form on Akun, the sign-in form on the login page.
5. **Real numbers only.** Sparklines and change chips appear only where the database has the series or the comparison period. Otherwise there is no line and no chip.

## Tokens

All tokens are CSS variables in `app/globals.css` and mapped into Tailwind with `@theme inline`, so `bg-ok`, `text-use-ink`, `bg-hero`, `font-numeral` and so on work everywhere. To bring in another palette or font, change the variables there; components only use the token names.

### Neutral layers

| Token                    | Light                          | Dark                               | Reason                                                                                                                                            |
| ------------------------ | ------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background`             | `#F2F2EF`                      | `#0C0C0C`                          | Page. One step darker than panels in light, so white panels read as raised without a shadow. Slightly warm so it is not the sterile default grey. |
| `card`                   | `#FFFFFF`                      | `#161616`                          | Panel. Holds content.                                                                                                                             |
| `inset`                  | `#F7F7F5`                      | `#1E1E1E`                          | Inside a panel: table header, toolbar, read-only blocks, chips with no state.                                                                     |
| `foreground`             | `#121212`                      | `#F2F2EF`                          | Text. 18.7:1 on panel (light), 16.1:1 (dark).                                                                                                     |
| `muted-foreground`       | `#5B5B56`                      | `#A3A39E`                          | Secondary text. 6.1:1 on page and 6.8:1 on panel (light), 7.1:1 on panel and 6.6:1 on inset (dark).                                               |
| `border`                 | `#DEDED9`                      | `#2B2B2B`                          | Panel strokes and dividers. Decorative separation, not a control edge.                                                                            |
| `border-strong`, `input` | `#8C8C86`                      | `#6E6E69`                          | Control edges (inputs, outline buttons). 3.4:1 and 3.5:1 against the panel, above the 3:1 needed for UI edges.                                    |
| `primary`                | `#121212` / white text         | `#F2F2EF` / `#121212` text         | The one filled button per area. Black, because the base is black and white.                                                                       |
| `destructive`            | `#A3153A` / white text (7.7:1) | `#F28098` / `#121212` text (7.4:1) | Destructive buttons. Same family as the alert state, so "this removes something" reads the same as "this needs action".                           |
| `ring`                   | `#121212`                      | `#F2F2EF`                          | Focus ring, solid, 2px with a 2px offset. The shadcn default ring was about 1.5:1.                                                                |
| `overlay`                | black 55%                      | black 70%                          | Dialog backdrop.                                                                                                                                  |

### Hero surface

| Token             | Light theme | Dark theme | Reason                                                                                                                                                                                                                              |
| ----------------- | ----------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hero`            | `#151515`   | `#000000`  | The locker map panel and the navigation rail. Dark in both themes so the coloured cells always sit on the same ground and look the same in both themes; in dark it goes one step below the page so it still reads as its own layer. |
| `hero-foreground` | `#F4F4F2`   | same       | Text on hero, 16.6:1.                                                                                                                                                                                                               |
| `hero-muted`      | `#A8A8A3`   | same       | Secondary text on hero, 7.7:1.                                                                                                                                                                                                      |
| `hero-border`     | `#2E2E2E`   | `#2B2B2B`  | Strokes inside the hero.                                                                                                                                                                                                            |
| `hero-raised`     | `#1F1F1F`   | `#141414`  | Controls inside the hero (segmented control track, active rail item background in dark). The auth card sits on it.                                                                                                                  |
| `hero-edge`       | `#75756F`   | same       | Edge of an input on the hero: 3.56:1 on the raised card (WCAG 1.4.11). Also the node squares of the circuit wiring.                                                                                                                 |
| `use-action`      | `#2F64D6`   | same       | Solid blue button on the auth card, with `use-action-foreground` `#FFFFFF` text. Not themed: the auth screens are dark in both themes, so the fill must not flip to the light dark-mode `use-solid`.                                |

### Semantic status set

The pastel palette is justified only by this mapping. It is used identically on every screen: map cells, chips, figure cards, alerts, table status columns.

| Family             | Meaning                                        | `fill` light / dark       | `ink` light / dark    | `solid` light / dark  | `cell` (on hero)                    |
| ------------------ | ---------------------------------------------- | ------------------------- | --------------------- | --------------------- | ----------------------------------- |
| `ok` (mint)        | Tersedia, online, pintu tertutup, berhasil     | `#D3F1E1` / `#113D28`     | `#0A4A2A` / `#A8EDC8` | `#1E8A52` / `#6AD6A0` | `#6AD6A0`                           |
| `use` (blue)       | Sedang dipakai                                 | `#DCE7FC` / `#162B52`     | `#123C86` / `#BBD0FB` | `#2F64D6` / `#86ACF6` | `#86ACF6`                           |
| `warn` (yellow)    | Degraded, wajib ganti password                 | `#FAEDBF` / `#3B3008`     | `#574000` / `#F3D97F` | `#B07D00` / `#F0CB5C` | `#F0CB5C`                           |
| `alert` (pink-red) | Perlu tindakan: pintu terbuka, PLC mati, gagal | `#FADCE2` / `#47121F`     | `#8C1131` / `#F8B9C6` | `#C8284F` / `#F28098` | `#F28098`                           |
| off (stripes)      | Nonaktif, tidak terbaca                        | neutral `inset` + stripes | `muted-foreground`    | none                  | `#2A2A2A` + stripes, edge `#6A6A66` |

- **Why pastel fills with dark text in light, deep fills with light text in dark**: a pastel block on a white panel reads as a soft label; in dark the same pastel would glare, so the fill goes deep and the text goes light.
- **Why a separate `cell` tone**: map cells live on the dark hero in both themes, so they use one bright tone with dark `cell-ink` (`#121212`) text.
- **Why stripes for off**: disabled and unread are "no state", so they get no colour; stripes keep them apart from free cells for people who cannot tell the hues apart.

Contrast, measured with the antislop contrast checker (`contrast-check.py`):

| Pair                                           | Ratio                                        | Need                   |
| ---------------------------------------------- | -------------------------------------------- | ---------------------- |
| ok ink on fill, light / dark                   | 8.61 / 9.07                                  | 4.5                    |
| use ink on fill, light / dark                  | 8.37 / 9.01                                  | 4.5                    |
| warn ink on fill, light / dark                 | 8.38 / 9.33                                  | 4.5                    |
| alert ink on fill, light / dark                | 7.32 / 9.28                                  | 4.5                    |
| ink on panel (status text without fill), light | ok 10.37, use 10.42, warn 9.82, alert 9.38   | 4.5                    |
| ink on panel, dark                             | ok 13.45, use 11.66, warn 12.96, alert 10.98 | 4.5                    |
| cell-ink on cell                               | ok 10.47, use 8.25, warn 11.96, alert 7.42   | 4.5                    |
| cell on hero (light theme `#151515`)           | ok 10.21, use 8.04, warn 11.65, alert 7.23   | 3 (UI edge)            |
| cell on hero (dark theme `#000`)               | ok 11.74, use 9.25, alert 8.32               | 3                      |
| off cell text / off edge on hero               | 13.03 / 3.36 (3.87 on black)                 | 4.5 / 3                |
| solid on panel, light                          | use 5.36, ok 4.36, warn 3.63, alert 5.42     | 3 (bars, lines, icons) |
| solid on panel, dark                           | use 7.97, ok 10.12, warn 11.55, alert 7.17   | 3                      |
| auth: `use-action-foreground` on `use-action`  | 5.36                                         | 4.5                    |
| auth: `use-action` on card (`#1F1F1F`)         | 3.07 (3.4 on `#141414`)                      | 3 (UI edge)            |
| auth: `hero-muted` on card / on input, light   | 6.90 / 7.65                                  | 4.5                    |
| auth: `alert-cell` error text on card          | 6.53                                         | 4.5                    |
| auth: `hero-edge` input edge on card / input   | 3.56 / 3.94                                  | 3 (UI edge)            |

Fills against the panel are low (about 1.2:1 light), so a fill never stands alone as a boundary: chips and figure cards also carry their state in words, and figure cards keep a stroke.

### Type

| Token          | Face                                   | Used for                                              | Reason                                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `font-display` | Bricolage Grotesque                    | Page titles, section titles, locker labels            | Kept from the existing app. Its slightly irregular, wide shapes make locker labels read as the names of things, and it is the main voice of the product.                                                                                                         |
| `font-sans`    | Geist                                  | All other text, including small numbers               | Kept. Neutral and very readable at small sizes on phones.                                                                                                                                                                                                        |
| `font-numeral` | Doto (OFL, self-hosted by `next/font`) | Only the big figures on the monitor cards             | The dot-matrix look echoes the LED and segment displays on the PLC hardware the system drives. It is a monospaced face, so figures keep one width (tabular) and do not jump when they change. Never used for text or small numbers, where dots get hard to read. |
| `font-mono`    | Geist Mono                             | Register addresses, IP addresses, temporary passwords | Values a person copies or compares character by character.                                                                                                                                                                                                       |

### Brand

Wordmark only, chosen by the owner: "LOKER" in Bricolage Grotesque ExtraBold (`font-extrabold`, `tracking-tighter`) as live text in `currentColor` (`components/logo.tsx`), so it follows the theme and the surface: 16.6:1 on the hero, 16.7:1 (light) and 17.4:1 (dark) on the page. The narrow rail uses the single "L" in the same face; the phone header uses the full word and the sign-in card uses the single "L" in a small tile. The app icon is a plain black tile with a white "L" (`app/icon.svg`, 18.7:1). Where the wordmark is a link its tap area is at least 44px. The starter "#ΣAC" mark and favicon were removed.

### Radius

`--radius` 0.625rem. Panels and cells `rounded-xl`, buttons, inputs and segmented controls `rounded-lg`, status chips fully rounded. Chips are the only pill shape: a pill reads as a label, not a control.

## Components

- **Panel** (`components/app/panel.tsx`): `card` background, 1px stroke, header with title, optional description and actions, then body. Header and body are split by a stroke so the structure reads at a glance.
- **StatusChip** (`components/app/status-chip.tsx`): pill with the state fill, the state ink and an optional icon. Tones `ok`, `use`, `warn`, `alert`, `off`, `neutral`. The text is always the state in words.
- **Figure card** (monitor): caption, big Doto numeral, optional change chip, caption line, optional sparkline at the base. Fill from the state family it counts (Loker dipakai = use, Loker kosong = ok, Pintu terbuka = alert while any door is open). Pengguna terdaftar is not a state, so its card stays neutral, and Pintu terbuka goes neutral while every door is closed. A change chip is neutral too, because a rise in use is neither good nor bad.
- **Locker cell** (identity motif): a rounded rectangle with a locker label in Bricolage and its state in words, coloured by state. A held locker also names its step (Menyimpan, Tersimpan, Mengambil) on a second line. It repeats on the monitor map and the 404 page. The map has three states, Tersedia, Dipakai and Nonaktif; there is no ending-soon state because nothing expires. A rounded rectangle was chosen over the reference's hexagons because a locker door is a rectangle.
- **Barcode block** (`components/app/barcode-card.tsx`): the user's Code 128 barcode (jsbarcode, drawn into an SVG on the client) on a white inset with black bars in both themes, because scanners need that contrast on screen and on paper, the code in Geist Mono with wide tracking below it, and a Cetak button. It is the one place where a fixed white and black are used outside the tokens. `data-print-area` marks it for the print CSS in `globals.css`, which hides the rest of the page.
- **Segmented control**: a track in `inset` (or `hero-raised` on the hero) with the active segment filled. Used for the map colouring (Status or Pintu), and the Kelola tabs.
- **DataTable**: search, sort and pages logic unchanged. Toolbar on `inset`, header row on `inset`, status columns use StatusChip, rows become stacked blocks below `md` (with the rail beside it a tablet has a phone-sized content column).
- **Rail** (`components/app-sidebar.tsx`): a narrow dark rail on `md` and up, icon over label, the active item is a filled light block. On phones the same items move to a bottom bar, because there are at most four destinations and they should stay one thumb tap away. The header carries the compact profile (initials, name, role) and Keluar.
- **No PLC status outside Sistem**: the PLC link state is shown only on the admin Sistem page (Koneksi PLC panel). The rail, phone header, dashboard and wall screen never show it, so users and the wall display carry no PLC wording.

## Icons

Lucide, kept because it is already in the project, but each icon is placed only where it names the thing: door open and door closed for door state, a question mark circle for unread, check and cross circles for online and offline, a warning triangle for a failure, wifi-off for a lost connection, a lock-open for the admin Buka button, a printer for Cetak, maximize for Layar penuh, sun and moon for the theme, a grid for the dashboard (the locker map), sliders for Kelola, a CPU for Sistem, a person for Akun. Status chips carry an icon only where the state is an action or a failure; most chips are text only, so icons do not become wallpaper.

## Motion

MOTION 1, honouring `prefers-reduced-motion` (all motion is behind `motion-safe:`).

- A locker cell whose state just changed gets one short ring (1.6 s), then it clears.
- A figure that changes slides its new value in once.
- A new line in Aktivitas terakhir slides in once; lines already on screen at page load do not move.
- No pulses, no loops, no decorative dots.

## Pages

| Screen                                      | Focal element                           | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, daftar, lupa password, password baru | The form                                | One centred dark card (`hero-raised` on `hero`, in both themes) with the logo mark in a small tile, a title, one muted line with the switch link (Daftar or Masuk), dark inputs with a leading icon and a visually hidden label, one solid blue button. From md up, faint wiring with chip-like nodes in the four corners runs toward the card; it echoes the PLC wiring the product controls, is aria-hidden, 1px in `hero-border`, no glow, gradient or animation, and is hidden on phones. No social buttons: there is no such login. |
| Monitor (admin dashboard)                   | Peta loker on the dark hero panel       | Figure row on top, map, then Perlu perhatian, Sistem, Aktivitas terakhir and the 24-hour chart.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Wall (`?wall=1`)                            | Peta loker                              | Fills the viewport height: figures on top, map left taking all remaining height, a side column with Perlu perhatian (3 rows, one line each), Sistem (one row, also while the PLC is down, since no banner repeats it) and Aktivitas (3 lines). The 24-hour chart stays on the desk view: on the wall the same series is the line on the Loker dipakai card, and the height goes to the map. No names or emails anywhere on it.                                                                                                           |
| Status (user dashboard)                     | The barcode block                       | One column on phones; from lg the barcode sits left, the locker card (label and the step in plain words, blue `use` header) and Cara pakai (Simpan, Ambil) on the right. No booking, no times: the page only shows the barcode and where the user is in the two-scan flow, and refreshes itself when a door closes.                                                                                                                                                                                                                      |
| Kelola                                      | The table panel with its segmented tabs | The admin's own locker, if any, sits above in a compact strip.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Sistem                                      | Koneksi PLC panel                       | PLC status chip, then the register map and the I/O tools side by side from 1536px.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Akun                                        | Ganti password form                     | Profile panel beside it, the barcode block below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 404, error                                  | The message                             | A striped off cell carries the code on 404.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Monitor details kept from the first version

- Admins land on the monitor at `/app/dashboard`; `?wall=1` is the wall screen. Users get their Status page there. The admin tables live at `/app/admin` (Kelola).
- **Container queries in rem**: the monitor grid switches by container width, so the same rules serve the app layout, the wall and the phone.
- **Wall type scale**: in wall mode `html` font-size is `clamp(16px, 1.25vw, 40px)` (24px at 1920), so every rem size grows together.
- **Wall theme**: dark by default while the theme follows the system, because a white screen in a lit lobby glares; an explicit choice from the Tema button is honoured.
- **No names on the wall**: cells, lists and activity show locker labels only; the core queries behind them return no names, emails or actor ids.
- **Times as HH:MM:SS with colons**: colons read better from a distance than the id-ID dots used elsewhere.
- **Perlu perhatian lists open doors only**: a held locker only moves on when its door closes, so the row says which step it is waiting in ("menunggu barang disimpan" or "diambil"). While the system is down the rows are left out, because the stored door states are stale until the PLC reports again.
- **Hourly chart**: plain HTML columns in the `use` colour (it counts lockers in use), so the axis text scales with the wall rem; a hidden table (inside an sr-only wrapper, since a table ignores the 1px sr-only box) carries the numbers for screen readers; replaced by a sentence when nothing was in use in the last 24 hours.
- **Live data**: SSE refreshes on change and on connect, plus every 30 s while the stream is open. "Diperbarui HH:MM:SS" is the render time.
- **Connection lost**: an inverted full-width block "Koneksi terputus, data mungkin lama" after 2.5 s without the stream; the 30 s refresh pauses so an outage cannot turn into a browser error page.
- **Fullscreen**: "Layar penuh" opens wall mode and asks the browser for fullscreen in the same click; where the API is missing (iPhone Safari) the in-wall button is hidden and wall mode still works.

## Figures and their data

| Card               | Numeral                                                                                    | Sparkline                                                                               | Change chip                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Loker dipakai      | Lockers held now, in any step of the two-scan flow                                         | Lockers in use per hour, last 24 hours (`lockersInUseByHour`)                           | Against the count 24 hours ago (`lockersInUseAt`), only when the database holds records older than 24 hours (`dataSince`) |
| Loker kosong       | Available lockers now                                                                      | None: disabled lockers have no history, so a past free count would be a guess           | None, same reason                                                                                                         |
| Pintu terbuka      | Doors reported open now; a dash while the PLC is down, because then no door state is known | None: door states have no history                                                       | None                                                                                                                      |
| Pengguna terdaftar | Accounts that can sign in                                                                  | New accounts per day, last 14 days, in rolling 24-hour windows (`usersRegisteredByDay`) | New accounts in the last 7 days, only when the database holds records older than 7 days                                   |

## HMI (`/hmi`)

The public screen at the lockers: a plain 7 inch monitor (800x480 or 1024x600, landscape) running a browser fullscreen. It replaces the wall view for locker users. Public route group outside `/app`: no rail, no session, no theme toggle. Flow logic is a pure reducer in `app/hmi/_components/hmi-flow.ts`; operating notes are in `docs/hmi.md`.

- **Ground**: the whole screen is the hero surface (`hero`, `hero-foreground`, `hero-muted`, `hero-raised`, `hero-edge`), dark in both themes, so the state cells look the same as on the monitor map.
- **Layout**: `fixed inset-0`, `overflow-hidden`, a column of top bar (wordmark, offline badge, Bantuan) and one screen. Sizes are viewport-height units with a pixel floor (`text-[max(40px,9dvh)]`, `h-[max(56px,13dvh)]`), so one layout fits 800x480 and 1024x600 without scrolling and grows on 1280x720. Checked with headless Edge at all three sizes: document scroll height equals the viewport.
- **Home**: Simpan and Ambil as two equal light buttons (`hero-foreground` fill, `hero` text) taking about 60% of the height, the locker cells below in one row of up to six. Both actions are neutral: colour stays reserved for states.
- **Locker cells**: the identity cell from the monitor. `ok-cell` Tersedia, `use-cell` Terpakai, `off-cell` with stripes Nonaktif, `cell-ink` text, the state always in words. Information only: cells are not buttons, the user never picks a locker. Labels drop a leading "Loker " (`Loker A03` shows as `A03`).
- **Scan prompt**: "Scan barcode kamu" as the headline, on Simpan the line "Loker dipilihkan otomatis." in `hero-foreground` semibold, the scanner hint in `hero-muted`, Batal. No locker is shown yet: the server assigns a random available one on scan.
- **All in use**: Simpan with no Tersedia cell in the last poll shows "Semua loker sedang dipakai", "Coba lagi nanti." and Kembali instead of the scan prompt.
- **Result**: the locker from the server response in a large `ok-cell` block beside "Halo {firstName}." and the instruction line (at least 40px).
- **Errors**: a warning triangle in `alert-cell`, the message as the headline, the next step in `hero-muted`, Kembali and Bantuan.
- **Offline**: a `warn-cell` pill "Offline, mencoba lagi" with the wifi-off icon in the top bar while the 3 s status poll fails.
- **Touch**: every control at least 48px high (main buttons 56px+), no hover states, `touch-manipulation`, `select-none`, long-press menu and pinch zoom blocked, viewport `maximum-scale=1`.
- **Type**: Bricolage for labels, headlines and phone numbers (`tabular-nums`), Geist for the rest. Doto is not used here: dot-matrix digits are hard to read at arm's length on a small screen.

Contrast, measured with the antislop contrast checker:

| Pair                                                   | Ratio                  | Need        |
| ------------------------------------------------------ | ---------------------- | ----------- |
| `hero-foreground` on `hero` (light / dark theme)       | 16.58 / 19.07          | 4.5         |
| `hero` text on the light button (`hero-foreground`)    | 16.58                  | 4.5         |
| `hero-muted` on `hero` (light / dark theme)            | 7.65 / 8.79            | 4.5         |
| `hero-foreground` on `hero-raised` (secondary button)  | 14.97                  | 4.5         |
| `hero-edge` button edge on `hero` (light / dark theme) | 3.94 / 4.53            | 3 (UI edge) |
| `cell-ink` on `ok-cell` / `use-cell` / `warn-cell`     | 10.47 / 8.25 / 11.96   | 4.5         |
| `hero-foreground` on `off-cell`                        | 13.03                  | 4.5         |
| `alert-cell` error icon on `hero` (dark theme)         | 8.32 (7.23 on #151515) | 4.5         |
