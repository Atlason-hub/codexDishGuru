#!/usr/bin/env python3
"""Frame DishGuru email screenshots with rounded corners and a soft shadow."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_RAW = ROOT / "docs" / "email_assets" / "raw"
DEFAULT_OUTPUT = ROOT / "docs" / "email_assets" / "framed"
SUPPORTED_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")
TARGET_WIDTH = 420
CORNER_RADIUS = 28
SHADOW_BLUR = 18
SHADOW_OFFSET = 10
CANVAS_PADDING = 26
DEMO_WIDTH = 320


def find_source(raw_dir: Path, stem: str) -> Path | None:
    for suffix in SUPPORTED_SUFFIXES:
        candidate = raw_dir / f"{stem}{suffix}"
        if candidate.exists():
            return candidate
    return None


def rounded_image(image: Image.Image, radius: int) -> Image.Image:
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, image.width - 1, image.height - 1), radius=radius, fill=255
    )
    result = image.convert("RGBA")
    result.putalpha(mask)
    return result


def placeholder(stem: str) -> Image.Image:
    width, height = TARGET_WIDTH, 840
    image = Image.new("RGB", (width, height), "#FFF8F1")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(
        (20, 20, width - 20, height - 20),
        radius=32,
        outline="#E6CDBA",
        width=3,
        fill="#FFFFFF",
    )
    font = ImageFont.load_default(size=22)
    small = ImageFont.load_default(size=15)
    title = "Restaurant view"
    subtitle = f"Add {stem}.png to raw/"
    title_box = draw.textbbox((0, 0), title, font=font)
    subtitle_box = draw.textbbox((0, 0), subtitle, font=small)
    draw.text(
        ((width - (title_box[2] - title_box[0])) / 2, height / 2 - 28),
        title,
        fill="#7A2D10",
        font=font,
    )
    draw.text(
        ((width - (subtitle_box[2] - subtitle_box[0])) / 2, height / 2 + 12),
        subtitle,
        fill="#9A3B12",
        font=small,
    )
    return image


def frame(source: Path | None, stem: str) -> Image.Image:
    if source is None:
        base = placeholder(stem)
    else:
        with Image.open(source) as opened:
            base = ImageOps.exif_transpose(opened).convert("RGB")
        height = round(base.height * TARGET_WIDTH / base.width)
        base = base.resize((TARGET_WIDTH, height), Image.Resampling.LANCZOS)

    rounded = rounded_image(base, CORNER_RADIUS)
    canvas_size = (
        rounded.width + CANVAS_PADDING * 2,
        rounded.height + CANVAS_PADDING * 2 + SHADOW_OFFSET,
    )
    shadow = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    shadow_mask = Image.new("L", rounded.size, 0)
    ImageDraw.Draw(shadow_mask).rounded_rectangle(
        (0, 0, rounded.width - 1, rounded.height - 1),
        radius=CORNER_RADIUS,
        fill=95,
    )
    shadow_mask = shadow_mask.filter(ImageFilter.GaussianBlur(SHADOW_BLUR))
    shadow_layer = Image.new("RGBA", rounded.size, (86, 45, 23, 0))
    shadow_layer.putalpha(shadow_mask)
    shadow.alpha_composite(
        shadow_layer, (CANVAS_PADDING, CANVAS_PADDING + SHADOW_OFFSET)
    )
    shadow.alpha_composite(rounded, (CANVAS_PADDING, CANVAS_PADDING))
    return shadow


def create_tap_demo(source: Path, output: Path) -> None:
    """Create a lightweight email-safe GIF that demonstrates the review flow."""
    with Image.open(source) as opened:
        base = ImageOps.exif_transpose(opened).convert("RGB")
    height = round(base.height * DEMO_WIDTH / base.width)
    base = base.resize((DEMO_WIDTH, height), Image.Resampling.LANCZOS)

    # The pulses point at restaurant selection, then the rating area.
    targets = ((0.79, 0.62), (0.53, 0.87))
    frames: list[Image.Image] = []
    for target_x, target_y in targets:
        for radius, alpha in ((10, 230), (18, 185), (28, 110), (36, 35)):
            frame_image = base.convert("RGBA")
            overlay = Image.new("RGBA", frame_image.size, (0, 0, 0, 0))
            draw = ImageDraw.Draw(overlay)
            x, y = int(frame_image.width * target_x), int(frame_image.height * target_y)
            draw.ellipse(
                (x - radius, y - radius, x + radius, y + radius),
                outline=(200, 79, 24, alpha),
                width=5,
            )
            draw.ellipse((x - 5, y - 5, x + 5, y + 5), fill=(200, 79, 24, 230))
            frames.append(Image.alpha_composite(frame_image, overlay).convert("P", palette=Image.Palette.ADAPTIVE))

    frames[0].save(
        output,
        save_all=True,
        append_images=frames[1:],
        duration=[280, 180, 180, 650, 280, 180, 180, 850],
        loop=0,
        optimize=True,
        disposal=2,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)

    for index in range(1, 4):
        stem = f"screen{index}"
        source = find_source(args.raw_dir, stem)
        output = args.output_dir / f"{stem}.png"
        frame(source, stem).save(output, "PNG", optimize=True)
        status = str(source) if source else "placeholder (raw screenshot missing)"
        print(f"{output.relative_to(ROOT)} <- {status}")

    demo_source = find_source(args.raw_dir, "screen2")
    if demo_source:
        demo_output = args.output_dir / "tap_demo.gif"
        create_tap_demo(demo_source, demo_output)
        print(f"{demo_output.relative_to(ROOT)} <- animated tap demo")


if __name__ == "__main__":
    main()
