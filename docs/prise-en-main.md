# Prise en main

**cartes** produit la carte détaillée d'une commune française, prête à imprimer en grand format : le plan IGN ou les photographies aériennes, recadrés sur le territoire de la commune, avec son contour, les données que vous ajoutez et la mention des sources.

L'outil est libre et gratuit. Les données viennent de services publics — IGN, Géorisques — et restent sous leur licence d'origine. Cette page suit la [page web](https://sebprunier.github.io/cartes/generer/), qui ne demande rien à installer ; l'[application de bureau](application-de-bureau.md) reprend exactement la même interface.

## Votre première carte, en cinq minutes

1. **Choisissez la commune.** Ouvrez la [page web](https://sebprunier.github.io/cartes/generer/) et saisissez le nom de votre commune. En cas d'homonymes, la liste indique le département et le nombre d'habitants.

   ![La première étape de la page web : le nom « Colombiers » saisi, et la liste des communes homonymes avec leur département et leur nombre d'habitants](images/captures/generer-1-commune.png)

2. **Réglez la carte** : le fond (plan ou photographies aériennes) et le niveau de zoom. Le tableau des dimensions indique, pour chaque zoom, la taille de l'image et le format papier correspondant. Commencez par le zoom déjà sélectionné.

   ![La deuxième étape : le fond de carte, le niveau de zoom, le format, la résolution et le réglage « Hors de la commune », et au-dessous le tableau des dimensions pour chaque zoom, la ligne du zoom choisi en évidence](images/captures/generer-2-reglages.png)

3. **Ajoutez des données**, si vous le souhaitez : des couches publiques — cadastre, risques — ou vos propres fichiers. Cette étape est facultative ; la page [Ajouter des données](donnees.md) la détaille.

4. **Affichez l'aperçu.** Il montre la commune entière réduite, un extrait à l'échelle réelle, et le poids du fichier. C'est le moment de vérifier que les noms de rue seront lisibles une fois imprimés.

   ![L'aperçu : le poids estimé du fichier, puis à gauche la commune entière réduite et à droite un extrait à l'échelle réelle autour du bourg](images/captures/generer-4-apercu.png)

5. **Générez la carte**, puis téléchargez-la. Le téléchargement des tuiles prend de quelques secondes à quelques minutes selon la taille demandée ; l'avancement s'affiche source par source. Ensuite, « Modifier les réglages » remonte aux réglages en gardant tout, pour une autre carte de la même commune ; « Nouvelle carte » repart de zéro — dans l'application, aussi par le menu Fichier —, en gardant les couches ajoutées par leur adresse.

   ![La dernière étape : la carte générée, avec son poids, ses dimensions et les boutons Télécharger la carte, Modifier les réglages et Nouvelle carte](images/captures/generer-5-carte.png)

## Ce que vous obtenez

Une image — PNG ou JPEG, et TIFF dans l'application de bureau et en ligne de commande — qui porte :

- le **contour de la commune**, tracé d'après les limites officielles d'ADMIN EXPRESS ;
- les **données ajoutées**, avec leurs étiquettes et une **légende**, en bas à gauche ou dans le coin où elle ne cache rien ;
- la **mention des sources** en bas à droite, avec la date de mise à jour de chaque donnée et la date de génération.

![La carte entière de Colombiers au zoom 16, avec son contour, les points d'apport volontaire, leur légende en bas à gauche et la mention des sources en bas à droite](images/exemple-colombiers-entiere.jpg "Colombiers (Vienne) au zoom 16 : 5 104 × 3 904 pixels, soit 86 × 66 cm à 150 dpi. Image réduite ici.")

Cette mention n'est pas décorative : la licence des données impose de citer la source et la fraîcheur de l'information. **Conservez-la si vous recadrez ou retouchez la carte.** Voir [Sources et licences](donnees-et-licences.md).

### Ce qui est hors de la commune

Une carte montre le rectangle qui englobe la commune, et donc une part des communes voisines. Le réglage **Hors de la commune** décide de ce qui en est dessiné :

| Choix | Le fond de carte, hors de la commune | Les couches, hors de la commune |
| --- | --- | --- |
| Tout garder (par défaut) | visible | visibles |
| Couches limitées à la commune | visible : les routes et les bourgs voisins servent de repères | retirées |
| Estomper l'extérieur | sous un voile blanc, encore lisible | sous le même voile |
| Effacer l'extérieur | blanc | effacées |

Vos données, le contour, la légende et la mention des sources restent entiers : un point de collecte juste de l'autre côté de la limite, fréquenté par les habitants, garde sa place. Quand les couches sont limitées à la commune, ou effacées au-dehors, la légende ne nomme que ce qui est dessiné à l'intérieur. Retirer une couche hors de la commune peut cacher ce qui commence juste à sa limite, une zone inondable chez le voisin par exemple : c'est pourquoi tout est gardé par défaut.

## Pour aller plus loin

- [Choisir le zoom et le format papier](zoom-et-impression.md) — la question qui décide de tout le reste
- [Ajouter des données](donnees.md) — couches publiques et fichiers de la commune
- [Application de bureau](application-de-bureau.md), [ligne de commande](ligne-de-commande.md) et [API](api.md) — quand la page web ne suffit plus
- [Comment ça marche](comment-ca-marche.md) — les tuiles, le zoom et l'assemblage, en images
- [Problèmes courants](problemes-courants.md)
