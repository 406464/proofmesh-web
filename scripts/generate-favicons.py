"""Render the ProofMesh favicon from the same geometry as public/favicon.svg.

Run from the web root with Pillow available:
    python scripts/generate-favicons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

BASE = 1024
CREAM = "#f6f3ea"
INK = "#0b0e0a"


def p(x: float, y: float) -> tuple[float, float]:
    # favicon.svg geometry is inside a 36-unit triangle placed in a 64-unit tile.
    # Mirror the same inset with generous breathing room for small browser tabs.
    return (188 + x * 18, 206 + y * 18)


def rounded(draw: ImageDraw.ImageDraw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def render() -> Image.Image:
    img = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rounded(d, (0, 0, BASE, BASE), 220, INK)

    line_width = 36
    triangle = [p(7, 26), p(18, 8), p(29, 26)]
    d.line(triangle + [triangle[0]], fill=CREAM, width=line_width, joint="curve")
    d.line([p(7, 26), p(23, 16)], fill=CREAM, width=line_width)
    d.line([p(12, 18), p(29, 26)], fill=CREAM, width=line_width)

    for x, y in ((18, 8), (7, 26), (29, 26)):
        cx, cy = p(x, y)
        r = 54
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=CREAM)

    return img


def main() -> None:
    out = Path(__file__).resolve().parent.parent / "public"
    img = render()
    img.resize((180, 180), Image.Resampling.LANCZOS).save(out / "apple-touch-icon.png", optimize=True)
    img.resize((64, 64), Image.Resampling.LANCZOS).save(out / "favicon.png", optimize=True)
    img.resize((32, 32), Image.Resampling.LANCZOS).save(out / "favicon-32.png", optimize=True)


if __name__ == "__main__":
    main()
