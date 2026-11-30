"""Render the gastric cancer ecotype schematic. Requires Pillow and NumPy.

Run from any directory with: python tools/render_cell_interactions.py
Scientific context: Zhao et al., Cancer Cell (2026), doi:10.1016/j.ccell.2026.01.015.
Positions, timing, particle effects, and cell counts are illustrative.
"""

from dataclasses import dataclass
from functools import lru_cache
from math import atan2, cos, pi, sin
from pathlib import Path
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


OUT = Path(__file__).resolve().parents[1] / "static/3d-preview/media"
SIZE = (800, 700)
INK = "#243b40"
MUTED = "#4d656b"
TEAL = "#17655d"
PLUM = "#655079"
PANEL_Y = (132, 374)
WHITE = (255, 255, 255)


@lru_cache(None)
def font(size, bold=False, serif=False):
    choices = (
        ("georgia.ttf", "LiberationSerif-Regular.ttf", "DejaVuSerif.ttf") if serif
        else ("segoeuib.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf") if bold
        else ("segoeui.ttf", "LiberationSans-Regular.ttf", "DejaVuSans.ttf")
    )
    for name in choices:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    raise RuntimeError("Install a TrueType font listed in font() to render the figure.")


def label(draw, x, y, txt, size, color=INK, *, bold=False, serif=False, anchor="lm"):
    draw.text((x, y), txt, font=font(size, bold, serif), fill=color, anchor=anchor)


def smooth(value):
    t = np.clip(value, 0, 1)
    return t * t * (3 - 2 * t)


@lru_cache(None)
def cell(kind, seed, radius):
    """Shade a perturbed height field with diffuse, glossy, and subsurface light."""
    rng = np.random.default_rng(seed)
    span = 1.55
    unit = 2 * radius
    half = int(np.ceil(unit * span))
    y, x = np.mgrid[-half:half + 1, -half:half + 1] / unit
    # A small tilt gives each cell its own orientation.
    a = rng.uniform(-0.45, 0.45)
    u = x * np.cos(a) + y * np.sin(a)
    v = (-x * np.sin(a) + y * np.cos(a)) / (0.85 if kind == "tumor" else 0.9)
    ang = np.arctan2(v, u)
    p = rng.uniform(0, 2 * pi, size=5)
    contour = 1 + 0.045 * np.sin(3 * ang + p[0]) + 0.034 * np.cos(5 * ang + p[1])
    if kind == "macrophage":
        # Unequal pseudopods extend from a thicker central cell body.
        contour = 0.78 + 0.065*np.cos(3*ang+p[1]) + 0.04*np.sin(7*ang+p[4])
        for j in range(7):
            direction = j*2*pi/7 + p[0] + rng.uniform(-0.24,0.24)
            delta = np.arctan2(np.sin(ang-direction),np.cos(ang-direction))
            contour += rng.uniform(0.19,0.52)*np.exp(-(delta/rng.uniform(0.17,0.30))**2)
    if kind == "tcell":
        contour += 0.035 * np.sin(17 * ang + p[2]) + 0.024 * np.cos(25 * ang + p[3])
    d = np.sqrt(u*u + v*v) / contour
    z = np.sqrt(np.clip(1 - d*d, 0, 1))
    alpha = np.clip((1 - d) * unit + 0.5, 0, 1)
    # Membrane folds and intracytoplasmic detail vary with the cell type.
    folds = np.cos(16*u + 3.4*np.sin(6*v+2*u+p[1]) + 1.4*np.sin(8*u+2*v) + p[0])
    folds *= np.cos(11*v + 2.2*np.sin(4.3*u+3*v) + p[3])
    height = z * (1 + (0.026 if kind == "tcell" else 0.005) * folds)
    if kind == "macrophage":
        body = np.exp(-1.55*(u*u+v*v))
        height = 0.30*height + 0.72*body*(1-np.exp(-15*np.maximum(1-d,0)))
    grain = np.zeros_like(u)
    n = {"tcell": 87, "tumor": 47, "macrophage": 57}[kind]
    for _ in range(n):
        theta, r = rng.uniform(0, 2*pi), np.sqrt(rng.random()) * 0.99
        px, py = r * np.cos(theta), r * np.sin(theta)
        w = rng.uniform(0.026, 0.085)
        bump = np.exp(-((u - px)**2 + (v - py)**2) / (w*w))
        height += bump * (0.095 if kind == "tcell" else 0.015) * z
        grain += bump * rng.uniform(-0.10, 0.14)
    dy, dx = np.gradient(height, 1/unit)
    normal = np.sqrt(dx*dx + dy*dy + 1)
    nx, ny, nz = -dx/normal, -dy/normal, 1/normal
    lit = np.maximum(0, -0.49*nx - 0.64*ny + 0.59*nz)
    shine = np.maximum(0, -0.27*nx - 0.36*ny + 0.89*nz)**19
    dark, light = {
        "tumor": ((142, 54, 84), (253, 196, 203)),
        "tcell": ((12, 77, 83), (125, 224, 208)),
        "macrophage": ((83, 59, 110), (207, 178, 221)),
    }[kind]
    dark, light = np.array(dark), np.array(light)
    tone = (0.31*z + 0.67*lit + grain + 0.016*folds)[..., None]
    rgb = dark + tone * (light - dark)
    rgb += (53 * shine + 10 * np.exp(-((d - 0.91)/0.045)**2))[..., None]

    if kind != "tcell":
        # The nucleus sits below the outer membrane; its apparent boundary is soft.
        cx, cy = rng.uniform(-0.13, 0.15, 2)
        nu = (u - cx) / (0.46 if kind == "tumor" else 0.39)
        nv = (v - cy + (0.17 * np.cos(4.3*u) if kind == "macrophage" else 0)) / 0.40
        nd = np.sqrt(nu*nu + nv*nv) + 0.065*np.sin(3*np.arctan2(nv, nu)+p[3])
        nucleus = (0.62 * (1 - smooth((nd - 0.74)/0.43)))[..., None]
        ncolor = np.array((160, 56, 102) if kind == "tumor" else (93, 61, 118))
        inside = ncolor + (39*(1-nd) - 13*(nu+nv) + 3*folds)[..., None]
        rgb = rgb * (1 - nucleus) + inside * nucleus
        for qx, qy, w in ((cx-0.10, cy-0.045, 0.12), (cx+0.17, cy+0.09, 0.065)):
            dist = ((u-qx)**2 + (v-qy)**2) / (w*w)
            rgb -= (40 * np.exp(-dist))[..., None]
        rgb += (21 * np.exp(-((nd - 1.06) / 0.07)**2) * lit + 23*shine)[..., None]

    pixels = np.dstack((np.clip(rgb, 0, 255), alpha*255)).astype("uint8")
    img = Image.fromarray(pixels)
    return img.resize((half+1, half+1), Image.Resampling.LANCZOS)


def tissue_field(seed):
    """Faint collagen-like fibers recede into white around the two tissue fields."""
    rng = random.Random(seed)
    w, h = 748, 142
    layer = Image.new("RGB", (w*2, h*2), WHITE)
    draw = ImageDraw.Draw(layer)
    for _ in range(17):
        x0, y0 = rng.uniform(-80, w), rng.uniform(-70, h+40)
        length, slope = rng.uniform(100, 380), rng.uniform(-0.4, 0.25)
        phase, freq = rng.random()*pi, rng.uniform(45, 90)
        for k in range(rng.randint(2, 5)):
            shift = k * rng.uniform(1.8, 3.1)
            path = []
            ink = rng.choice(((233,224,227),(240,234,230),(236,229,227)))
            for dx in range(0, int(length), 4):
                y = y0 + slope*dx + 9*sin(dx/freq + phase) + shift
                path.append((int(2*(x0 + dx)), int(2*y)))
                if len(path) > 1:
                    fade = min(1, dx/38, (length-dx)/38)
                    color = tuple(round(255+(c-255)*fade) for c in ink)
                    draw.line(path[-2:], fill=color, width=2)
    for _ in range(58):
        x0, y0 = rng.randrange(w*2), rng.randrange(h*2)
        draw.ellipse((x0, y0, x0+3, y0+2), fill="#eae4e1")
    layer = layer.resize((w,h), Image.Resampling.LANCZOS)
    yy, xx = np.mgrid[:h, :w]
    fade = np.clip(1 - ((xx-w/2)/(w/2))**8, 0, 1)
    fade *= np.clip(1 - ((yy-h/2)/(h/2))**6, 0, 1)
    arr = np.asarray(layer) - np.array([1.0, 3.0, 3.0])[None, None, :]
    return Image.fromarray((255 + (arr - 255)*fade[...,None]).astype("uint8"))


def paste_center(canvas, sprite, x, y):
    canvas.paste(sprite, (round(x - sprite.width/2), round(y - sprite.height/2)), sprite)


@lru_cache(None)
def shadow(radius):
    w, h = radius*3, radius*2
    im = Image.new("RGBA", (w,h))
    d = ImageDraw.Draw(im)
    d.ellipse((0.12*w, 0.34*h, 0.87*w, 0.70*h), fill=(74,39,66,58))
    return im.filter(ImageFilter.GaussianBlur(max(2, radius/7)))


def compose_background():
    im = Image.new("RGB", SIZE, WHITE)
    d = ImageDraw.Draw(im)
    label(d, 26, 22, "GASTRIC CANCER   /   SCHEMATIC", 18, bold=True, color=MUTED)
    label(d, 25, 60, "Neoadjuvant immunochemotherapy", 39, serif=True)
    label(d, 26, 99, "Same treatment in both ecotypes", 22, color=MUTED)
    for i, (top, title, color) in enumerate(zip(
        PANEL_Y, ("T cell activation", "Macrophage enrichment"), (TEAL, PLUM)
    )):
        d.line((26,top-7,774,top-7), fill="#cad5d4", width=1)
        d.rounded_rectangle((26,top+7,98,top+42), radius=8, fill=color)
        label(d, 62, top+24, ("EC1","EC5")[i], 22, "white", bold=True, anchor="mm")
        label(d, 111,top+24,title,27,bold=True)
        im.paste(tissue_field(19), (26,top+48))
    d.line((26,610,774,610), fill="#cad5d4", width=1)
    for x, kind, word, seed in ((42,"tumor","Tumor cell",17), (256,"tcell","Activated T cell",3),
                                (525,"macrophage","TREM2+ macrophage",5)):
        paste_center(im,cell(kind,seed,17),x,641)
        label(d, x+25,641,word,21,bold=True)
    label(d,26,682,"Zhao et al.  ·  Cancer Cell (2026)",17,color=MUTED)
    label(d,774,682,"Qualitative illustration",17,color=MUTED,anchor="rm")
    return im


@dataclass(frozen=True)
class Location:
    x: float
    y: float
    radius: int


# The two ecotypes start with the same tumor-cell positions and radii.
TUMORS = [Location(*values) for values in (
    (248,77,35), (323,52,35), (399,71,35), (478,53,36), (557,76,38),
    (324,103,39), (478,101,40),
)]
# Each stop is (time-normalized coordinate, x, y). Consecutive equal locations
# dwell in contact. The two rounds of removal follow the corresponding contacts.
T_PATHS = (
    ((0,94,58),(.29,194,68),(.45,194,68),(.63,271,38),(.77,271,38),(1,313,48)),
    ((0,699,52),(.32,613,64),(.51,613,64),(.69,535,44),(.83,535,44),(1,522,65)),
    ((0,136,115),(.40,269,112),(.58,269,112),(.78,343,87),(1,344,87)),
)
M_PATHS = (
    ((0,99,72),(.39,184,76),(1,184,76)),
    ((0,701,61),(.43,622,68),(1,622,68)),
)
CLEARANCE = {0:(.35,.45), 4:(.41,.51), 5:(.49,.59), 1:(.68,.78), 3:(.74,.84)}
CONTACTS = ((0,0,.27,.44),(1,4,.30,.49),(2,5,.40,.58),
            (0,1,.62,.77),(1,3,.68,.83),(2,2,.78,1))


def position(path, t):
    for (start,x1,y1), (end,x2,y2) in zip(path, path[1:]):
        if t <= end:
            k = smooth((t-start)/(end-start))
            return (x1+(x2-x1)*k, y1+(y2-y1)*k)
    return path[-1][1:]


def interaction(im, center, other, radius, phase, color):
    """A curved surface highlight marks an interface, with no molecular geometry."""
    x, y = center
    theta = atan2(other[1]-y,other[0]-x)
    pulse = 0.5 + 0.5*cos(phase)
    for offset, opacity, width in ((4, 0.27+0.21*pulse, 5), (1,0.72,2)):
        rr = radius + offset
        coords = [(round(x+rr*cos(theta+a)),round(y+rr*0.9*sin(theta+a)))
                  for a in np.linspace(-0.46,0.46,19)]
        ink = tuple(round(255*(1-opacity)+v*opacity) for v in color)
        ImageDraw.Draw(im).line(coords, fill=ink, width=width, joint="curve")


def draw_field(im, panel, t):
    ybase = PANEL_Y[panel]+46
    top = panel == 0
    paths = T_PATHS if top else M_PATHS
    immune_kind = "tcell" if top else "macrophage"
    mobile = [position(path,t) for path in paths]
    objects = []
    fragments = []
    for idx, loc in enumerate(TUMORS):
        q = 0
        if top and idx in CLEARANCE:
            a,b = CLEARANCE[idx]
            q = float(smooth((t-a)/(b-a)))
            if 0 < q < 1:
                for j in range(6):
                    angle = idx+2*pi*j/6
                    rr = (0.45+0.8*q)*loc.radius
                    fragments.append((loc.x+rr*cos(angle),loc.y+0.75*rr*sin(angle),q))
        if q < 1:
            objects.append((loc.x,loc.y,"tumor",idx+20,max(2,round(loc.radius*(1-q))),1-q))
    for i,(x,y) in enumerate(mobile):
        objects.append((x,y,immune_kind,72+i,(24 if top else 43),1))
    for x,y,kind,seed,r,opacity in objects:
        paste_center(im,shadow(r),x+4,y+ybase+int(0.65*r))
    for x,y,kind,seed,r,opacity in sorted(objects,key=lambda obj:obj[1]):
        sprite = cell(kind,seed,r)
        if opacity < 1:
            sprite = sprite.copy()
            sprite.putalpha(sprite.getchannel("A").point(lambda a:round(a*opacity)))
        paste_center(im,sprite,x,ybase+y)
    d = ImageDraw.Draw(im)
    for x,y,q in fragments:
        r = 1+1.6*sin(pi*q)
        rgb = tuple(round(v+(255-v)*q) for v in (191,100,133))
        d.ellipse((x-r,y+ybase-r,x+r,y+ybase+r),fill=rgb)
    contacts = CONTACTS if top else ((0,0,.37,1),(1,4,.40,1))
    for immune_idx, target_idx, a,b in contacts:
        if a <= t <= b:
            loc = TUMORS[target_idx]
            x,y = mobile[immune_idx]
            interaction(im,(x,ybase+y),(loc.x,ybase+loc.y),24 if top else 37,
                        t*43+immune_idx, (12,134,118) if top else (173,119,46))


def render(base,t):
    im = base.copy()
    d = ImageDraw.Draw(im)
    if t < .13:
        stage = "Starting fields"
        captions = ("Comparable starting tumor burden", "APOA1+ tumor cells and TREM2+ macrophages")
    elif t < .32:
        stage = "Approach"
        captions = ("Activated T cells approach tumor cells", "Macrophages approach the tumor")
    elif t < .84:
        stage = "Cell interactions"
        captions = ("T cells engage and clear tumor cells", "TREM2+ macrophages interact with APOA1+ tumor cells")
    else:
        stage = "Outcome"
        captions = ("Fewer tumor cells remain", "APOA1+ tumor cells persist beside macrophages")
    label(d,774,99,stage,22,bold=True,color=MUTED,anchor="rm")
    for i,txt in enumerate(captions):
        draw_field(im,i,t)
        label(d,26,PANEL_Y[i]+214,txt,24,color=TEAL if i==0 else PLUM,bold=True)
    return im


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    base = compose_background()
    times = np.linspace(0,1,77)
    # A shared palette concentrates the colors in the cells and prevents flicker.
    sample = Image.new("RGB", (SIZE[0],SIZE[1]*3))
    for row,t in enumerate((0,.52,1)):
        sample.paste(render(base,t),(0,row*SIZE[1]))
    palette = sample.quantize(colors=256,method=Image.Quantize.MEDIANCUT)
    frames = [render(base,t).quantize(palette=palette,dither=Image.Dither.NONE) for t in times]
    durations = [110]*len(frames)
    durations[0], durations[-1] = 950, 2300
    frames[0].save(OUT/"cell-interactions.gif",save_all=True,append_images=frames[1:],
                   duration=durations,loop=0,disposal=1,optimize=True)
    render(base,1).save(OUT/"cell-interactions-poster.png",optimize=True)


if __name__ == "__main__":
    main()
