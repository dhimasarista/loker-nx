# CATOPUMA design direction

Two themes live side by side:

- **App (`app/app/*`)**: the original shadcn neutral tokens, sidebar and header exactly as first delivered. Only chart colors use the reef palette.
- **Landing pages, login, 404, error**: the `.reef` theme, a soft, rounded layout in the owner's five-color reef palette plus white. Not brutalist.

The palette was supplied by the owner as an image. The hex values were read off it by eye, so replace them in `app/globals.css` if you have the exact ones.

## Palette

| Token  | Hex       | Used for                                                                                                          |
| ------ | --------- | ----------------------------------------------------------------------------------------------------------------- |
| Ink    | `#051A28` | Text, code blocks, dark theme background                                                                          |
| Deep   | `#033D52` | Primary buttons, footer, dark panels, dark theme cards                                                            |
| Signal | `#D93B00` | Highlight blocks, one key tile per screen. Supplied `#DC3C00`, darkened one step so white text passes AA (4.59:1) |
| Teal   | `#0086A0` | Large type, chart series, decorative blocks. White on teal is 4.27:1, so never small text                         |
| Cyan   | `#0DB1CA` | Hero bands, active states, accent text on dark. Ink text on cyan is 6.9:1                                         |
| White  | `#FFFFFF` | Page background                                                                                                   |

Muted surfaces and muted text are `color-mix` blends of ink or cyan with white, not extra colors.

## Pages

There is one home page. Its hero follows a reference supplied by the owner: a heavy three-line headline, a round secondary button and a large pill button on the left, and a cluster of soft glass cards around one big card on the right. The cluster is laid out on a 300 x 250 grid scaled with container query units, and its numbers are labeled sample data.

| Route      | Concept                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `/`        | Hero from the reference, fact blocks, contents cards                                             |
| `/about`   | Centered headline, photo mosaic with two stat cards, story band with four figures, values, tools |
| `/contact` | Large headline, three ways to reach us, bordered form card                                       |

The contact page follows a second owner-supplied reference. Phone number, office address and social icons from that reference are left out because there is no real data for them. The form composes a `mailto:` link.

## Header and footer

- Header: follows an owner-supplied reference. Transparent with no bottom line, so it blends into the page. Logo left, Home / About / Contact in the center, Instagram and LinkedIn icons plus a four-square icon on the right, separated by thin vertical rules. The four-square icon opens a dropdown with Log in and Dashboard (plus the three page links on small screens). Once the page scrolls it gets a blurred translucent background. It is sticky, not floating, and overlaps the top of the page, so the first section of each landing page adds its own top padding. The manual theme toggle is not in this header, so the theme follows the system.
- Instagram and LinkedIn point at the platform home pages. They are placeholders in `components/landing/nav-links.ts` until the real profile URLs are set.
- Footer: the owner-supplied harbor photograph (`public/assets/footer-city.webp`, converted from the original PNG). The footer sky starts at the page background and the top of the photo is faded out with a CSS mask, so the footer joins the page above without an edge. In the dark theme the photo is dimmed. Keep the last section of every landing page on the plain background so the seam stays invisible.

## Type

Bricolage Grotesque for headings (`font-display`), Geist for text and Geist Mono for code, the latter two as in the original project.

## Content rules

- Counts and claims come from the repo.
- Dashboard and analytics numbers are labeled sample data (`lib/sample-data.ts`).
- Screens with no backend say so on the page.
- The three photographs on `/about` are placeholders (laptops and code, no faces). The footer photo was supplied by the owner.
- Every figure on `/about` is a count from the repository. The reference's percentages were not copied.
- The sidebar and header show the signed-in user (name, email, role) and a Keluar button. The mock search, mail, bell, avatar photo and dashboard switcher were removed when auth landed.

## Monitor dashboard

Design Read: wall-mounted status monitor for lockers in a building lobby, seen from 2 to 3 metres by passers-by and the admin, calm technical language. Dial: ENERGY 1 / RHYTHM 2 / MOTION 1.

Admins land on the monitor at `/app/dashboard`; `?wall=1` is the wall screen. Users keep the phone view (own locker or booking). The admin tables moved unchanged to `/app/admin` (sidebar item Kelola). One reason per decision:

- **Layout**: figures and the hourly chart share the top row, the board fills the left, system and lists stack on the right, because the board is the content and the rest annotates it.
- **Container queries in rem**: the grid switches by container width, not viewport, so the same rules serve the sidebar layout, the wall and the phone.
- **Wall type scale**: in wall mode `html` font-size is `clamp(16px, 1.25vw, 40px)` (24px at 1920), so every rem-based size grows together and body text stays at least 24px from 3 metres.
- **Wall fits 1080**: 24 lockers, figures, system, ending soon and 8 activity lines fit 1920x1080 and 1366x768 without scrolling; above 24 lockers the tiles narrow and the page may scroll, never paginates.
- **Wall theme**: dark by default while the theme follows the system, because a white screen in a lit lobby glares and draws the eye from across the room; an explicit choice from the Tema button is honoured.
- **Neutral tokens**: the monitor uses the app's shadcn neutral tokens, as the rest of `app/app/*` does.
- **Signal #D93B00**: on exactly one element, the one that needs action: the system banner when the gateway or PLC is down, otherwise the "Pintu terbuka sekarang" figure when a door is open, otherwise nothing. White on Signal is 4.59:1.
- **Chart color**: the one series uses `--chart-1` (Deep #033D52 light, Cyan #0DB1CA dark) from the reef palette, 11.7:1 and 7.0:1 against the card.
- **State without color**: in use is a filled tile with a dark edge, free is an empty tile, disabled is a dashed edge, and each tile says its state in words; an open door is an inverted label with a door icon.
- **No names on the wall**: tiles, lists and activity show locker labels only, because the screen is public; the core queries behind it return no names, emails or actor ids.
- **Bricolage Grotesque** for the page title, section titles and locker labels, so the labels read as the names of things; **Geist** for everything else including the big numerals, which dataviz asks to stay in the text face.
- **Numerals**: proportional figures at text-6xl for the four key figures; tabular figures only where values line up (times, remaining time, axis).
- **Times as HH:MM:SS with colons**: colons read better from a distance than the id-ID dots used elsewhere.
- **Hourly chart**: plain HTML columns so the axis text scales with the wall rem; one series so no legend; bars capped at 1rem, 4px top radius; the hidden table and hover text carry the numbers; the chart is replaced by a sentence when nothing was in use in the last 24 hours.
- **System status**: two one-line rows when everything is fine; a full-width banner with what fails, what it means for the doors and when the gateway was last seen when it is not, because that is the most important fact on a wall.
- **Segera berakhir**: shown only when a rental ends within 24 hours, at most 3 rows plus "dan N loker lain", so the wall never scrolls for it.
- **Activity**: last 8 successful locker actions from the audit log as "Loker A03 dipakai" lines with time, and an honest empty line when there are none.
- **Live data**: SSE refreshes on change and on connect, plus every 30 s while the stream is open so remaining time and last-seen stay current; "Diperbarui HH:MM:SS" is the render time.
- **Connection lost**: an inverted full-width block "Koneksi terputus, data mungkin lama" after 2.5 s without the stream, with the time of the last data; the 30 s refresh pauses so an outage cannot turn into a browser error page.
- **Motion**: only a short ring on a tile whose state just changed, transition skipped under reduced motion; no pulses, no decorative dots.
- **Icons**: only where they name the thing: door open, door closed, unknown, check and cross for online and offline, warning for the banner, no-signal for the lost connection, maximize, sun and moon on their buttons, sliders for Kelola.
- **Focus**: monitor and phone controls add a solid foreground ring (`lib/focus-ring.ts`), because the default ring is about 1.5:1 on white.
- **Phone view**: one column, full-width 44px controls, time remaining in words above the exact end date, so the person standing at the locker sees what matters first.
- **Fullscreen**: "Layar penuh" opens wall mode and asks the browser for fullscreen in the same click; where the API is missing (iPhone Safari) the in-wall button is hidden and wall mode still works.
