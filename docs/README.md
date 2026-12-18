# Des cartes détaillées de votre commune, prêtes à imprimer

**cartes** assemble le plan IGN ou les photographies aériennes sur le territoire d'une commune française, y ajoute ses propres données et la mention des sources, et produit une image prête pour l'imprimeur — de l'A3 posé sur une table à l'affiche de la salle du conseil. Libre et gratuit.

![Extrait d'une carte de Colombiers (Vienne) au zoom 16, avec les points d'apport volontaire de la commune](images/exemple-colombiers.png)

<figure class="presentation">
  <video controls preload="none" poster="videos/cartes-presentation-fr-vignette.jpg" width="1920" height="1080">
    <source src="videos/cartes-presentation-fr-720p.mp4" type="video/mp4" />
    <a href="videos/cartes-presentation-fr-720p.mp4">Voir la vidéo de présentation</a>
  </video>
  <figcaption>L'outil en 75 secondes, sur de vraies cartes de Colombiers.</figcaption>
  <details class="transcription">
    <summary>Transcription de la vidéo</summary>
    <p>La vidéo est muette : ce qu'elle dit est écrit à l'écran, sur de vraies cartes de Colombiers (Vienne). Scène par scène :</p>
    <ol>
      <li><strong>Toute votre commune. Chaque rue lisible.</strong> Les tuiles du Plan IGN se recollent une à une sur Colombiers, jusqu'à 336 tuiles en une seule image : 5 104 × 3 904 pixels, un A0 à 150 dpi, 1,64 m par pixel. La carte se rapproche du bourg, où chaque nom de rue se lit.</li>
      <li><strong>cartes.</strong> Des cartes détaillées de votre commune, prêtes à imprimer. Libre et gratuit, pour les communes de France.</li>
      <li><strong>Une commune. Son contour officiel.</strong> « Colombiers » est tapé dans le champ de recherche. Parmi les communes de ce nom, celle de la Vienne (86081) est choisie, et son contour se trace sur la carte.</li>
      <li><strong>Le format papier choisit le zoom.</strong> Le tableau des dimensions donne, pour chaque niveau de zoom, la taille de l'image et le format papier : un A4 au zoom 13, plus grand qu'un 4A0 au zoom 19. Au zoom 16, la carte fait un A0, 86 × 66 cm à 150 dpi. L'aperçu à l'échelle réelle montre ce que donneront les noms une fois imprimés.</li>
      <li><strong>Cadastre, PLU, risques. En un clic.</strong> Les parcelles cadastrales, le zonage du PLU, le retrait-gonflement des argiles et les courbes de niveau s'empilent sur la carte. Un catalogue de couches ouvertes, et celles de votre commune, par leur adresse.</li>
      <li><strong>Vos données sur la carte. Même une liste d'adresses.</strong> Un fichier de 13 points d'apport volontaire, donnés par leur seule adresse, est géocodé : 8 adresses trouvées, 5 à vérifier. Les points se placent sur la carte, avec une légende par type de déchets. Vos fichiers ne quittent pas votre ordinateur.</li>
      <li><strong>Chaque source citée. Chaque date aussi.</strong> La mention des sources, en bas de la carte : le Plan IGN et ADMIN EXPRESS avec la date de leur mise à jour, les données ajoutées avec celle de leur géocodage, et la date de la carte. Écrites sur la carte, comme la licence l'exige.</li>
      <li><strong>La même carte. Quatre façons de la faire.</strong> La page web : rien à installer, un navigateur suffit, jusqu'à l'A0 pour la plupart des communes. L'application de bureau, pour Windows, macOS et Linux : les très grandes cartes, et le TIFF des imprimeurs. La ligne de commande : pour automatiser, ou faire les cartes de plusieurs communes d'un coup. L'API : pour intégrer cartes à un autre logiciel, sur un serveur que chacun héberge. Toutes produisent exactement la même carte : elles partagent le même code.</li>
      <li><strong>Toute votre commune, sur une seule carte.</strong> Plan IGN et photos aériennes, jusqu'au zoom 19. Cadastre et PLU : parcelles, zonage, prescriptions. Risques : argiles, inondation, cavités… Vos données : GeoJSON ou CSV, avec leur légende. Géocodage : une liste d'adresses suffit. Vos couches : par l'adresse de leurs tuiles, ou en WMS. Aperçu à l'échelle réelle, avant de lancer la génération. Grand format, de l'A3 à l'affiche, TIFF compris. Sources et dates, écrites sur la carte. Sans compte : vos fichiers restent chez vous. Quatre outils : page web, application, commande, API. Libre : code ouvert, licence MIT.</li>
      <li><strong>Générez la carte de votre commune.</strong> Libre, gratuit, sans compte : sebprunier.github.io/cartes. Un QR code mène à la documentation et à la page de génération ; rien à installer, un navigateur suffit. Un projet né à Colombiers (Vienne), code ouvert, licence MIT.</li>
    </ol>
  </details>
</figure>

## Quatre façons de s'en servir

Toutes produisent exactement la même carte : elles partagent le même code de génération.

- **[Page web](https://sebprunier.github.io/cartes/generer/)** — Rien à installer : un navigateur suffit. Pour la plupart des cartes, jusqu'au format A0.
- **[Application de bureau](application-de-bureau.md)** — Pour les très grandes cartes, que le navigateur ne sait pas dessiner, et le format TIFF des imprimeurs. Sur Windows, macOS et Linux.
- **[Ligne de commande](ligne-de-commande.md)** — Pour répéter, automatiser, ou produire les cartes de plusieurs communes d'un coup.
- **[API](api.md)** — Pour intégrer cartes à un autre logiciel : un serveur que chacun héberge où il veut.

## Ce que l'outil fait pour vous

- **Lisible une fois imprimée** — Le zoom se choisit d'après le format papier, et l'aperçu montre les étiquettes à l'échelle réelle avant de lancer la génération.
- **Des données publiques** — Plan IGN, photographies aériennes, cadastre, risques naturels et technologiques : IGN, Géorisques et BRGM, sous licence ouverte.
- **Les licences respectées** — La mention des sources et la date de mise à jour de chaque donnée sont écrites sur la carte, comme la licence l'exige.
- **Vos propres données** — Un fichier GeoJSON ou CSV, avec ses catégories, ses couleurs, ses étiquettes et une légende. Une simple liste d'adresses suffit : l'outil la géocode.
- **Vos fichiers restent chez vous** — Aucun compte : la carte est dessinée sur votre ordinateur, à partir des services publics de données. Seules les adresses que vous choisissez de géocoder sont envoyées, au service de l'IGN.
- **Libre** — Le code est ouvert, sous licence MIT, et chacun peut le relire, l'améliorer ou l'héberger.

## Par où commencer

- **[Prise en main](prise-en-main.md)** — Une première carte en cinq minutes.
- **[Zoom et impression](zoom-et-impression.md)** — La question qui décide de tout le reste : pourquoi le zoom maximal n'est pas le bon choix.
- **[Ajouter des données](donnees.md)** — Les couches publiques à superposer, et les fichiers de la commune.
- **[Problèmes courants](problemes-courants.md)** — Un message d'erreur, une couche absente, une carte trop lourde.
