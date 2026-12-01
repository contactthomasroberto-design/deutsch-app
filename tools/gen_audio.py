#!/usr/bin/env python3
"""Génère les enregistrements audio (voix neuronales Piper) de tout le cours.

Usage : python3 tools/gen_audio.py DOSSIER_DES_MODELES
Modèles attendus (https://huggingface.co/rhasspy/piper-voices, licences libres) :
  de_DE-thorsten-high.onnx (+ .json)   voix d'homme
  de_DE-kerstin-medium.onnx (+ .json)  voix de femme
Incrémental : seuls les textes sans fichier sont générés. Écrit content/audio/index.json
au format { "texte": ["m_xxx.mp3", "f_xxx.mp3"] }.
"""
import json, os, sys, hashlib, subprocess, wave, tempfile
from concurrent.futures import ProcessPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CONTENT = os.path.join(ROOT, 'content')
AUDIO = os.path.join(CONTENT, 'audio')
VOICES = {'m': 'de_DE-thorsten-high.onnx', 'f': 'de_DE-kerstin-medium.onnx'}


def wkey(w): return (w['art'] + ' ' if w.get('art') else '') + w['de']


def collect():
    texts = set()
    idx = json.load(open(os.path.join(CONTENT, 'index.json')))
    for u in idx['units']:
        d = json.load(open(os.path.join(CONTENT, 'units', u['file'])))
        for l in d['lessons']:
            for w in l.get('words', []):
                texts.add(wkey(w))
                if w.get('ex'): texts.add(w['ex'])
            for s in l.get('sentences', []): texts.add(s['de'])
            for p in l.get('pairs', []): texts.update(p['words'])
            for dr in l.get('drills', []):
                if '___' not in dr['de'] or '«' in dr['answer']: continue
                if dr['de'] == '___' or '«' in dr['de'] or '=' in dr['de']: texts.add(dr['answer'])
                else: texts.add(dr['de'].replace('___', dr['answer']))
        st = d.get('story')
        if st:
            for ln in st['lines']: texts.add(ln['de'])
    return sorted(t.strip() for t in texts if t and t.strip())


def fname(g, text): return f"{g}_{hashlib.sha1(text.encode()).hexdigest()[:12]}.mp3"


def work(args):
    g, model_dir, items = args
    from piper import PiperVoice
    voice = PiperVoice.load(os.path.join(model_dir, VOICES[g]))
    done = 0
    for text in items:
        out = os.path.join(AUDIO, fname(g, text))
        if os.path.exists(out): continue
        with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
            with wave.open(tmp.name, 'wb') as wf:
                voice.synthesize_wav(text, wf)
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tmp.name, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.12',
                            '-ac', '1', '-ar', '22050', '-codec:a', 'libmp3lame', '-b:a', '40k', out], check=True)
        done += 1
        if done % 200 == 0: print(g, done, flush=True)
    return g, done


def main():
    model_dir = sys.argv[1]
    os.makedirs(AUDIO, exist_ok=True)
    texts = collect()
    todo = {g: [t for t in texts if not os.path.exists(os.path.join(AUDIO, fname(g, t)))] for g in VOICES}
    print(len(texts), 'textes ;', {g: len(v) for g, v in todo.items()}, 'à générer', flush=True)
    # découpage en lots pour occuper les deux cœurs jusqu'au bout (la voix d'homme est la plus lente)
    jobs = []
    for g in VOICES:
        items = todo[g]; size = max(50, len(items) // 6 + 1)
        jobs += [(g, model_dir, items[i:i + size]) for i in range(0, len(items), size)]
    jobs.sort(key=lambda j: (j[0] != 'm', -len(j[2])))
    with ProcessPoolExecutor(max_workers=os.cpu_count() or 2) as ex:
        for g, n in ex.map(work, jobs):
            print(g, n, 'générés', flush=True)
    index = {t: [fname(g, t) for g in VOICES if os.path.exists(os.path.join(AUDIO, fname(g, t)))] for t in texts}
    index = {t: v for t, v in index.items() if v}
    json.dump(index, open(os.path.join(AUDIO, 'index.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    # nettoyage des fichiers qui ne correspondent plus à aucun texte
    keep = {f for v in index.values() for f in v} | {'index.json'}
    removed = [f for f in os.listdir(AUDIO) if f not in keep]
    for f in removed: os.remove(os.path.join(AUDIO, f))
    print('index :', len(index), 'textes ; supprimés :', len(removed))


if __name__ == '__main__':
    main()
