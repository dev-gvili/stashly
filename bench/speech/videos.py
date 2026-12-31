# Lists the Hebrew videos with uploader captions in YODAS (CC BY 3.0), to choose from by reading.
import urllib.request, re, collections, sys
B = 'https://huggingface.co/datasets/espnet/yodas/resolve/main/data/iw000/text/'
for s in sys.argv[1:]:
    v = collections.OrderedDict()
    for line in urllib.request.urlopen(f'{B}{int(s):08d}.txt').read().decode().splitlines():
        k, _, t = line.partition(' ')
        vid, n, a, b = k.rsplit('-', 3)
        v.setdefault(vid, []).append((int(a) / 100, int(b) / 100, t.strip()))
    for vid, u in v.items():
        text = ' '.join(t for _, _, t in u); words = len(text.split()); span = u[-1][1] - u[0][0]; cov = sum(b - a for a, b, _ in u)
        heb = len(re.findall('[א-ת]', text)) / max(1, len(re.findall(r'\w', text))); niq = len(re.findall('[\u05b0-\u05c7]', text))
        if span < 120 or heb < .8 or niq > 20 or cov / span < .8: continue
        rate = words / cov * 60
        if not 90 < rate < 230: continue
        mid = len(u) // 2
        print(f'V {s} {vid} {span/60:.1f}min {rate:.0f}wpm punct={len(re.findall("[,.?!]", text))/words:.2f} lat={len(re.findall("[a-zA-Z]+", text))} | {" ".join(t for _,_,t in u[mid:mid+5])[:170]}')
