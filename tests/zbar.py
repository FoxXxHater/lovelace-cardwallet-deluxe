"""libzbar binding and image helpers, shared by the encoder and render tests.

libzbar is present in this container (as an OpenCV dependency), so the JS
encoders are checked against an independent decoder rather than against
themselves.
"""

import ctypes
import ctypes.util
import json
import subprocess
import sys

import numpy as np

# --- minimal ctypes binding to libzbar ------------------------------------

zbar = ctypes.CDLL(ctypes.util.find_library("zbar") or "libzbar.so.0")

zbar.zbar_image_scanner_create.restype = ctypes.c_void_p
zbar.zbar_image_scanner_set_config.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
zbar.zbar_image_create.restype = ctypes.c_void_p
zbar.zbar_image_set_format.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
zbar.zbar_image_set_size.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_uint]
zbar.zbar_image_set_data.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p]
zbar.zbar_scan_image.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
zbar.zbar_image_first_symbol.argtypes = [ctypes.c_void_p]
zbar.zbar_image_first_symbol.restype = ctypes.c_void_p
zbar.zbar_symbol_get_data.argtypes = [ctypes.c_void_p]
zbar.zbar_symbol_get_data.restype = ctypes.c_char_p
zbar.zbar_symbol_get_type.argtypes = [ctypes.c_void_p]
zbar.zbar_symbol_get_type.restype = ctypes.c_int
zbar.zbar_symbol_next.argtypes = [ctypes.c_void_p]
zbar.zbar_symbol_next.restype = ctypes.c_void_p
zbar.zbar_get_symbol_name.argtypes = [ctypes.c_int]
zbar.zbar_get_symbol_name.restype = ctypes.c_char_p

Y800 = ord("Y") | (ord("8") << 8) | (ord("0") << 16) | (ord("0") << 24)

_scanner = zbar.zbar_image_scanner_create()
zbar.zbar_image_scanner_set_config(_scanner, 0, 0, 1)  # ZBAR_NONE, ZBAR_CFG_ENABLE, 1


def decode(gray: np.ndarray):
    """Return [(symbology, payload)] found in a grayscale image."""
    height, width = gray.shape
    raw = gray.astype(np.uint8).tobytes()
    image = zbar.zbar_image_create()
    zbar.zbar_image_set_format(image, Y800)
    zbar.zbar_image_set_size(image, width, height)
    zbar.zbar_image_set_data(image, raw, len(raw), None)

    zbar.zbar_scan_image(_scanner, image)

    found = []
    symbol = zbar.zbar_image_first_symbol(image)
    while symbol:
        name = zbar.zbar_get_symbol_name(zbar.zbar_symbol_get_type(symbol)).decode()
        found.append((name, zbar.zbar_symbol_get_data(symbol).decode("utf-8", "replace")))
        symbol = zbar.zbar_symbol_next(symbol)
    return found


# --- rendering ------------------------------------------------------------


def render_1d(modules: str, scale: int = 3, height: int = 120, quiet: int = 12) -> np.ndarray:
    width = (len(modules) + 2 * quiet) * scale
    row = np.full(width, 255, dtype=np.uint8)
    for i, module in enumerate(modules):
        if module == "1":
            start = (quiet + i) * scale
            row[start:start + scale] = 0
    return np.tile(row, (height, 1))


def render_qr(rows, scale: int = 6, quiet: int = 4) -> np.ndarray:
    size = len(rows)
    side = (size + 2 * quiet) * scale
    img = np.full((side, side), 255, dtype=np.uint8)
    for r, line in enumerate(rows):
        for c, value in enumerate(line):
            if value == "1":
                y = (quiet + r) * scale
                x = (quiet + c) * scale
                img[y:y + scale, x:x + scale] = 0
    return img


