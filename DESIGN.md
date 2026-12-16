# The Listening Archive — Visual Identity & Design Specification

**Status:** Approved. Do not reinterpret without discussion.
**Phase:** Reference only during backend development. Implement when frontend phase begins.

---

## Design Philosophy

The Listening Archive should feel like an independent music magazine, a curated record collection, and a personal listening journal. It should not resemble a conventional SaaS analytics dashboard.

The design should feel timeless, understated, intentional, and human-designed. Album artwork and artist photography provide most of the application's visual color.

---

## Color Palette

| Name | Hex | Usage |
|---|---|---|
| Ivory | `#F7F5EF` | Primary background |
| Ink | `#292923` | Primary text, strong editorial dividers |
| Stone | `#686860` | Secondary text, metadata, captions |
| Linen | `#D8D5CC` | Subtle section dividers |

Do not introduce a dominant brand accent color. Music artwork provides color.

---

## Typography

- **Editorial serif** (Libre Caslon Display or equivalent): major headings, feature titles, prominent statistics, issue titles
- **Restrained sans-serif** (Inter): navigation, metadata, captions, supporting information, body text
- **Small uppercase with letter-spacing**: edition numbers, dates, category labels, section identifiers (e.g., `MONTHLY EDITION`, `RECORD OF THE MONTH`, `01 — 03`)

Avoid excessively large headings, overly bold typography, and decorative text treatments.

---

## Layout Principles

- Flat editorial layouts, not grids of enclosed dashboard cards
- Thin horizontal rules (`#D8D5CC` subtle, `#292923` strong) separating major sections
- Generous, deliberate whitespace
- Square-edged album artwork
- Portrait-oriented artist photography
- Consistent alignment and baseline spacing
- Strong visual hierarchy without excessive decoration
- Restrained, monochromatic charts (bar charts using `#686860` / `#292923`)
- Responsive layouts that retain editorial character on mobile

---

## Primary Period Views (Yearly / Monthly / Weekly)

All three views share this layout structure:

1. **Publication masthead** — `THE LISTENING ARCHIVE` at top left, period identifier at top right
2. **Minimal period navigation** — previous/next arrows, period label (e.g., `MONTHLY EDITION`)
3. **Editorial heading** — selected year, month, or week as a large serif heading (e.g., `December 2026`)
4. **Overview statistics** — prominent numerical stats in a horizontal row with stone labels below
5. **"The artists."** — portrait photography with artist name, listen count, and rank
6. **"On repeat."** — ranked tracks with small square album art, track name, artist name, play count
7. **"The records."** — album artwork grid with title, artist, listen count
8. **"Listening habits."** — activity by day of week, activity by hour (restrained bar charts), most active day and peak hour
9. Discovery, rediscovery, diversity, and period-comparison features below

Before January 1, 2027, the yearly view shows a spacious, understated `Coming Soon.` editorial composition.

---

## Signature Feature Layouts

### New in Rotation

Editorial gallery of recently discovered music. Square album artwork, song title, artist name, play count, first recorded listening date.

### Back in Rotation

Vertically arranged editorial list. Album artwork on the left; track information, inactivity duration, and renewed listening activity on the right.

### Musical Eras

Chronological archive with a restrained, segmented timeline using muted earth tones. Each era: representative album artwork, editable era title, date range, dominant artists, listening statistics. Era names and descriptions are user-authored.

### The Monthly Issue

Magazine-cover-inspired composition:
- Publication masthead (`THE LISTENING ARCHIVE`)
- Volume and issue number (`VOL. 01 / NO. 01`)
- Large centered serif title (`The January Issue.`)
- Prominent record-of-the-month album cover (full-width or large centered)
- Listening statistics arranged typographically, not in cards
- Artist and song spotlights with photography
- Discovery and rediscovery summaries
- Optional personal editorial notes

Each issue should feel like a collectible edition of the same publication.

December 2026 is an introductory partial issue, not Issue 01. January 2027 is Vol. 01, Issue 01.

---

## Implementation Rules

- Implement one complete editorial page for approval before extending the design across the application
- Do not reinterpret this visual identity without prior discussion
- Do not use AI-generated illustrations or placeholder imagery
- Do not use stock photography for artist portraits — use Cover Art Archive / Wikimedia sourced images only

---

## Explicitly Avoid

- Purple or blue gradients
- Glassmorphism
- Excessive rounded corners
- Floating dashboard cards
- Unnecessary icons and badges
- Generic AI-generated illustrations
- Excessive animations or transitions
- Artificially conversational headings
- Unnecessary explanatory text
- Corporate dashboard aesthetics
- Any color outside the defined palette as a UI color (artwork color is acceptable)
