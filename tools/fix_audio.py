#!/usr/bin/env python3
"""Réessaie les mots dont un enregistrement a échoué au contrôle (qa_report.json) avec d'autres réglages,
garde la meilleure version validée par Whisper et met à jour l'index.
Usage : python3 tools/fix_audio.py DOSSIER_DES_MODELES [seuil=0.75]"""
import json, os, sys, wave, tempfile, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gen_audio import VOICES, AUDIO, spoken, fname
from qa_audio import score

VARIANTS = [(1.0, '.'), (1.4, '.'), (1.15, '!'), (1.6, ',')]


def render(voice, cfg_cls, text, ls, end, out):
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        with wave.open(tmp.name, 'wb') as wf:
            voice.synthesize_wav(spoken(text).rstrip('.!?,') + end, wf, syn_config=cfg_cls(length_scale=ls, noise_scale=0.45, noise_w_scale=0.6))
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tmp.name, '-af',
                        'silenceremove=start_periods=1:start_threshold=-60dB,areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse,adelay=180,apad=pad_dur=0.15',
                        '-ac', '1', '-ar', '22050', '-codec:a', 'libmp3lame', '-b:a', '48k', out], check=True)


def main():
    from piper import PiperVoice, SynthesisConfig
    from faster_whisper import WhisperModel
    model_dir = sys.argv[1]; thr = float(sys.argv[2]) if len(sys.argv) > 2 else 0.75
    rep_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'qa_report.json')
    report = json.load(open(rep_path)); idx = json.load(open(os.path.join(AUDIO, 'index.json')))
    voices = {g: PiperVoice.load(os.path.join(model_dir, f)) for g, f in VOICES.items()}
    wm = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=os.cpu_count() or 2)
    fixed = still = 0
    for text, res in report.items():
        for f, (s, _) in list(res.items()):
            if s >= thr: continue
            g = f[0]; best = (s, None)
            for ls, end in VARIANTS:
                tmp = os.path.join(AUDIO, f'_try_{g}.mp3')
                render(voices[g], SynthesisConfig, text, ls, end, tmp)
                sc, hyp = score(wm, tmp, text)
                if sc > best[0]: best = (sc, (ls, end)); os.replace(tmp, os.path.join(AUDIO, f'_best_{g}.mp3'))
                if sc >= 0.9: break
            if os.path.exists(os.path.join(AUDIO, f'_try_{g}.mp3')): os.remove(os.path.join(AUDIO, f'_try_{g}.mp3'))
            if best[1] and best[0] >= thr:
                os.replace(os.path.join(AUDIO, f'_best_{g}.mp3'), os.path.join(AUDIO, f))   # remplace le clip raté
                res[f] = [round(best[0], 2), 'corrigé']
                if f not in idx.get(text, []): idx[text] = sorted(set(idx.get(text, []) + [f]))
                fixed += 1
            else:
                still += 1
                if os.path.exists(os.path.join(AUDIO, f'_best_{g}.mp3')): os.remove(os.path.join(AUDIO, f'_best_{g}.mp3'))
                # une voix ratée est retirée si l'autre passe ; si aucune ne passe, on garde la meilleure
                others = [x for x in idx.get(text, []) if x != f and res.get(x, [0])[0] >= thr]
                if others: idx[text] = others
        print(text, {k: v[0] for k, v in res.items()}, flush=True)
    json.dump(idx, open(os.path.join(AUDIO, 'index.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(report, open(rep_path, 'w'), ensure_ascii=False, indent=0)
    print('corrigés :', fixed, '; toujours en échec :', still)


if __name__ == '__main__':
    main()
