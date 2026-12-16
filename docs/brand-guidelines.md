# TRIAD brand guidelines

Status date: 2026-12-16.

## Promise

Three intelligence engines. One clearer view of the market.

Supporting line: Evaluate the trader, the positioning and the
thesis before you copy a trade.

Use the promise exactly as written on Overview, metadata and
footer. Do not shorten it, do not add hyphens to visible copy,
and do not replace it with engine names. SignalProof,
CrowdShift and ThesisRadar are the three engines; the Guardian
is the reading layer over them, never a fourth engine.

## Logo inventory

All assets live in `public/brand/`.

| Asset | File | Use |
| --- | --- | --- |
| Primary lockup | `logo-primary.svg` | Headers and documents on dark |
| Flat mono | `logo-mono.svg` | Single colour contexts, print, watermarks. Uses currentColor |
| Symbol only | `logo-icon.svg` | Sidebar, footer, small placements |
| Metallic emblem | `logo-metallic.svg` | Presentation and hero moments |
| 3D emblem | `logo-3d.svg` | Derived from the metallic mark with extruded depth. Presentation, social and launch art |
| Animated emblem | `logo-animated.svg` | Intro only. Respects reduced motion |
| App icon | `app-icon.svg` | Installable app source art |
| Favicon | `favicon.svg` | Browser tab |
| PNG icons | `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | PWA and home screen |
| Social card | `og-image.png` | Link previews, 1200 by 630 |
| Section icons | `sections/*.svg` | 3D glass icons per product section |

The symbol is a triangular A frame: green left stroke for
SignalProof, institutional blue right stroke for CrowdShift,
violet base for ThesisRadar, solid core for the verdict. Keep
the geometry. Recolour only through the mono asset. Clear
space is one core width on every side. Minimum symbol size is
20px; below that use the favicon art, which is drawn for it.

## Colour tokens

Direction C dark is default. Direction B light is the toggle.
One layout, two token sets, defined in `public/styles.css`.

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| Accent | `#568CFF` | `#2456d6` | Institutional blue. Links, focus, CrowdShift |
| Positive | `#20C997` | `#0a7a5c` | SignalProof, follow, long |
| Negative | `#FF5C70` | `#c92a42` | Fade, short, stale |
| AI violet | `#A78BFA` | `#6d4fc2` | ThesisRadar, Guardian view |
| Background | `#0a0a12` | `#fafafa` | Page |
| Card | `#12121f` | `#ffffff` | Surfaces |
| Text | `#f4f6fb` | `#111318` | Primary text |
| Muted | `#a8a8c0` | `#555b66` | Secondary text |

Glass is restrained: top bar and hero chrome may blur over
content, dense numbers always sit on solid surfaces. Numbers
use tabular figures everywhere metrics appear, so columns never
wobble as values change.

## Voice

Plain words, short sentences, denominators named. Say what a
number counts and what it does not. Unavailable reads
Unavailable, never zero. Popularity is never correctness.
Positioning research, not financial advice, wherever a verdict
or answer appears. No visible hyphens in product copy; rewrite
the sentence instead.
