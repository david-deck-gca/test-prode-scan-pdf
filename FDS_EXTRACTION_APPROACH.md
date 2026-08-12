# Extraction de donnees de FDS avec ONNX

## Objectif

Extraire de maniere fiable des donnees structurees depuis une fiche de donnees de securite (FDS), y compris la rubrique 3 relative a la composition.

ONNX est un format d'execution de modeles. Il ne remplace pas, a lui seul, la lecture du PDF, l'OCR ou la validation des donnees extraites.

## Architecture recommandee

1. Extraire le texte natif du PDF avec `pdfjs-dist`.
2. Conserver le texte, les coordonnees, les lignes, les tableaux et le numero de page.
3. Pour les PDF numerises, executer un OCR exporte au format ONNX.
4. Identifier les rubriques FDS avec des regles robustes, notamment les rubriques 1 a 16.
5. Extraire les valeurs avec des regles par rubrique et un modele NER specialise.
6. Valider les valeurs, leurs unites et leurs formats avant de les publier dans le JSON.

## OCR ONNX

Les PDF sans couche texte doivent etre traites par un moteur OCR. Un pipeline OCR comporte generalement :

- Un modele de detection des zones de texte.
- Un modele de reconnaissance de texte.
- La reconstruction des lignes et tableaux a partir des positions detectees.

Des familles comme PaddleOCR / PP-OCR ou DocTR peuvent etre exportees ou executees avec ONNX selon le modele choisi.

## Reconnaissance des rubriques

Les FDS europeennes suivent une structure standardisee. Les regles doivent reconnaitre les variantes telles que :

- `RUBRIQUE 3 : COMPOSITION/INFORMATIONS SUR LES COMPOSANTS`
- `SECTION 3 - COMPOSITION`
- Les variantes dues a l'OCR, aux accents et a la mise en page.

Un classifieur ONNX peut servir de secours si le titre de rubrique est incomplet ou mal reconnu, mais les regles de titres sont normalement plus fiables et plus explicables.

## NER : reconnaissance d'entites nommees

NER signifie *Named Entity Recognition*, soit reconnaissance d'entites nommees.

Un modele NER identifie une valeur dans le texte et lui attribue un type. Pour une FDS, les entites utiles sont notamment :

- `SUBSTANCE` : Acetone
- `CAS` : 67-64-1
- `CONCENTRATION` : 20-25 %
- `UN_NUMBER` : UN 1950
- `HAZARD_CODE` : H222
- `PRECAUTION_CODE` : P210
- `TEMPERATURE` : -41 degC
- `DENSITY` : 0,832
- `SUPPLIER` : Akzo Nobel

Le modele doit idealement etre entraine sur des FDS puis exporte en ONNX. Des modeles de type LayoutLMv3 ou LayoutXLM sont adaptes lorsque la position visuelle du texte et les tableaux comptent autant que les mots.

## Regles par rubrique

Les donnees normalisees doivent etre extraites par des regles deterministes avant ou apres le NER :

- Rubrique 2 : pictogrammes, mentions de danger H et conseils de prudence P.
- Rubrique 3 : nom de substance, CAS, CE, REACH, concentration et classification.
- Rubrique 9 : aspect, couleur, odeur, pH, point eclair, point d'ebullition, densite, viscosite et solubilite.
- Rubrique 10 : conditions et matieres a eviter.
- Rubrique 14 : numero ONU, designation de transport, classe ADR et etiquettes.

Les expressions regulieres sont particulierement efficaces pour les formats standardises : codes H/P, numero ONU, CAS, pourcentages et unites.

## Validation et sortie JSON

Chaque valeur doit inclure, si possible :

- La valeur normalisee.
- Le texte source.
- La page et la rubrique d'origine.
- Le score de confiance du modele lorsqu'un modele est utilise.

Verifier les formats et les unites avant de produire le resultat. Si aucune valeur n'est validee, retourner exactement `Non trouve` pour le libelle correspondant.

## Pipeline cible

`PDF.js -> OCR ONNX si necessaire -> detection des rubriques -> regles + NER ONNX -> validation -> JSON structure`

Cette approche hybride est plus fiable qu'un modele ONNX generique seul, notamment pour les tableaux de composition de la rubrique 3.
