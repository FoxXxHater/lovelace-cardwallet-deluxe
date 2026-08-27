"""Load the built card in a real browser, screenshot it, and read its barcode.

Two things get checked that a unit test cannot: whether the card runs without
console errors, and whether the barcode it actually paints on screen can be
decoded by a scanner.
"""

import functools
import http.server
import pathlib
import socketserver
import sys
import threading

import numpy as np
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from zbar import decode  # noqa: E402  (libzbar binding)

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent / "screenshots"
OUT.mkdir(exist_ok=True)

# Chromium refuses ES module imports over file://, so the repo is served.
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(HERE.parent))
httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()

failures = []


def png_to_gray(path):
    import cv2

    image = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    return np.ascontiguousarray(image)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 460, "height": 900}, device_scale_factor=2)
    console_errors = []
    page.on(
        "console",
        lambda m: console_errors.append(m.text)
        if m.type == "error" and "favicon" not in m.location.get("url", "")
        else None,
    )

    page.goto(f"http://127.0.0.1:{PORT}/tests/harness.html")
    page.wait_for_selector("cardwallet-deluxe-card")
    page.wait_for_timeout(400)

    # --- list, light and dark ------------------------------------------
    page.locator("#stage").screenshot(path=OUT / "01-list-light.png")
    page.evaluate("document.body.classList.add('dark')")
    page.wait_for_timeout(150)
    page.locator("#stage").screenshot(path=OUT / "02-list-dark.png")
    page.evaluate("document.body.classList.remove('dark')")
    page.wait_for_timeout(150)

    card = page.locator("cardwallet-deluxe-card")

    # --- detail sheet ---------------------------------------------------
    card.locator("button.tile").first.click()
    page.wait_for_timeout(300)
    page.locator("cardwallet-deluxe-card >> .sheet").screenshot(path=OUT / "03-detail.png")

    plate = page.locator("cardwallet-deluxe-card >> .plate")
    plate.screenshot(path=OUT / "04-plate-ean13.png")

    # The screenshot of the rendered card is fed to the barcode reader.
    result = decode(png_to_gray(OUT / "04-plate-ean13.png"))
    if not result or result[0][1] != "4006381333931":
        failures.append(f"rendered EAN13 not readable: {result}")
    else:
        print(f"  ok   rendered EAN13 read back as {result[0][0]} {result[0][1]}")

    # --- QR toggle -------------------------------------------------------
    page.locator("cardwallet-deluxe-card >> #toggle").click()
    page.wait_for_timeout(300)
    page.locator("cardwallet-deluxe-card >> .plate").screenshot(path=OUT / "05-plate-qr.png")
    result = decode(png_to_gray(OUT / "05-plate-qr.png"))
    if not result or result[0][1] != "4006381333931":
        failures.append(f"rendered QR not readable: {result}")
    else:
        print(f"  ok   rendered QR read back as {result[0][0]} {result[0][1]}")

    page.locator("cardwallet-deluxe-card >> #close").click()
    page.wait_for_timeout(200)

    # --- CODE128 card ----------------------------------------------------
    card.locator("button.tile").nth(1).click()
    page.wait_for_timeout(300)
    page.locator("cardwallet-deluxe-card >> .plate").screenshot(path=OUT / "06-plate-code128.png")
    result = decode(png_to_gray(OUT / "06-plate-code128.png"))
    if not result or result[0][1] != "9901234567890123":
        failures.append(f"rendered CODE128 not readable: {result}")
    else:
        print(f"  ok   rendered CODE128 read back as {result[0][0]} {result[0][1]}")
    page.locator("cardwallet-deluxe-card >> #close").click()
    page.wait_for_timeout(200)

    # --- add form --------------------------------------------------------
    page.locator("cardwallet-deluxe-card >> #add").click()
    page.wait_for_timeout(200)
    page.fill("cardwallet-deluxe-card >> #f-name", "Neue Karte")
    page.fill("cardwallet-deluxe-card >> #f-code", "5901234123457")
    page.select_option("cardwallet-deluxe-card >> #f-format", "EAN13")
    page.wait_for_timeout(250)
    page.locator("cardwallet-deluxe-card >> .sheet").screenshot(path=OUT / "07-form.png")

    # An invalid code must surface in the live preview, not on save.
    page.fill("cardwallet-deluxe-card >> #f-code", "5901234123450")
    page.wait_for_timeout(250)
    bad = page.locator("cardwallet-deluxe-card >> .plate .bad").count()
    if bad != 1:
        failures.append("bad check digit did not show an error in the preview")
    else:
        print("  ok   preview rejects a wrong check digit")
    page.locator("cardwallet-deluxe-card >> #f-cancel").click()

    # --- a QR card opens as a QR, without touching the toggle -------------
    page.wait_for_timeout(150)
    card.locator("button.tile").nth(4).click()
    page.wait_for_timeout(300)
    if page.locator("cardwallet-deluxe-card >> .plate.qr").count() != 1:
        failures.append("QR card did not open in QR mode")
    else:
        page.locator("cardwallet-deluxe-card >> .plate").screenshot(path=OUT / "09-plate-stored-qr.png")
        result = decode(png_to_gray(OUT / "09-plate-stored-qr.png"))
        if not result or result[0][1] != "https://example.org/card/42":
            failures.append(f"stored QR card not readable: {result}")
        else:
            print(f"  ok   QR card opens as QR and reads back as {result[0][1]}")
    page.locator("cardwallet-deluxe-card >> #close").click()
    page.wait_for_timeout(200)

    # --- the type switch in the form -------------------------------------
    page.locator("cardwallet-deluxe-card >> #add").click()
    page.wait_for_timeout(200)
    page.fill("cardwallet-deluxe-card >> #f-code", "4006381333931")
    page.wait_for_timeout(200)
    if page.locator("cardwallet-deluxe-card >> #f-format-field").is_hidden():
        failures.append("format select hidden while barcode is selected")
    page.locator("cardwallet-deluxe-card >> [data-kind='qr']").click()
    page.wait_for_timeout(250)
    if not page.locator("cardwallet-deluxe-card >> #f-format-field").is_hidden():
        failures.append("format select still visible after switching to QR")
    elif page.locator("cardwallet-deluxe-card >> .plate.qr").count() != 1:
        failures.append("preview did not switch to QR")
    else:
        page.locator("cardwallet-deluxe-card >> .sheet").screenshot(path=OUT / "10-form-qr.png")
        print("  ok   type switch hides the format list and previews a QR")
    page.locator("cardwallet-deluxe-card >> [data-kind='barcode']").click()
    page.wait_for_timeout(250)
    if page.locator("cardwallet-deluxe-card >> .plate.qr").count() != 0:
        failures.append("switching back to barcode kept the QR preview")
    else:
        print("  ok   switching back restores the barcode preview")
    page.locator("cardwallet-deluxe-card >> #f-cancel").click()

    # --- shared tab ------------------------------------------------------
    page.wait_for_timeout(150)
    tabs = page.locator("cardwallet-deluxe-card >> [data-tab='shared']")
    if tabs.count() != 1:
        failures.append("shared tab missing")
    else:
        tabs.click()
        page.wait_for_timeout(200)
        page.locator("#stage").screenshot(path=OUT / "08-shared.png")
        print("  ok   shared tab renders")

    runtime_errors = page.evaluate("window.__errors")
    browser.close()
httpd.shutdown()

if runtime_errors:
    failures.append(f"runtime errors: {runtime_errors}")
if console_errors:
    failures.append(f"console errors: {console_errors}")

print()
if failures:
    print(f"{len(failures)} FAILING:")
    for item in failures:
        print(f"  - {item}")
    sys.exit(1)
print(f"card renders cleanly; screenshots in {OUT}")
