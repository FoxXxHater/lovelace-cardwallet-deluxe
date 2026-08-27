"""Render the encoders' output and read it back with a real barcode reader.

libzbar is present in this container (as an OpenCV dependency), so the JS
encoders are checked against an independent decoder rather than against
themselves.
"""

import json
import pathlib
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from zbar import decode, render_1d, render_qr  # noqa: E402

# --- run ------------------------------------------------------------------

payload = json.loads(
    subprocess.run(
        ["node", "tests/dump.mjs"], capture_output=True, text=True, check=True
    ).stdout
)

failures = []

print("structural checks")
for item in payload["structural"]:
    status = "ok  " if item["ok"] else "FAIL"
    if not item["ok"]:
        failures.append(item["label"])
    print(f"  {status} {item['label']}")

print("\nrejected input")
for item in payload["errors"]:
    ok = item["raised"] is not None and not str(item["raised"]).startswith("wrong error type")
    if not ok:
        failures.append(f"{item['format']} {item['why']}")
    print(f"  {'ok  ' if ok else 'FAIL'} {item['format']:<10} {item['why']:<24} -> {item['raised']}")

print("\ndecoded with zbar")
ALIASES = {
    "EAN13": {"EAN-13", "ISBN-13"},
    "EAN8": {"EAN-8"},
    "UPC": {"UPC-A", "EAN-13"},
    "CODE128": {"CODE-128"},
    "CODE128B": {"CODE-128"},
    "CODE128C": {"CODE-128"},
    "CODE39": {"CODE-39"},
    "ITF": {"I2/5", "ITF-14"},
    "ITF14": {"I2/5", "ITF-14"},
    "QR": {"QR-Code"},
}

for sample in payload["samples"]:
    fmt = sample["format"]
    value = sample["value"]
    label = f"{fmt:<9} {value[:34]:<36}"

    if sample["kind"] == "error":
        failures.append(f"{fmt} {value}: {sample['message']}")
        print(f"  FAIL {label} encoder said: {sample['message']}")
        continue

    image = render_qr(sample["matrix"]) if sample["kind"] == "qr" else render_1d(sample["modules"])
    results = decode(image)

    if not results:
        failures.append(f"{fmt} {value}: not readable")
        print(f"  FAIL {label} nothing decoded")
        continue

    symbology, decoded = results[0]
    # zbar may report a UPC-A as a 13-digit EAN with a leading zero, and it
    # renames 978-prefixed EAN-13 codes to ISBN-13. Neither is a mismatch.
    normalised = decoded[1:] if fmt == "UPC" and len(decoded) == 13 and decoded[0] == "0" else decoded

    ok = normalised == value and symbology in ALIASES.get(fmt, {symbology})
    if not ok:
        failures.append(f"{fmt} {value}: got {symbology} {decoded!r}")
    extra = "" if sample["kind"] == "1d" else f" (v{sample['version']}, {sample['size']}x{sample['size']})"
    print(f"  {'ok  ' if ok else 'FAIL'} {label} {symbology}{extra}")

print()
if failures:
    print(f"{len(failures)} FAILING:")
    for item in failures:
        print(f"  - {item}")
    sys.exit(1)
print("all encoder checks passed")
