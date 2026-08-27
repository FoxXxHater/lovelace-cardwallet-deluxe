# CardWallet Deluxe Card

Loyalty and membership cards in Home Assistant, shown as a scannable barcode or
QR code. Companion frontend for the
[CardWallet Deluxe integration](https://github.com/FoxXxHater/hass-cardwallet-deluxe)
(3.0 or newer — the card talks to it over its `cardwallet_deluxe/…` WebSocket
commands).

No third-party libraries: barcodes and QR codes are drawn by the card itself.

## Install

HACS → Frontend → ⋮ → Custom repositories →
`https://github.com/FoxXxHater/lovelace-cardwallet-deluxe`, type **Dashboard**.
Install, then reload the browser.

Manual: copy `dist/cardwallet-deluxe-card.js` to `config/www/cardwallet_deluxe/` and add
`/local/cardwallet_deluxe/cardwallet-deluxe-card.js` as a *JavaScript module* under
Settings → Dashboards → Resources.

## Use

```yaml
type: custom:cardwallet-deluxe-card
title: Wallet          # optional
columns: 2             # optional, default: auto-fill
show_shared: true      # optional, cards other users shared
default_view: barcode  # or qr — only for cards not saved as QR
```

Barcode or QR is picked when the card is created. Scanning sets it
automatically, because the detector already knows what it read.

## Formats

| | |
| --- | --- |
| 1D | CODE128 (auto A/B/C), EAN-13, EAN-8, UPC-A, CODE39, ITF, ITF-14 |
| 2D | QR (byte mode, EC level M, up to 106 characters) |

Check digits are verified before a card is saved.

## Scanning

Needs **HTTPS** to Home Assistant — browsers block the camera otherwise, the
companion app included. And a browser barcode detector: Chrome and the Android
app have one, Safari and the iOS app do not (type the number in there).
Nothing leaves the device but the decoded string.

## Development

```bash
node tools/build.mjs      # build dist/, no npm install needed
python3 tests/verify.py   # encoders, read back with libzbar
python3 tests/render.py   # renders the card in Chromium, decodes the screenshot
```

Edit `src/`, never `dist/`. Pushing a tag publishes a release; tags starting
with `b` become pre-releases.

---

# CardWallet Deluxe Karte

Kunden- und Mitgliedskarten in Home Assistant, angezeigt als scannbarer Barcode
oder QR-Code. Gehört zur
[CardWallet Deluxe Integration](https://github.com/FoxXxHater/hass-cardwallet-deluxe)
(ab 3.0 — die Karte spricht deren `cardwallet_deluxe/…`-WebSocket-Befehle).

Ohne Fremdbibliotheken: Barcodes und QR-Codes zeichnet die Karte selbst.

## Installation

HACS → Frontend → ⋮ → Benutzerdefinierte Repositories →
`https://github.com/FoxXxHater/lovelace-cardwallet-deluxe`, Typ **Dashboard**.
Installieren, dann den Browser neu laden.

Manuell: `dist/cardwallet-deluxe-card.js` nach `config/www/cardwallet_deluxe/` kopieren und
unter Einstellungen → Dashboards → Ressourcen als *JavaScript-Modul* mit
`/local/cardwallet_deluxe/cardwallet-deluxe-card.js` eintragen.

## Verwendung

```yaml
type: custom:cardwallet-deluxe-card
title: Kartenmappe     # optional
columns: 2             # optional, Standard: automatisch
show_shared: true      # optional, geteilte Karten anderer Benutzer
default_view: barcode  # oder qr — nur für Karten, die nicht als QR gespeichert sind
```

Barcode oder QR wird beim Anlegen festgelegt. Beim Scannen passiert das
automatisch, weil der Detektor ja weiß, was er gelesen hat.

## Formate

| | |
| --- | --- |
| 1D | CODE128 (automatisch A/B/C), EAN-13, EAN-8, UPC-A, CODE39, ITF, ITF-14 |
| 2D | QR (Byte-Modus, Fehlerkorrektur M, bis 106 Zeichen) |

Prüfziffern werden vor dem Speichern geprüft.

## Scannen

Braucht **HTTPS** zu Home Assistant — sonst sperrt der Browser die Kamera, auch
in der Companion App. Dazu einen Barcode-Detektor im Browser: Chrome und die
Android-App haben einen, Safari und die iOS-App nicht (dort Nummer eintippen).
Das Gerät verlässt nur der fertig dekodierte Text.

## Entwicklung

```bash
node tools/build.mjs      # baut dist/, ohne npm install
python3 tests/verify.py   # Encoder, mit libzbar zurückgelesen
python3 tests/render.py   # rendert die Karte in Chromium, dekodiert den Screenshot
```

Bearbeitet wird `src/`, nie `dist/`. Ein gepushter Tag erzeugt ein Release;
Tags mit `b` am Anfang werden als Pre-Release veröffentlicht.
