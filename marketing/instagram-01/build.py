"""Builds the first Finds Instagram carousel (9 slides, 1080 x 1350).

    python3 marketing/instagram-01/build.py

Writes slides.html (open it in a browser to check) and renders slides/01.png ... 09.png
with the pre-installed Playwright. The copy follows the "Finds first Instagram post:
carousel blueprint" doc. Fonts, logo and colours come from the site itself.
"""
from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

STAR_PATH = re.search(r'<path id="star"[^>]*d="([^"]+)"', (ROOT / 'images/finds-logo-parts.svg').read_text()).group(1)
# The site shows only the star part of this path, clipped like this (index.html).
STAR = (f'<svg class="star" viewBox="330 325 190 178" aria-hidden="true"><defs><clipPath id="c{{n}}">'
        f'<path d="M330 330H446L449 388L472 402L516 408V444L440 500H330Z"/></clipPath></defs>'
        f'<path d="{STAR_PATH}" clip-path="url(#c{{n}})" fill="currentColor"/></svg>')
_star_count = 0


def star() -> str:
    global _star_count
    _star_count += 1
    return STAR.replace('{n}', str(_star_count))


# The site's 7-segment digits (app.js, seller counter).
SEGMENTS = {'a': '8,6 13,1 43,1 48,6 43,11 13,11', 'b': '50,8 55,13 55,43 50,48 45,43 45,13',
            'c': '50,52 55,57 55,87 50,92 45,87 45,57', 'd': '8,94 13,89 43,89 48,94 43,99 13,99',
            'e': '6,52 11,57 11,87 6,92 1,87 1,57', 'f': '6,8 11,13 11,43 6,48 1,43 1,13',
            'g': '8,50 13,45 43,45 48,50 43,55 13,55'}
DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']


def seg(number: str) -> str:
    out = []
    for ch in number:
        lit = DIGITS[int(ch)]
        polys = ''.join(f'<polygon points="{pts}" class="{"on" if k in lit else "off"}"/>' for k, pts in SEGMENTS.items())
        out.append(f'<svg class="seg" viewBox="0 0 56 100" aria-hidden="true">{polys}</svg>')
    return ''.join(out)


LOGO = '<img class="logo" src="../../images/finds-logo-blue.svg" alt="Finds">'


def frame(n: int, body: str, label: str = '', cls: str = '', foot: bool = True) -> str:
    top = ''
    if label:
        top = f'<div class="top"><span class="label">{label}</span><span class="rule"></span><span class="page">{n:02d} / 09</span></div>'
    bottom = f'<div class="foot">{LOGO}<span class="handle">@finds.egypt</span></div>' if foot else ''
    return f'<section class="slide {cls}" id="s{n}">{top}{body}{bottom}</section>'



def gathered() -> str:
    """Slide 3: a few shops pulled out of the scatter into one Finds panel, each marked as a gem."""
    outside = [(-60, 560, -9), (930, 640, 8), (-40, 1010, 6), (960, 1080, -7)]
    ghosts = ''.join(f'<div class="tile ghost" style="left:{x}px;top:{y}px;transform:rotate({r}deg)"><i></i><b></b><b class="s"></b><span></span></div>' for x, y, r in outside)
    tones = ['#DCE8F0', '#E9DCC4', '#C9DAE6', '#E2E7EA', '#E9DCC4', '#DCE8F0', '#D6E2EA', '#E7DDCB']
    gems = ''.join(f'<div class="gem"><div class="gem-photo" style="background:{t}"></div><div class="gem-badge">{star()}</div>'
                   f'<div class="gem-meta"><i></i><div><b></b><b class="s"></b></div></div></div>' for t in tones)
    return (f'{ghosts}<div class="gathered"><div class="gathered-head"><img src="../../images/finds-logo-blue.svg" alt="">'
            f'<span>Curated shops</span></div><div class="gem-grid">{gems}</div></div>')


slides = []

# 1. Cover
slides.append(frame(1, f'''
  <img class="cover-logo" src="../../images/finds-logo-blue.svg" alt="Finds">
  <div class="cover-text">
    <h1 class="display">Your style.<br>All in one place.</h1>
    <p class="body on-ink-2">Independent Egyptian shops, gathered on Finds.</p>
  </div>
  <div class="foot"><span></span><span class="handle">@finds.egypt</span></div>''', cls='dark', foot=False))

# 2. The problem: scattered shop tiles
tiles = [(40, 30, -7), (250, 90, 5), (470, 10, -3), (690, 70, 8), (110, 270, 4), (340, 300, -8), (560, 250, 6),
         (760, 320, -4), (220, 500, 7)]
tile_html = ''.join(
    f'<div class="tile" style="left:{x}px;top:{y}px;transform:rotate({r}deg)"><i></i><b></b><b class="s"></b><span></span></div>'
    for x, y, r in tiles)
bubbles = ''.join(f'<div class="bubble" style="left:{x}px;top:{y}px"></div>' for x, y in [(200, 225), (640, 205), (470, 470)])
slides.append(frame(2, f'''
  <div class="copy">
    <h2 class="headline">Great shops are<br>hard to find.</h2>
    <p class="body ink-2">Egypt’s best independent pieces are spread across hundreds of Instagram pages. Buyers find them one shop at a time, and most shops only reach the people who already follow them.</p>
  </div>
  <div class="scatter">{tile_html}{bubbles}</div>''', 'Why Finds'))

# 3. What Finds does
slides.append(frame(3, f'''
  <div class="copy">
    <h2 class="headline">The hidden gems,<br>in one place.</h2>
    <p class="body ink-2">Finds gathers Egypt’s hidden gems from across Instagram. We choose every shop for its pieces, and nobody joins just by signing up. So buyers browse a curated edit, not an endless feed.</p>
  </div>
  {gathered()}''', 'What Finds does', cls='mist'))

# 4. Your shop
slides.append(frame(4, '''
  <div class="split-copy">
    <h2 class="headline">Your shop,<br>on Finds.</h2>
    <p class="body ink-2">Your own storefront at your own link. You set the pieces, the prices, the delivery times and the returns policy.</p>
    <p class="body ink-2">Reach buyers beyond your followers. Your pieces sit where people browse every shop at once.</p>
    <span class="link-pill">shop.findsegypt.workers.dev/s/your-shop</span>
  </div>
  <div class="phone phone-right"><img src="source/shop-page.png" alt=""></div>''', 'For sellers'))

# 5. The seller tools
items = ['Add and edit your pieces and prices', 'Orders arrive confirmed and reserved', 'Deliver your way, track every order',
         'See how your shop is doing', 'Reviews from buyers who ordered', 'A direct line to the Finds team']
li = ''.join(f'<li>{star()}<span>{t}</span></li>' for t in items)
slides.append(frame(5, f'''
  <div class="copy narrow">
    <h2 class="headline">You run<br>your shop.</h2>
    <p class="body ink-2 lead">Finds gives you the tools. The decisions stay yours.</p>
    <ul class="tools">{li}</ul>
  </div>
  <div class="phone phone-bleed"><img src="source/seller-orders.png" alt=""></div>''', 'Your dashboard'))

# 6. What it costs
slides.append(frame(6, f'''
  <div class="copy">
    <h2 class="headline">Selling on Finds,<br>clear from day one.</h2>
  </div>
  <div class="figures">
    <div class="figure"><span class="when">To start</span><div class="num">{seg('14')}</div>
      <p><b>days commission-free.</b> Orders placed in that time are never charged.</p></div>
    <div class="figure"><span class="when">After 14 days</span><div class="num">{seg('10')}<span class="pct">%</span></div>
      <p><b>of the piece’s price,</b> only on completed orders.</p></div>
  </div>
  <p class="nofees">No subscription. No listing fees. No commission on delivery fees, or on cancelled and returned orders.</p>''',
                     'What sellers pay', cls='dark'))

# 7. Getting paid
cash = '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>'
phone = '<svg viewBox="0 0 24 24"><rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10.5 18.5h3M9.5 10.5l2 2 3.5-4"/></svg>'
slides.append(frame(7, f'''
  <div class="copy">
    <h2 class="headline">Buyers pay you directly.</h2>
    <p class="body ink-2">Choose cash on delivery, InstaPay or both. The money goes from the buyer straight to you and never passes through Finds, so there are no payouts to wait for.</p>
  </div>
  <div class="money">
    <span class="end">Buyer</span>
    <span class="line"><svg viewBox="0 0 20 20"><path d="M2 10h15M12 5l5 5-5 5"/></svg></span>
    <span class="end">Your shop</span>
    <div class="beneath"><img src="../../images/finds-logo-blue.svg" alt=""><span>keeps the order on track, never the money</span></div>
  </div>
  <div class="cards">
    <div class="card">{cash}<h3>Cash on delivery</h3><p>Paid to you when the piece arrives.</p></div>
    <div class="card">{phone}<h3>InstaPay</h3><p>Sent to your InstaPay. The order goes ahead once you confirm it.</p></div>
  </div>
  <p class="footnote">You pay Finds’ Commission Fees separately, from your dashboard.</p>''', 'Getting paid'))

# 8. How to join
steps = ['Send us a DM at @finds.egypt.', 'We review your shop and pieces. If it’s a fit, we send your invitation.',
         '<span class="gift">Our welcome gift:</span> we build your whole storefront and upload all your pieces for you.', 'From then on, you run your shop from your own dashboard.']
st = ''.join(f'<li><span class="n">{i}</span><span class="t">{t}</span></li>' for i, t in enumerate(steps, 1))
slides.append(frame(8, f'''
  <div class="copy">
    <h2 class="headline">Joining is<br>by invitation.</h2>
  </div>
  <ol class="steps">{st}</ol>
  <p class="body ink-2 closing">We’re keeping Finds curated, so we bring shops on one at a time.</p>''', 'How to join'))

# 9. The invitation
slides.append(frame(9, '''
  <img class="end-logo" src="../../images/finds-logo-blue.svg" alt="Finds">
  <div class="end-text">
    <h2 class="display">Be one of<br>the first shops.</h2>
    <p class="body ink-2">Finds is open to browse now, and ordering opens soon. We’re inviting our first independent shops ahead of launch.</p>
    <span class="cta">DM @finds.egypt to join</span>
    <p class="address">shop.findsegypt.workers.dev</p>
  </div>''', 'Ordering opens soon', cls='wash'))

CSS = (HERE / 'slides.css').read_text()
html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Finds Instagram carousel 01</title>
<style>{CSS}</style></head>
<body>{''.join(slides)}</body></html>'''
(HERE / 'slides.html').write_text(html)

render = r'''
const { chromium } = require(process.env.PW);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
  await p.goto('file://' + process.env.HTML);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(400);
  for (let i = 1; i <= 9; i++) await (await p.$('#s' + i)).screenshot({ path: process.env.OUT + '/' + String(i).padStart(2, '0') + '@2x.png' });
  await b.close();
})();
'''
out = HERE / 'slides'
out.mkdir(exist_ok=True)
pw = subprocess.run(['npm', 'root', '-g'], capture_output=True, text=True).stdout.strip() + '/playwright'
subprocess.run(['node', '-e', render], check=True, env={**os.environ, 'PW': pw,
                                                        'HTML': str(HERE / 'slides.html'), 'OUT': str(out)})

from PIL import Image  # noqa: E402

for i in range(1, 10):
    big = out / f'{i:02d}@2x.png'
    Image.open(big).convert('RGB').resize((1080, 1350), Image.LANCZOS).save(out / f'{i:02d}.png', optimize=True)
    big.unlink()
print('Rendered', out)
