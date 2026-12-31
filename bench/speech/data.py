# Builds the recordings for tuning (dev) and for the final score (test) on the test computer. Nothing is kept in the repo.
# Sources: FLEURS (CC BY 4.0), YODAS (YouTube videos their owners published as CC BY 3.0, with the captions they uploaded),
# the AMI meetings (CC BY 4.0), and ivrit.ai's open five-minute interview.
import io, json, os, re, subprocess, sys, tarfile, unicodedata, urllib.request, wave
import numpy as np
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
HF = 'https://huggingface.co/datasets/'
HERE = os.path.dirname(os.path.abspath(__file__)); CLIPS = os.path.join(HERE, '../../tests/e2e/earmark/clips/')
SR = 16000; index = []
def get(u, f):
    f = '/tmp/dl-' + f
    if not os.path.exists(f): subprocess.run(['curl', '-sSfL', '--retry', '3', '-o', f, HF + u], check=True)
    return f
def pcm(data, filt=None):  # any format in, 16 kHz mono out
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', *(['-af', filt] if filt else []), '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1'], input=data, stdout=subprocess.PIPE, check=True).stdout, np.float32)
def save(set_, name, lang, x, text):
    x.astype(np.float32).tofile(f'{OUT}/{set_}-{name}.f32'); index.append(dict(set=set_, name=name, lang=lang, s=round(len(x) / SR, 1), words=len(text.split()), text=text))
def join(parts, gap=.6):
    z = np.zeros(int(gap * SR), np.float32); o = []
    for p in parts: o += [p, z]
    return np.concatenate(o)

def even(x):  # one volume per speaker, by the loud half of the recording
    b = np.sqrt(np.mean(x[:len(x) // 1600 * 1600].reshape(-1, 1600) ** 2, 1)); s = np.sort(b)[len(b) // 2:].mean()
    return x * min(.1 / (s + 1e-9), .97 / (np.abs(x).max() + 1e-9))

def fleurs(lang, split, n, keep=None):
    rows, seen = [], set()
    for l in open(get(f'google/fleurs/resolve/main/data/{lang}/{split}.tsv', f'{lang}-{split}.tsv'), encoding='utf8'):
        c = l.rstrip('\n').split('\t')
        if c[0] in seen or (keep is not None and c[1] not in keep): continue
        seen.add(c[0]); rows.append((c[1], c[2]))
    rows = rows[:n]; want = dict(rows); got = {}
    with tarfile.open(get(f'google/fleurs/resolve/main/data/{lang}/audio/{split}.tar.gz', f'{lang}-{split}.tgz'), 'r|gz') as t:
        for m in t:
            b = os.path.basename(m.name)
            if b in want: got[b] = pcm(t.extractfile(m).read())
    s, k = 'test' if split == 'test' else 'dev', 0
    for i in range(0, len(rows), 6):  # six sentences by different people make one recording of about a minute
        g = rows[i:i + 6]; txt = ' '.join(x for _, x in g)
        save(f'{lang[:2]}-even-{s}', f'{k:02d}', lang[:2], join([even(got[a]) for a, _ in g]), txt)  # the same, every speaker equally loud
        save(f'{lang[:2]}-read-{s}', f'{k:02d}', lang[:2], join([got[a] for a, _ in g]), ' '.join(x for _, x in g)); k += 1

keep = {l.split('\t')[1].split('/')[-1] for l in open(os.path.join(HERE, 'fleurs-he-reviewed.tsv'))}
fleurs('he_il', 'dev', 48); fleurs('he_il', 'test', 60, keep); fleurs('en_us', 'dev', 30); fleurs('en_us', 'test', 48)

VIDEOS = {0: 'qCjgG64WmIQ rAX7usgsD7k 5zTavMxKcpg 47Yts16N9GA 4K0UqgvZPnc grhsIMrMkj4 dyexjJoUGWy c0RPsCDgshI', 3: 'j2ar_Oh9ca4 lyz9kI5onjg d3iECknztTE f8NBQZV3GAy dRH49WHpERM 84EnvERVB1Y 2bNRXiTweVc',
          7: 'VrjAYnNICKA', 11: '-Q8YmD7MJ28 _hVRBuppkRy IMiRfok6Nr0 LZvSMTxaJ94 S2jWHhAkizk SeNT4545KNE Umqa77VoufE W4PO2qucT8g PrPUCRfq9wg RcFHdj_dobQ XzWzWDEqv8y D3r9TrvXiCI yOmlH_qRoGc'}
def videos(shard, ids):
    text = {}
    for l in open(get(f'espnet/yodas/resolve/main/data/iw000/text/{shard:08d}.txt', f'y{shard}.txt'), encoding='utf8'):
        k, _, t = l.rstrip('\n').partition(' '); v = k.rsplit('-', 3)
        if v[0] in ids: text.setdefault(v[0], []).append((int(v[2]) / 100, int(v[3]) / 100, k, t))
    plan = {}
    for v, u in text.items():  # about 70 s in a row, from the middle, with no hole over a second between captions
        best = None
        for st in range(len(u) // 4, len(u)):
            j = st
            while j + 1 < len(u) and u[j + 1][0] - u[j][1] < 1 and u[j][1] - u[st][0] < 70: j += 1
            d = u[j][1] - u[st][0]
            if best is None or d > best[0]: best = (d, st, j)
            if d >= 70: break
        plan[v] = u[best[1]:best[2] + 1]
    want = {k for p in plan.values() for _, _, k, _ in p}; got = {}
    p = subprocess.Popen(['curl', '-sSfL', '--retry', '3', HF + f'espnet/yodas/resolve/main/data/iw000/audio/{shard:08d}.tar.gz'], stdout=subprocess.PIPE)
    with tarfile.open(fileobj=p.stdout, mode='r|gz') as t:
        for m in t:
            b = os.path.splitext(os.path.basename(m.name))[0]
            if b in want: got[b] = pcm(t.extractfile(m).read())
            if len(got) == len(want): break
    p.kill()
    for v, u in plan.items():
        tx = ' '.join(re.sub(r'\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|<[^>]*>', ' ', t) for *_, t in u)
        tx = re.sub(r'(אוריין|ד"ר כוכבי|דר כוכבי|מראיין|מראיינת)\s*:', ' ', tx)
        save('he-talk', v, 'he', np.concatenate([got[k] for _, _, k, _ in u if k in got]), re.sub(r'\s+', ' ', tx).strip())
from concurrent.futures import ThreadPoolExecutor
list(ThreadPoolExecutor(4).map(lambda a: videos(a[0], a[1].split()), VIDEOS.items()))

T = 'ivrit-ai/turbo-benchmark/resolve/main/benchmark-he.'
save('he-interview', 'mindset', 'he', pcm(open(get(T + 'flac', 'i.flac'), 'rb').read()), re.sub(r'\s+', ' ', open(get(T + 'txt', 'i.txt'), encoding='utf8').read()).strip())

import pyarrow.parquet as pq
for split, f in (('dev', 'validation-00002-of-00005'), ('test', 'test-00000-of-00004')):
    cur, tx, k, meet = [], [], 0, {}
    for b in pq.ParquetFile(get(f'edinburghcstr/ami/resolve/main/ihm/{f}.parquet', f'ami-{split}.parquet')).iter_batches(64, columns=['meeting_id', 'text', 'audio']):
        for r in b.to_pylist():
            w = r['text'].split()
            if len(w) < 6: continue
            m = meet.setdefault(r['meeting_id'], dict(a=[], t=[], n=0))
            if m['n'] >= 3: continue
            m['a'].append(pcm(r['audio']['bytes'])); m['t'].append(r['text'].lower())
            if sum(map(len, m['a'])) > 55 * SR:
                save(f'en-talk-{split}', f"{r['meeting_id']}-{m['n']}", 'en', join(m['a'], .3), ' '.join(m['t'])); m['a'], m['t'] = [], []; m['n'] += 1
        if sum(m['n'] for m in meet.values()) >= (4 if split == 'dev' else 8): break

# A bad phone line: only the band a phone carries, 8 kHz, and home and street noise 10 dB below the voice.
noise = [pcm(open(CLIPS + f, 'rb').read()) for f in ('Washing_machine.ogg', '274471__nick121087__dog-barking.wav', 'Rain_against_the_window.ogg', 'Typing_medium_speed.ogg', 'American_police_siren_i.ogg', 'Clock_ticking.ogg')]
def phone(x, k):
    n = np.resize(noise[k % len(noise)], len(x)); rms = lambda a: np.sqrt(np.mean(a[np.abs(a) > .01 * np.abs(a).max()] ** 2) + 1e-12)
    y = x + n * rms(x) / rms(n) * 10 ** (-10 / 20); y = y / max(1, np.abs(y).max())
    b = io.BytesIO(); w = wave.open(b, 'wb'); w.setparams((1, 2, SR, 0, 'NONE', '')); w.writeframes((y * 32000).astype(np.int16).tobytes()); w.close()
    a = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-af', 'highpass=300,lowpass=3400', '-ar', '8000', '-c:a', 'pcm_mulaw', '-f', 'wav', 'pipe:1'], input=b.getvalue(), stdout=subprocess.PIPE, check=True).stdout
    return pcm(a)
for i, e in enumerate([e for e in index if e['set'] in ('he-even-dev', 'he-even-test', 'he-interview')]):
    if e['set'] == 'he-even-dev' and int(e['name']) > 4: continue
    save(e['set'].replace('even', 'phone') if 'even' in e['set'] else 'he-phone-interview', e['name'], 'he', phone(np.fromfile(f"{OUT}/{e['set']}-{e['name']}.f32", np.float32), i), e['text'])
json.dump(index, open(f'{OUT}/index.json', 'w'), ensure_ascii=False)
for e in index: print('SET', e['set'], e['name'], e['s'], 's', e['words'], 'words', e['text'][:60])
