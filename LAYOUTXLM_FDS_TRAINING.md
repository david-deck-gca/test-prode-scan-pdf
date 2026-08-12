# Annotation et affinage LayoutXLM pour les FDS

## Objectif

Construire un modele LayoutXLM multilingue capable d'extraire des donnees structurees depuis des fiches de donnees de securite (FDS) francaises, anglaises et espagnoles.

## Repartition des donnees

Ne pas utiliser directement le repertoire `test` comme donnees d'entrainement. Conserver un lot de test independant pour l'evaluation finale.

Repartition recommandee, par document et non par page :

- 70 % : entrainement
- 15 % : validation
- 15 % : test final

Un meme produit, fournisseur ou modele de mise en page doit rester dans un seul lot afin d'eviter la fuite de donnees. Chaque lot doit contenir des FDS francaises, anglaises et espagnoles.

## Entites a annoter

Commencer par les entites minimales suivantes :

- `PRODUCT_NAME`
- `SECTION_1`

Etendre ensuite progressivement :

- `SUPPLIER`
- `CAS`
- `SUBSTANCE`
- `CONCENTRATION`
- `UN_NUMBER`
- `ADR_CLASS`
- `HAZARD_CODE`
- `PRECAUTION_CODE`
- `FLASH_POINT`
- `DENSITY`
- `PH`

## Format BIO / IOB2

Annoter les tokens avec le format BIO. La valeur est annotee, sans necessairement annoter son libelle.

```text
Spot       B-PRODUCT_NAME
Primer     I-PRODUCT_NAME
Blue       I-PRODUCT_NAME
(Aerosol)  I-PRODUCT_NAME
```

Un token sans entite recoit le label `O`.

## Preparation des pages

Pour chaque FDS :

1. Convertir chaque page PDF en image.
2. Extraire les mots et leurs coordonnees avec PDF.js, ou avec un OCR si le PDF est numerise.
3. Conserver le texte, les boites englobantes, le numero de page et l'image.
4. Normaliser les coordonnees entre `0` et `1000` pour LayoutXLM.
5. Annoter les mots dans un outil tel que Label Studio.

LayoutXLM attend une image de page, des tokens et les boites englobantes correspondantes.

## Annotation avec Label Studio

Creer un projet de reconnaissance d'entites sur des documents ou images.

Consignes :

- Annoter la valeur complete, par exemple `Spot Primer Blue (Aerosol)`.
- Annoter les titres de rubrique uniquement si leur detection est aussi une tache du modele.
- Utiliser les memes labels pour les trois langues.
- Ne jamais inventer une valeur absente : ne rien annoter dans ce cas.
- Faire verifier une partie des documents par une seconde personne.

## Regle R1 : nom du produit

Avant d'utiliser un modele, appliquer une extraction deterministe dans la rubrique 1. Pour les FDS francaises, rechercher les libelles dans cet ordre :

1. `Nom du produit`
2. `Identificateur de produit`
3. `Nom commercial`

La valeur extraite doit etre situee a droite du libelle ou sur la ligne suivante. Si aucun de ces libelles n'est present dans la rubrique 1, retourner `Non trouve`.

Comme repli, chercher la premiere valeur situee sous le sous-titre `1.1 Identificateur de produit`, jusqu'au sous-titre `1.2` suivant.

## Exemple de donnee d'entrainement

```json
{
  "image": "page-001.png",
  "tokens": ["Nom", "du", "produit", ":", "Spot", "Primer", "Blue"],
  "bboxes": [[...], [...]],
  "labels": ["O", "O", "O", "O", "B-PRODUCT_NAME", "I-PRODUCT_NAME", "I-PRODUCT_NAME"]
}
```

## Affinage

Utiliser `microsoft/layoutxlm-base` pour une tache de classification de tokens. Le modele apprend a reconnaitre les entites dans le texte et la mise en page, quelle que soit la langue du document.

Conserver les regles deterministes dans l'application : elles peuvent identifier les rubriques, valider les formats standardises et completer le modele.

## Evaluation

Mesurer, pour chaque entite :

- Precision
- Rappel
- F1

Examiner en priorite les erreurs sur `PRODUCT_NAME`, ainsi que les confusions entre libelles et valeurs. Evaluer uniquement une fois sur le lot de test final, apres avoir fige le modele.

## Export ONNX

Apres validation, exporter le modele affine avec Optimum au format ONNX. Placer les artefacts du modele dans :

```text
public/models/layoutxlm-fds/
```

L'application Angular pourra ensuite executer le modele localement avec ONNX Runtime Web.

## Pipeline cible

```text
PDF.js -> OCR ONNX si necessaire -> detection des rubriques ->
LayoutXLM NER + regles -> validation -> JSON structure
```

Les regles sont utiles pour les elements tres normalises, tels que les codes H/P, les numeros ONU, les CAS, les pourcentages et les unites. LayoutXLM apporte une meilleure robustesse aux langues et aux variations de mise en page.
