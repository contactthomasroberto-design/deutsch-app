#!/usr/bin/env python3
"""Contrôle qualité des enregistrements de mots isolés : chaque clip est transcrit par Whisper
(faster-whisper « small ») et comparé au texte. Une voix qui ne passe pas est retirée de l'index
pour ce mot (l'autre voix, ou la voix de l'iPhone, prend le relais).

Usage : python3 tools/qa_audio.py [seuil=0.75]
"""
import json, os, re, sys, subprocess, difflib, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gen_audio import is_short, AUDIO

NUM = {'null': '0', 'eins': '1', 'zwei': '2', 'drei': '3', 'vier': '4', 'fünf': '5', 'sechs': '6', 'sieben': '7', 'acht': '8', 'neun': '9',
       'zehn': '10', 'elf': '11', 'zwölf': '12', 'zwanzig': '20', 'dreißig': '30', 'hundert': '100'}


def norm(s):
    s = s.lower().replace('ß', 'ss')
    s = re.sub(r"[^\wäöüé ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def load(p):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', p, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    return np.concatenate([np.zeros(3200, np.float32), a, np.zeros(3200, np.float32)])


def score(model, path, text):
    segs, _ = model.transcribe(load(path), language='de', beam_size=3, condition_on_previous_text=False)
    hyp = ' '.join(s.text for s in segs).strip()
    t, h = norm(text), norm(hyp)
    best = difflib.SequenceMatcher(None, t, h).ratio()
    # sans l'article (Whisper l'omet parfois) et chiffres écrits en nombres
    bare = re.sub(r'^(der|die|das) ', '', t)
    best = max(best, difflib.SequenceMatcher(None, bare, re.sub(r'^(der|die|das) ', '', h)).ratio())
    if bare in NUM and NUM[bare] in h: best = 1.0
    return best, hyp


def main():
    from faster_whisper import WhisperModel
    thr = float(sys.argv[1]) if len(sys.argv) > 1 else 0.75
    idx_path = os.path.join(AUDIO, 'index.json')
    idx = json.load(open(idx_path))
    model = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=os.cpu_count() or 2)
    rep_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'qa_report.json')
    report = json.load(open(rep_path)) if os.path.exists(rep_path) else {}
    t0, n = time.time(), 0
    for text, files in idx.items():
        if not is_short(text): continue
        if text in report and all(f in report[text] for f in files):
            res = {f: tuple(report[text][f]) for f in files}
        else:
            res = {f: score(model, os.path.join(AUDIO, f), text) for f in files}
            report[text] = {f: [round(s, 2), h] for f, (s, h) in res.items()}
            if len(report) % 50 == 0: json.dump(report, open(rep_path, 'w'), ensure_ascii=False, indent=0)
        good = [f for f, (s, _) in res.items() if s >= thr]
        if good and len(good) < len(files): idx[text] = good          # on retire la voix ratée
        n += 1
        if n % 100 == 0: print(n, round(time.time() - t0), flush=True)
    json.dump(idx, open(idx_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(report, open(rep_path, 'w'), ensure_ascii=False, indent=0)
    bad_both = [t for t, r in report.items() if all(v[0] < thr for v in r.values())]
    print('mots contrôlés :', len(report), '; une voix retirée :', sum(1 for t, r in report.items() if 0 < sum(v[0] >= thr for v in r.values()) < len(r)),
          '; aucune voix validée :', len(bad_both))
    print('\n'.join(bad_both))


if __name__ == '__main__':
    main()
