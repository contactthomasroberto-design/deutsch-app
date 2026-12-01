# Deutsch

App web pour apprendre l'allemand, de zéro jusqu'au niveau B1/B2 attendu pour travailler à Zurich.
Pas de compte, pas de pub, rien à installer depuis l'App Store.

**Ouvrir l'app :** https://contactthomasroberto-design.github.io/deutsch-app/

## Installer sur iPhone

1. Ouvre le lien dans **Safari**.
2. Bouton Partager → **Sur l'écran d'accueil**.
3. Lance l'app depuis l'icône : elle s'ouvre en plein écran et fonctionne hors ligne.

Pour une meilleure voix : Réglages → Accessibilité → Contenu énoncé → Voix → Allemand → télécharge une voix « améliorée ».

## Ce qu'il y a dedans

- 39 leçons A1 (312 mots, chacun avec une phrase d'exemple ; 158 phrases à construire ; 157 exercices de grammaire) et 12 dialogues, plus une unité sur la prononciation ; une nouvelle leçon est ajoutée chaque jour (voir `CURRICULUM.md`)
- 14 types d'exercices, dont des exercices de grammaire à trous : reconnaissance, écoute, écriture, genre des noms, paires, phrases à construire, dictée, prononciation, paires minimales, dialogues
- Révision espacée avec l'algorithme FSRS, sprint de 60 secondes, série et objectif quotidiens
- Pourquoi ces choix : voir `METHODE.md`

## Structure

```
index.html  styles.css  app.js  sw.js  manifest.webmanifest
content/index.json          liste des unités
content/units/uNN.json      une unité = 3 leçons + 1 dialogue
tools/validate.py           vérification du contenu
```

La progression est stockée dans le navigateur (localStorage). Exporte-la depuis l'onglet Progrès pour la sauvegarder.
