#!/usr/bin/env python3
"""Generate images/background.svg: a lightweight, stylised Andromeda (M31).

Replaces the former 8 MB background.png. The real image lives in the M31 post
and on Astrobin, so this only needs to evoke the same look: warm galaxy core,
dusty arms, M32 and a scattering of orange/white/blue stars on black.

Usage: python3 _tools/generate-background.py > images/background.svg
Deterministic (fixed seed). Tweak the constants below and regenerate.
"""
import math
import random

W, H = 2380, 1554          # same canvas ratio as the old PNG (6159x4022)
CX, CY = 1215, 745         # galaxy centre, as in the old image
TILT = -13                 # degrees, galaxy rises to the right
random.seed(31)

STAR_COLORS = [            # (colour, weight): warm, white, blue like the original
    ("#ffd2a8", 4), ("#ff9a66", 3), ("#ffffff", 4), ("#a9bdff", 3), ("#c9b8ff", 1),
]


def pick_color():
    total = sum(w for _, w in STAR_COLORS)
    r = random.uniform(0, total)
    for c, w in STAR_COLORS:
        r -= w
        if r <= 0:
            return c
    return STAR_COLORS[0][0]


def make_stars(n):
    """Stars denser around the galaxy, fading out towards the edges (no hard box)."""
    stars = []
    while len(stars) < n:
        x = random.gauss(CX, 620)
        y = random.gauss(CY, 330)
        if not (20 < x < W - 20 and 20 < y < H - 20):
            continue
        # keep the very centre clean so the core stays smooth
        dx, dy = (x - CX) / 330, (y - CY) / 130
        if dx * dx + dy * dy < 0.4 and random.random() < 0.9:
            continue
        r = random.choice([1.1, 1.3, 1.5, 1.7, 2.0, 2.4]) if random.random() > 0.06 else random.uniform(2.8, 4.2)
        stars.append((round(x, 1), round(y, 1), r, pick_color(), random.choice([1.0, 1.0, 0.7])))
    return stars


def fmt(v):
    return ("%g" % v)


stars = make_stars(720)
by_color = {}
for x, y, r, c, o in stars:
    by_color.setdefault((c, o), []).append((x, y, r))

out = []
a = out.append
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Stylised Andromeda galaxy">')
a("""<defs>
<radialGradient id="halo"><stop offset="0" stop-color="#8a4a3e" stop-opacity=".55"/><stop offset=".55" stop-color="#4a2a38" stop-opacity=".3"/><stop offset="1" stop-color="#1a1020" stop-opacity="0"/></radialGradient>
<radialGradient id="disk"><stop offset="0" stop-color="#d98a6c"/><stop offset=".35" stop-color="#9a5545" stop-opacity=".9"/><stop offset=".75" stop-color="#4d2c3a" stop-opacity=".6"/><stop offset="1" stop-color="#241524" stop-opacity="0"/></radialGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#fff7ec"/><stop offset=".3" stop-color="#ffd9bf" stop-opacity=".95"/><stop offset=".7" stop-color="#e59a7c" stop-opacity=".45"/><stop offset="1" stop-color="#b86a58" stop-opacity="0"/></radialGradient>
<radialGradient id="blob"><stop offset="0" stop-color="#fff2e6"/><stop offset=".35" stop-color="#ffc9ae" stop-opacity=".9"/><stop offset="1" stop-color="#d98b72" stop-opacity="0"/></radialGradient>
<radialGradient id="bstar"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#ffe3d6" stop-opacity=".9"/><stop offset="1" stop-color="#ffb69a" stop-opacity="0"/></radialGradient>
<filter id="b4" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="4.5"/></filter>
<filter id="b10" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="10"/></filter>
<filter id="b8" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="b20" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="20"/></filter>
<filter id="b40" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
</defs>""")
a(f'<rect width="{W}" height="{H}" fill="#000"/>')

# galaxy, drawn in a rotated frame centred on the core
a(f'<g transform="translate({CX} {CY}) rotate({TILT})">')
a('<ellipse rx="900" ry="300" fill="url(#halo)" filter="url(#b40)"/>')
# faint blue outer arm on the lower edge, like the real thing
a('<ellipse cx="-20" cy="95" rx="760" ry="170" fill="#33407a" fill-opacity=".22" filter="url(#b40)"/>')
a('<ellipse rx="760" ry="270" fill="url(#disk)" filter="url(#b8)"/>')
a('<ellipse rx="450" ry="175" fill="url(#glow)" filter="url(#b8)"/>')
# dust lanes on the upper side of the disk
a('<g fill="none" stroke="#190808" stroke-linecap="round" filter="url(#b10)">')
a('<path d="M-540 -70 C-380 -170 -110 -205 150 -185 S470 -130 590 -75" stroke-width="34" stroke-opacity=".7"/>')
a('<path d="M-470 -20 C-320 -110 -90 -145 140 -128 S430 -85 540 -40" stroke-width="20" stroke-opacity=".6"/>')
a('<path d="M-250 -105 C-130 -150 30 -160 170 -145" stroke-width="14" stroke-opacity=".6"/>')
a('<path d="M-420 110 C-260 170 -60 195 150 180 S420 120 520 70" stroke-width="22" stroke-opacity=".35"/>')
a('</g>')
a('<ellipse rx="190" ry="72" fill="#fffaf2" filter="url(#b20)"/>')
a('</g>')

# M32 and a bright foreground star, positions as in the original
a('<circle cx="1600" cy="945" r="44" fill="url(#blob)"/>')
a('<circle cx="1828" cy="915" r="20" fill="url(#bstar)"/>')

# stars grouped by colour and brightness to keep the file small
for (color, o), items in by_color.items():
    op = "" if o >= 0.99 else f' fill-opacity="{fmt(o)}"'
    a(f'<g fill="{color}"{op}>')
    for x, y, r in items:
        a(f'<circle cx="{fmt(x)}" cy="{fmt(y)}" r="{fmt(r)}"/>')
    a('</g>')
a('</svg>')
print("\n".join(out))
