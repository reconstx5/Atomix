# Companion to contact-sheet.mjs: draws the sheet from a job file. python contact-sheet.py <job.json> <out.png>
# job: { pairs: [{ label, before: path|null, after: path|null }], cell: [w, h], cols: pairs per row, maxBytes }
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

job = json.load(open(sys.argv[1], encoding='utf8'))
out = sys.argv[2]
cw, ch = job.get('cell', [400, 280])
cols = job.get('cols', 2)
max_bytes = job.get('maxBytes', 8 * 1024 * 1024)

def font(size):
    for f in ('C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/segoeui.ttf', 'DejaVuSans.ttf'):
        try: return ImageFont.truetype(f, size)
        except OSError: pass
    return ImageFont.load_default()

def build(scale):
    w, h = max(40, int(cw * scale)), max(40, int(ch * scale))
    fs = max(10, int(14 * max(scale, 0.8)))
    f = font(fs)
    pad, lab = 10, fs + 8
    pw = 2 * w + pad                      # one pair: before | after
    rows = (len(job['pairs']) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * pw + (cols + 1) * 2 * pad, rows * (h + lab + pad) + pad), (24, 24, 28))
    d = ImageDraw.Draw(sheet)
    for i, p in enumerate(job['pairs']):
        x0 = pad * 2 + (i % cols) * (pw + 2 * pad)
        y0 = pad + (i // cols) * (h + lab + pad)
        d.text((x0, y0), p['label'], fill=(235, 235, 235), font=f)
        for j, key in enumerate(('before', 'after')):
            x, y = x0 + j * (w + pad), y0 + lab
            path = p.get(key)
            d.text((x + w - int(d.textlength(key, font=f)), y0), key, fill=(255, 220, 90), font=f)  # caption in the label row, off the picture
            if path and os.path.exists(path):
                im = Image.open(path).convert('RGB')
                im.thumbnail((w, h), Image.LANCZOS)
                sheet.paste(im, (x, y))
                d.rectangle([x, y, x + im.width - 1, y + im.height - 1], outline=(70, 70, 78))
            else:
                d.rectangle([x, y, x + w - 1, y + h - 1], fill=(60, 30, 30), outline=(150, 60, 60))
                d.text((x + 8, y + 8), f'{key}: missing', fill=(255, 140, 140), font=f)
    return sheet

scale = 1.0
while True:
    sheet = build(scale)
    # a flat-colour UI shrinks a lot as a palette picture; fall back to RGB only if that looks bad (it does not here)
    sheet.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(out, optimize=True)
    if os.path.getsize(out) <= max_bytes or scale < 0.3: break
    scale *= 0.75
print(f'{out} {sheet.size[0]}x{sheet.size[1]} {os.path.getsize(out)} bytes, {len(job["pairs"])} pairs')
