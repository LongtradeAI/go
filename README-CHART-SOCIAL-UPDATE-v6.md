# LongtradeAI – Chart Interval & Token Social Links Update v6

## Chart interval selector
- Replaced the always-visible horizontal timeframe strip with a compact current-interval button.
- Clicking the interval opens an Axiom-inspired popover containing `Selected` and `Selectable` groups in a four-column grid.
- Users can choose an interval, add an interval to Selected, and remove a Selected interval.
- Supported interval labels: 1s, 3s, 5s, 15s, 30s, 1m, 3m, 5m, 15m, 30m, 1H, 4H, 12H, 1D.
- The existing chart data limitations remain: second-based candles require a verified decoded swap-event feed; the UI does not fabricate second candles.

## Token social links
- Token header now conditionally displays links found in the token pair metadata (`info.websites` and `info.socials`).
- Website, X/Twitter, Telegram, Discord, and other supplied social URLs are displayed as compact icon/label chips.
- Missing metadata means no chip is rendered; no links are guessed or fabricated.
- Only HTTP/HTTPS URLs are rendered, opening in a new tab with `noopener noreferrer`.

## Validation
- `node --check js/token.js`
- `node --check js/app.js`
- `node --check server.js`
