#!/usr/bin/env python3
"""Vérifie le contenu du cours : structure, doublons, champs obligatoires."""
import json, sys, os, re
ROOT = os.path.join(os.path.dirname(__file__), '..', 'content')
errs, seen_words, seen_ids = [], {}, set()
idx = json.load(open(os.path.join(ROOT, 'index.json')))
ALLOWED_TAGS = {'p', 'b', 'i', 'br', 'table', 'tr', 'th', 'td', 'ul', 'li', 'span', 'h3'}
for u in idx['units']:
    path = os.path.join(ROOT, 'units', u['file'])
    if not os.path.exists(path): errs.append(f"{u['file']}: fichier manquant"); continue
    try: d = json.load(open(path))
    except Exception as e: errs.append(f"{u['file']}: JSON invalide ({e})"); continue
    for k in ('id', 'level', 'title', 'lessons'):
        if k not in d: errs.append(f"{u['file']}: champ {k} manquant")
    for l in d.get('lessons', []):
        lid = l.get('id', '?')
        if lid in seen_ids: errs.append(f'{lid}: id en double')
        seen_ids.add(lid)
        for k in ('title', 'words', 'sentences'):
            if k not in l: errs.append(f'{lid}: champ {k} manquant')
        if not 4 <= len(l.get('words', [])) <= 10: errs.append(f'{lid}: {len(l.get("words", []))} mots (attendu 4 à 10)')
        for w in l.get('words', []):
            if not w.get('de') or not w.get('fr'): errs.append(f'{lid}: mot incomplet {w}')
            if not w.get('ex') or not w.get('exfr'): errs.append(f'{lid}: phrase d\'exemple manquante pour « {w.get("de")} »')
            if w.get('art') and w['art'] not in ('der', 'die', 'das'): errs.append(f'{lid}: article invalide {w}')
            key = (w.get('art', '') + ' ' + w.get('de', '')).strip()
            if key in seen_words: errs.append(f'{lid}: « {key} » existe déjà dans {seen_words[key]}')
            seen_words[key] = lid
            if re.match(r'^(der|die|das) ', w.get('de', '')): errs.append(f'{lid}: article dans "de" au lieu de "art" : {w["de"]}')
        for s in l.get('sentences', []):
            if not s.get('de') or not s.get('fr'): errs.append(f'{lid}: phrase incomplète {s}')
        if len(l.get('drills', [])) < 3: errs.append(f'{lid}: au moins 3 exercices de grammaire (drills) attendus')
        for dr in l.get('drills', []):
            if dr.get('answer') not in dr.get('options', []): errs.append(f'{lid}: drill dont la réponse n\'est pas dans les options : {dr.get("de")}')
        if 'tip' in l:
            for tag in re.findall(r'</?([a-zA-Z0-9]+)', l['tip'].get('body', '')):
                if tag.lower() not in ALLOWED_TAGS: errs.append(f'{lid}: balise non autorisée <{tag}>')
    st = d.get('story')
    if st:
        if len(st.get('lines', [])) < 3: errs.append(f"{d['id']}: dialogue trop court")
        for q in st.get('questions', []):
            if not (0 <= q.get('answer', -1) < len(q.get('options', []))): errs.append(f"{d['id']}: question mal formée {q.get('q')}")
if errs:
    print('\n'.join(errs)); sys.exit(1)
print(f'OK — {len(idx["units"])} unités, {len(seen_ids)} leçons, {len(seen_words)} mots')
