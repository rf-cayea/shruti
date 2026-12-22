#!/usr/bin/env python3
"""Draw the Shruti app icon (a diya lamp on a maroon ground) as PNG files."""
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"


def smoothstep(edge0, edge1, x):
    if edge0 == edge1:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def over(dst, src, alpha):
    if alpha <= 0:
        return dst
    return tuple(dst[i] * (1 - alpha) + src[i] * alpha for i in range(3))


def render(size):
    cx = size / 2.0
    s = size / 512.0
    bg_top = (92, 26, 24)
    bg_bot = (150, 62, 28)
    rim_top = (250, 214, 130)
    rim_bot = (220, 160, 60)
    bowl_top = (226, 140, 52)
    bowl_bot = (120, 52, 22)
    flame_core = (255, 250, 210)
    flame_mid = (255, 205, 84)
    flame_edge = (238, 122, 32)
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            # background vertical gradient
            col = lerp(bg_top, bg_bot, y / max(1, size - 1))
            # soft warm glow around the flame
            d_glow = math.hypot(x - cx, y - 220 * s) / (size * 0.62)
            glow = max(0.0, 1.0 - d_glow) ** 2.2 * 0.42
            col = over(col, (255, 176, 72), glow)

            # flame: teardrop, tip y=94, bottom y=286 (in 512 space)
            fy0, fy1 = 94 * s, 286 * s
            if fy0 <= y <= fy1:
                t = (y - fy0) / (fy1 - fy0)
                hw = (48 * s) * math.sqrt(max(0.0, (t ** 2) * (1 - t) / 0.0458))
                # normalised distance from the flame axis
                dist = abs(x - cx)
                a = 1.0 - smoothstep(hw - 1.2 * s, hw + 1.2 * s, dist)
                if a > 0:
                    k = dist / max(hw, 1e-6)
                    core_t = max(0.0, 1.0 - k * 1.15) * (0.35 + 0.65 * t)
                    fc = lerp(flame_edge, flame_mid, min(1.0, k * 0.0 + (1 - k) * 1.4))
                    fc = lerp(fc, flame_core, smoothstep(0.55, 1.0, core_t))
                    col = over(col, fc, a)

            # bowl rim: rounded bar across the lamp
            rx0, rx1 = 92 * s, 420 * s
            ry0, ry1 = 292 * s, 320 * s
            rad = 14 * s
            qx = max(rx0 + rad - x, 0, x - (rx1 - rad))
            qy = max(ry0 + rad - y, 0, y - (ry1 - rad))
            d_rim = math.hypot(qx, qy) - rad
            a_rim = 1.0 - smoothstep(-1.2 * s, 1.2 * s, d_rim)
            if a_rim > 0:
                col = over(col, lerp(rim_top, rim_bot, (y - ry0) / max(1.0, ry1 - ry0)), a_rim)

            # bowl: lower half of an ellipse under the rim
            if y >= 312 * s:
                bx, by = 158 * s, 132 * s
                d_bowl = (x - cx) ** 2 / (bx * bx) + (y - (312 * s)) ** 2 / (by * by)
                a_bowl = 1.0 - smoothstep(1.0 - 0.02, 1.0 + 0.02, d_bowl)
                if a_bowl > 0 and y <= (312 + 132) * s:
                    t2 = (y - 312 * s) / (132 * s)
                    col = over(col, lerp(bowl_top, bowl_bot, min(1.0, t2)), a_bowl)

            row += bytes(
                (
                    int(max(0, min(255, col[0]))),
                    int(max(0, min(255, col[1]))),
                    int(max(0, min(255, col[2]))),
                    255,
                )
            )
        rows.append(bytes(row))
    raw = b"".join(b"\x00" + r for r in rows)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("icon-maskable-512.png", 512)):
        p = ICONS / name
        p.write_bytes(render(size))
        print("wrote", p, p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
