# Ajouter du contenu

Le contenu est en JSON, sans étape de build. L'app lit `content/index.json`, puis chaque fichier d'unité.

## Ajouter une leçon

1. Ouvre `CURRICULUM.md` et prends la première unité non cochée.
2. Si son fichier n'existe pas, crée `content/units/uNN.json` et ajoute-le à la fin de `content/index.json`.
3. Ajoute la leçon à la fin de `lessons`. Une unité = 3 leçons, puis le champ `story` (dialogue).
4. Lance `python3 tools/validate.py` : il doit afficher `OK`.
5. Génère l'audio des nouveaux textes : `python3 tools/gen_audio.py DOSSIER_MODELES` (voix Piper `de_DE-thorsten-high` et `de_DE-kerstin-medium`, téléchargeables sur huggingface.co/rhasspy/piper-voices). Le script est incrémental.
6. Quand l'unité est complète (3 leçons + story), coche-la dans `CURRICULUM.md`.

## Format

```json
{
  "id": "u13", "level": "A2", "title": "Mon week-end", "desc": "Le passé composé avec haben",
  "lessons": [
    {
      "id": "u13l1",
      "title": "Qu'as-tu fait ?",
      "tip": {"title": "Le Perfekt", "body": "<p>HTML simple : p, b, i, br, table, tr, th, td, ul, li, span class=\"de\"</p>"},
      "words": [
        {"de": "Wochenende", "art": "das", "fr": "le week-end", "pl": "die Wochenenden",
         "ex": "Was machst du am Wochenende?", "exfr": "Que fais-tu le week-end ?"},
        {"de": "gemacht", "fr": "fait (participe)", "ex": "Ich habe nichts gemacht.", "exfr": "Je n'ai rien fait."}
      ],
      "sentences": [
        {"de": "Was hast du am Wochenende gemacht?", "fr": "Qu'as-tu fait ce week-end ?", "alt": [], "altfr": []}
      ],
      "drills": [
        {"de": "Ich ___ am Wochenende gearbeitet.", "answer": "habe", "options": ["habe", "bin", "hat"],
         "fr": "J'ai travaillé ce week-end.", "why": "arbeiten forme son passé avec haben."},
        {"de": "___", "answer": "Ich habe Tennis gespielt.", "options": ["Ich habe Tennis gespielt.", "Ich habe gespielt Tennis.", "Ich gespielt habe Tennis."],
         "fr": "J'ai joué au tennis.", "why": "Le participe va à la fin."}
      ],
      "pairs": [{"words": ["schon", "schön"], "hint": "o contre ö"}]
    }
  ],
  "story": {
    "title": "…", "context": "…",
    "lines": [{"who": "Lea", "de": "…", "fr": "…"}],
    "questions": [{"q": "…", "options": ["bonne réponse", "…", "…"], "answer": 0, "explain": "optionnel"}]
  }
}
```

## Règles de qualité

- **8 mots par leçon**, 4 à 5 phrases, 1 point de grammaire court (moins de 120 mots), en français.
- **Chaque mot a une phrase d'exemple** (`ex`, `exfr`) : courte, naturelle, qui contient le mot sous la forme exacte de `de` quand c'est possible (l'app la réutilise en la masquant pour le rappel en contexte). Différente des `sentences` de la leçon.
- **4 exercices de grammaire** (`drills`) par leçon, qui entraînent le point de grammaire du jour : `___` marque le trou ; `"de": "___"` = choisir la phrase correcte parmi les options. 3 options plausibles, une seule correcte, `why` explique la règle en une phrase.
- Les noms ont toujours `art` (der/die/das). Les noms toujours au pluriel ont `"plonly": true`.
- Un mot ne doit **jamais** déjà exister ailleurs dans le cours (le validateur le vérifie).
- Priorité aux mots **fréquents** et utiles au travail en Suisse alémanique (bureau, finance, vie à Zurich).
- Allemand standard (Hochdeutsch), orthographe suisse acceptée mais écrire `ß` (l'app accepte « ss » en réponse).
- Phrases courtes, naturelles, qui réutilisent les mots des leçons précédentes (au moins 70 % de mots déjà vus).
- Les traductions françaises doivent être naturelles, pas mot à mot. Ajouter `alt`/`altfr` si plusieurs traductions sont correctes.
- Le dialogue (`story`) : 5 à 7 répliques, 3 questions de compréhension en français, la bonne réponse en `answer` (l'app mélange les options).
- `pairs` (paires minimales) : optionnel, une fois par unité, pour un son difficile (ü/u, ö/o, ch/sch, voyelle longue/courte…).
