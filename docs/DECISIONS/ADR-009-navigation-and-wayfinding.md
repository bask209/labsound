# ADR-009: Simpler navigation: four destinations, an always-visible ABX door, room-to-room wayfinding

Status: accepted (ux/nav lane, 2026-12-14) · Owner feedback 2026-12-14: "Page is too complex to navigate." and "ABX test is a must."

## Context (audit, before)
- **Header:** 8 top-level items (Discover, Museum, Challenges, Audio Lab, Your Hearing, My Results, Audio Quality, Open Science) plus language, settings and theme buttons. Because the list was so wide, everything below 1360 px collapsed into a hamburger, so a 1280 px laptop got the phone menu.
- **Home:** 6 sections with about 21 entry points that overlapped: 3 hero buttons, 3 "tools", 3 "questions", a 12-tile room bento and the promise. The page was 5,950 px tall on desktop and 9,850 px on a phone.
- **Rooms:** a breadcrumb was the only cue. Previous and next doors appeared only if the visitor had first chosen a journey on the atlas.
- **Clicks for a first-time visitor (desktop):** ABX test took 1 click (hero), but on a phone the only route was the hero button or menu → Challenges → ABX. Any room took 1 click, or 2 through Museum. My Results took 1 click on desktop and 2 on a phone. The next room took 2 (back to Museum, then pick).

## Decision
1. **Four destinations:** Museum · Test your ears (`/challenges`, which also covers Your Hearing) · Audio Lab (which also covers Audio quality) · My Results. A parent item stays highlighted on its child pages (`aria-current="true"`; `"page"` only on the exact page). The Challenges page title now matches the nav label.
2. **An ABX door on every page:** a lemon "A B X" pill in the header on desktop and tablet. On phones it becomes the first and biggest card in the menu. ABX is never more than 1 click away (or 2 taps on a phone: menu, then the card).
3. **"More" holds the rest:** Home, Your Hearing, Audio Quality, Guides, Open Science and Glossary sit in a compact "More" group in the menu, and all of them are in the footer. The theme button moved into Settings, which already had it. Language stays one tap away.
4. **The hamburger breakpoint moved from 1360 px to 1080 px:** the inline nav now fits on laptops.
5. **Room-to-room wayfinding,** rendered on the server in `Base.astro` from `EXHIBIT_ORDER` (no JS, no storage):
   - Top: breadcrumb, then ← · "Room n of 12" over a 12-dot strip in the room colours (the current room enlarged; it links back to the map) · →.
   - Bottom: a large door in the colours of the next room, with its question, plus "Previous room" and "Back to the museum map".
   - After the last room, the next door leads to the ABX test.
   - The existing journey bar still appears when a guided journey is active.
6. **Home funnels to three doors:** ABX (largest, first), Walk the museum (Enter the first room / See the map) and Open your own audio. These are followed by a compact strip of all 12 rooms and an "Also here" line. The hero is unchanged; another lane owns it. Desktop height dropped from 5,950 to about 3,970 px.
7. **Museum page:** start buttons (first room, pick a room, ABX) sit above the atlas, and the room grid has its own heading and anchor.
8. **Menu keyboard order (audit N22):** the menu panel sits before the toggle in the DOM, because it is the inline nav on desktop. While the menu is open, Tab moves from the toggle into the menu and wraps back to the toggle, and Escape closes it. Focus never reaches the page hidden behind the overlay.

## Not changed
- Routes, URLs, `LIVE_ROUTES`, the sitemap and the analytics allow-list. No route was added or renamed, so the sitemap and analytics policy need no changes.
- The ABX protocol and its pages.
- The atlas and journeys.

## Consequences
- Your Hearing, Audio Quality and Open Science are one level deeper on desktop. Your Hearing is linked from Test your ears. Audio Quality is linked from Home ("Also here") and from the Hardware room. All three are in the footer and in the menu's "More". This is intentional; they are secondary for first-time visitors. Follow-up for the Lab owner: add a link from the Lab page to Audio Quality.
- `tests/e2e/nav.spec.ts` pins the nav contract on every live page in both locales: 4 destinations plus the ABX door. It also covers the phone menu, the wayfinder, the last room → ABX door and the three Home doors. `tests/unit/wayfinding.test.ts` covers `roomPlace`.
