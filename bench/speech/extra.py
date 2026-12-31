# What a strong machine could add (wide search, a speech filter), and one more small Hebrew model. Not our app's files.
# extra.py <data dir> <sets> <zip|zip-beam|fw:MODEL:beam:vad>  -> texts.json, scored by score.mjs
import json, os, subprocess, sys, time
import numpy as np
D, sets, how = sys.argv[1], sys.argv[2].split(','), sys.argv[3]; I, N = map(int, os.environ.get('PART', '0/1').split('/'))
allv = json.load(open(D + '/index.json')); talk = sorted(e['name'] for e in allv if e['set'] == 'he-talk')
for e in allv:
    e['file'] = f"{e['set']}-{e['name']}"
    if e['set'] == 'he-talk': e['set'] = 'he-talk-test' if talk.index(e['name']) % 2 else 'he-talk-dev'
idx = [e for e in allv if any(e['set'].startswith(s[:-1]) if s.endswith('*') else e['set'] == s for s in sets)][I::N]
if how.startswith('zip'):
    import sherpa_onnx
    M = '/tmp/zip/'; os.makedirs(M, exist_ok=True)
    for f in ('encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'):
        subprocess.run(['curl', '-sSfL', '-o', M + f, 'https://huggingface.co/thewh1teagle/zipformer2-66m-streaming-he/resolve/main/sherpa-onnx/' + f], check=True)
    r = sherpa_onnx.OnlineRecognizer.from_transducer(tokens=M + 'tokens.txt', encoder=M + 'encoder.int8.onnx', decoder=M + 'decoder.int8.onnx', joiner=M + 'joiner.int8.onnx', model_type='zipformer2', num_threads=4, decoding_method='modified_beam_search' if 'beam' in how else 'greedy_search')
    def run(x, lang):
        s = r.create_stream(); s.accept_waveform(16000, x); s.accept_waveform(16000, np.zeros(24000, np.float32)); s.input_finished()
        while r.is_ready(s): r.decode_stream(s)
        return r.get_result(s)
else:
    from faster_whisper import WhisperModel
    _, m, beam, vad = how.split(':'); w = WhisperModel({'openai': 'large-v3-turbo', 'ivrit': 'ivrit-ai/whisper-large-v3-turbo-ct2'}[m], device='cpu', compute_type='int8', cpu_threads=4)
    def run(x, lang): return ' '.join(s.text.strip() for s in w.transcribe(x, language=lang, beam_size=int(beam), vad_filter=vad == '1')[0])
out = []
for e in idx:
    x = np.fromfile(f"{D}/{e['file']}.f32", np.float32); t = time.time(); text = run(x, e['lang'])
    out.append(dict(e, name=how, clip=e['name'], ref=e['text'], text=text, took=time.time() - t)); print('CLIP', how, e['set'], e['name'], text, flush=True)
json.dump(out, open('texts.json', 'w'), ensure_ascii=False)
