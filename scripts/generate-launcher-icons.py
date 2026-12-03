#!/usr/bin/env python3
"""Generate Android launcher icons from the Play Store icon.

Google Play requires the store listing icon and the installed launcher icon to
be the same artwork. Re-run this whenever `store/play-store-icon-512.png`
changes:

    python scripts/generate-launcher-icons.py

Outputs (overwritten in place):
  mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png           48dp legacy
  mipmap-*/ic_launcher_round.png                                    48dp round
  mipmap-*/ic_launcher_foreground.png                               108dp adaptive foreground
  values/ic_launcher_background.xml                                 adaptive background colour
"""

from pathlib import Path
import re

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "store" / "play-store-icon-512.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
BG_XML = RES / "values" / "ic_launcher_background.xml"

DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
LEGACY_DP = 48
ADAPTIVE_DP = 108
# Adaptive icons show the inner 72/108dp; 0.68 keeps the whole artwork visible.
FOREGROUND_SCALE = 0.68


def scaled(size: int) -> Image.Image:
    return Image.open(SRC).convert("RGBA").resize((size, size), Image.LANCZOS)


def round_art(size: int) -> Image.Image:
    supersample = 4
    big = scaled(size * supersample)
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big.size[0] - 1, big.size[1] - 1), fill=255)
    big.putalpha(mask)
    return big.resize((size, size), Image.LANCZOS)


def foreground(canvas: int) -> Image.Image:
    art = int(round(canvas * FOREGROUND_SCALE))
    layer = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    art_image = scaled(art)
    offset = (canvas - art) // 2
    layer.paste(art_image, (offset, offset), art_image)
    return layer


def edge_colour() -> tuple[int, int, int]:
    image = Image.open(SRC).convert("RGB")
    width, height = image.size
    pixels = image.load()
    band = max(4, width // 64)
    totals = [0, 0, 0]
    count = 0
    for y in range(height):
        for x in range(width):
            if band < x < width - band and band < y < height - band:
                continue
            for channel in range(3):
                totals[channel] += pixels[x, y][channel]
            count += 1
    return tuple(value // count for value in totals)


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"missing source icon: {SRC}")

    for density, factor in DENSITIES.items():
        target = RES / f"mipmap-{density}"
        target.mkdir(parents=True, exist_ok=True)

        legacy = int(round(LEGACY_DP * factor))
        scaled(legacy).save(target / "ic_launcher.png")
        round_art(legacy).save(target / "ic_launcher_round.png")
        foreground(int(round(ADAPTIVE_DP * factor))).save(target / "ic_launcher_foreground.png")
        print(f"{density}: launcher {legacy}, foreground {int(round(ADAPTIVE_DP * factor))}")

    colour = "#{:02X}{:02X}{:02X}".format(*edge_colour())
    BG_XML.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{colour}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )
    print(f"adaptive background: {colour}")


if __name__ == "__main__":
    main()
