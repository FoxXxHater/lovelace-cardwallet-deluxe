# CardWallet — Lovelace card

Shows the cards from the [CardWallet integration](https://github.com/rozgonyiadam/hass-cardwallet)
as a scannable barcode or QR code, and adds new ones — typed in or read with the
device camera.

Requires **CardWallet integration 2.0 or newer**: the card talks to it over the
WebSocket API, not the REST endpoints.

---

## ✨ What it does

- Wallet-style tiles, one per card, in the dashboard
- Full-screen code view with the number spelled out underneath
- Barcode or QR is chosen when the card is created — and set automatically by
  the scanner, which already knows what it read
- Any card can still be switched between the two while it is open
- Keeps the screen awake while a card is open, so it does not dim at the till
- Add, edit and delete, with a live preview while you type
- Scan a card with the camera where the browser supports it
- Shared cards from other household members in their own tab
- German and English, following the Home Assistant user's language
- Live updates: adding a card on one phone refreshes the others

## 📦 Installation

### HACS

- HACS → Frontend → "+" → "Custom repositories"
- URL: `https://github.com/rozgonyiadam/lovelace-cardwallet`, type: Dashboard
- Install, then reload the browser.

### Manual

Copy `dist/cardwallet-card.js` to `config/www/cardwallet/` and register it under
**Settings → Dashboards → Resources** as `/local/cardwallet/cardwallet-card.js`,
type *JavaScript Module*.

## ⚙️ Usage

Add the card from the dashboard's card picker, or by hand:

```yaml
type: custom:cardwallet-card
title: Wallet          # optional, defaults to the translated name
columns: 2             # optional, fixed column count instead of auto-fill
show_shared: true      # optional, hide the tab for other people's cards
default_view: barcode  # or qr — only applies to cards that are not QR
```

A card saved as QR always opens as a QR; `default_view` decides for the rest.

## 🏷️ Formats

Drawn natively, with no third-party libraries:

| | |
| --- | --- |
| 1D | CODE128 (auto A/B/C), EAN-13, EAN-8, UPC-A, CODE39, ITF, ITF-14 |
| 2D | QR, byte mode, error correction M, versions 1–6 (up to 106 characters) |

CODE128 switches into subset C for digit runs, which halves the width of a
typical loyalty number — the difference between a code a till scanner reads off
a phone and one it refuses. Check digits for EAN-13, EAN-8, UPC-A and ITF-14 are
verified before a card is stored.

Formats the integration accepts but this card cannot draw (DATA MATRIX, PDF417,
AZTEC, MSI, CODABAR, PHARMACODE) show the number in plain text instead.

## 📷 Scanning

The scan button needs two things:

1. **An HTTPS connection to Home Assistant.** Browsers refuse camera access
   otherwise — in the companion app as well. `http://…:8123` will not work.
2. **A browser barcode detector.** Chrome and the Android companion app have
   one. Safari and the iOS companion app do not; there the button opens the
   camera but cannot read a code, so type the number in.

The card never uploads camera frames anywhere. Detection happens on the device
and only the decoded string is sent to Home Assistant.

## 🔨 Building

No `npm install` required — the bundler is a plain Node script:

```bash
node tools/build.mjs      # writes dist/cardwallet-card.js
```

Edit the files in `src/`, never `dist/`.

## 🧪 Tests

```bash
python3 tests/verify.py   # encoders, decoded back with libzbar
python3 tests/render.py   # loads the built card in Chromium, screenshots it,
                          # and reads the barcode out of the screenshot
```

`tests/render.py` needs Playwright and OpenCV; `tests/verify.py` needs libzbar
and NumPy. Both are optional for using the card.

## 🙏 Credits

Version 1 used [JsBarcode](https://github.com/lindell/JsBarcode) and
[node-qrcode](https://github.com/soldair/node-qrcode). Version 2 encodes both
itself, so the card ships as a single file with no runtime dependencies.
