#!/usr/bin/env python3
"""
Zero-dependency PNG indexed-palette quantizer, PNG-in-ICO packer, and SVG
whitespace/metadata compactor using only Python 3 stdlib (struct, zlib, re) +
macOS `sips` when resizing 32x32 ICO frames.
"""
from __future__ import annotations

import os
import re
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

PNG_SIG = b"\x89PNG\r\n\x1a\n"


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def decode_png_rgba(raw: bytes) -> tuple[int, int, list[tuple[int, int, int, int]]]:
    if not raw.startswith(PNG_SIG):
        raise ValueError("Not a PNG")
    pos = 8
    width = height = bit_depth = color_type = interlace = 0
    plte: list[tuple[int, int, int]] = []
    trns = b""
    idat = bytearray()
    while pos < len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        cdata = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", cdata)
        elif ctype == b"PLTE":
            plte = [(cdata[i], cdata[i + 1], cdata[i + 2]) for i in range(0, len(cdata), 3)]
        elif ctype == b"tRNS":
            trns = cdata
        elif ctype == b"IDAT":
            idat.extend(cdata)
        elif ctype == b"IEND":
            break

    if bit_depth != 8 or interlace != 0 or color_type not in (0, 2, 3, 4, 6):
        raise ValueError(f"Unsupported PNG format depth={bit_depth} type={color_type} interlace={interlace}")

    bpp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color_type]
    stride = width * bpp
    decomp = zlib.decompress(bytes(idat))
    prev = bytearray(stride)
    pixels: list[tuple[int, int, int, int]] = []
    offset = 0
    for _y in range(height):
        ftype = decomp[offset]
        row = bytearray(decomp[offset + 1 : offset + 1 + stride])
        offset += 1 + stride
        if ftype == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                up = prev[i]
                up_left = prev[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + paeth(left, up, up_left)) & 0xFF
        prev = row

        if color_type == 6:
            for i in range(0, stride, 4):
                pixels.append((row[i], row[i + 1], row[i + 2], row[i + 3]))
        elif color_type == 2:
            for i in range(0, stride, 3):
                pixels.append((row[i], row[i + 1], row[i + 2], 255))
        elif color_type == 4:
            for i in range(0, stride, 2):
                pixels.append((row[i], row[i], row[i], row[i + 1]))
        elif color_type == 0:
            for i in range(stride):
                pixels.append((row[i], row[i], row[i], 255))
        elif color_type == 3:
            for i in range(stride):
                idx = row[i]
                r, g, b = plte[idx]
                a = trns[idx] if idx < len(trns) else 255
                pixels.append((r, g, b, a))

    return width, height, pixels


def quantize_palette(pixels: list[tuple[int, int, int, int]], max_colors: int = 256):
    # Canonicalize fully transparent pixels to (0, 0, 0, 0)
    norm = [(0, 0, 0, 0) if p[3] == 0 else p for p in pixels]
    unique = list(dict.fromkeys(norm))
    if len(unique) <= max_colors:
        palette = unique
        mapping = {c: i for i, c in enumerate(palette)}
        indices = [mapping[p] for p in norm]
        return palette, indices

    # Uniform bit-shift quantization fallback until unique colors <= max_colors
    for shift in (1, 2, 3, 4):
        mask = (~((1 << shift) - 1)) & 0xFF
        half = 1 << (shift - 1)
        qnorm = [
            (0, 0, 0, 0)
            if p[3] == 0
            else (
                min(255, (p[0] & mask) + half),
                min(255, (p[1] & mask) + half),
                min(255, (p[2] & mask) + half),
                min(255, (p[3] & mask) + half) if p[3] < 255 else 255,
            )
            for p in norm
        ]
        quniq = list(dict.fromkeys(qnorm))
        if len(quniq) <= max_colors:
            mapping = {c: i for i, c in enumerate(quniq)}
            return quniq, [mapping[p] for p in qnorm]

    raise ValueError("Could not quantize below 256 colors")


def encode_indexed_png(width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> bytes:
    palette, indices = quantize_palette(pixels, 256)
    # Sort transparent entries first so tRNS can truncate trailing opaque 255s
    order = sorted(range(len(palette)), key=lambda i: (palette[i][3] == 255, palette[i]))
    remap = {old: new for new, old in enumerate(order)}
    palette = [palette[i] for i in order]
    indices = [remap[i] for i in indices]

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 3, 0, 0, 0)
    plte_bytes = b"".join(bytes((c[0], c[1], c[2])) for c in palette)
    alphas = [c[3] for c in palette]
    while alphas and alphas[-1] == 255:
        alphas.pop()
    trns_chunk = png_chunk(b"tRNS", bytes(alphas)) if alphas else b""

    # Try filter 0 (None) and filter 2 (Up) per row, pick smaller compressed stream
    raw0 = bytearray()
    raw2 = bytearray()
    prev = bytes(width)
    for y in range(height):
        row = bytes(indices[y * width : (y + 1) * width])
        raw0.append(0)
        raw0.extend(row)
        raw2.append(2)
        raw2.extend(((row[x] - prev[x]) & 0xFF) for x in range(width))
        prev = row

    c0 = zlib.compress(bytes(raw0), level=9)
    c2 = zlib.compress(bytes(raw2), level=9)
    best_idat = c0 if len(c0) <= len(c2) else c2

    return (
        PNG_SIG
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"PLTE", plte_bytes)
        + trns_chunk
        + png_chunk(b"IDAT", best_idat)
        + png_chunk(b"IEND", b"")
    )


def optimize_png(path: Path) -> tuple[int, int]:
    orig = path.read_bytes()
    try:
        w, h, pixels = decode_png_rgba(orig)
        indexed = encode_indexed_png(w, h, pixels)
    except Exception:
        return len(orig), len(orig)
    if len(indexed) < len(orig):
        path.write_bytes(indexed)
        return len(orig), len(indexed)
    return len(orig), len(orig)


def optimize_ico_from_png(ico_path: Path, source_png: Path) -> tuple[int, int]:
    orig = ico_path.read_bytes()
    if not source_png.exists():
        return len(orig), len(orig)
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        subprocess.run(
            ["/usr/bin/sips", "-z", "32", "32", str(source_png), "--out", str(tmp_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        w, h, pixels = decode_png_rgba(tmp_path.read_bytes())
        png32 = encode_indexed_png(w, h, pixels)
        # Standard 1-entry PNG-compressed ICO container
        header = struct.pack("<HHH", 0, 1, 1)
        entry = struct.pack("<BBBBHHII", 32, 32, 0, 0, 1, 32, len(png32), 6 + 16)
        ico_bytes = header + entry + png32
        if len(ico_bytes) < len(orig):
            ico_path.write_bytes(ico_bytes)
            return len(orig), len(ico_bytes)
    finally:
        tmp_path.unlink(missing_ok=True)
    return len(orig), len(orig)


def optimize_svg(path: Path) -> tuple[int, int]:
    orig = path.read_text(encoding="utf-8")
    s = re.sub(r"<!--[\s\S]*?-->", "", orig)
    s = re.sub(r"<\?xml[\s\S]*?\?>", "", s)
    s = re.sub(r">\s+<", "><", s)
    s = re.sub(r"\s{2,}", " ", s).strip() + "\n"
    if len(s.encode("utf-8")) < len(orig.encode("utf-8")):
        path.write_text(s, encoding="utf-8")
        return len(orig.encode("utf-8")), len(s.encode("utf-8"))
    return len(orig.encode("utf-8")), len(orig.encode("utf-8"))


def main() -> None:
    for arg in sys.argv[1:]:
        root = Path(arg).resolve()
        before_total = after_total = 0
        pngs = sorted(root.rglob("*.png"))
        for p in pngs:
            b, a = optimize_png(p)
            before_total += b
            after_total += a
            if a < b:
                print(f"  PNG {p.name}: {b} -> {a} B")
        for svg in sorted(root.rglob("*.svg")):
            b, a = optimize_svg(svg)
            before_total += b
            after_total += a
            if a < b:
                print(f"  SVG {svg.name}: {b} -> {a} B")
        for ico in sorted(root.rglob("*.ico")):
            # Pick nearest 96x96 / 192x192 / apple-touch PNG sibling to render 32x32 frame
            src_png = None
            for cand in ("favicon-96x96.png", "apple-touch-icon.png", "app-icon-192x192.png"):
                c = ico.parent / cand
                if c.exists():
                    src_png = c
                    break
            if src_png:
                b, a = optimize_ico_from_png(ico, src_png)
                before_total += b
                after_total += a
                if a < b:
                    print(f"  ICO {ico.name}: {b} -> {a} B")
        print(f"Optimized {root}: {before_total} -> {after_total} B")


if __name__ == "__main__":
    main()
