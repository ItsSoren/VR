# Refonte des ateliers de Gorilla Lab

Le parcours de référence part d’une carte vierge. On trace une passerelle courbe, on lui donne un revêtement céramique, on pose de l’eau autour et on vérifie les raccords en coupe et en jeu. Dans l’atelier des modèles, le même vocabulaire sert à créer un objet saisissable, à régler sa prise, puis à l’insérer dans la carte.

## Rôle de chaque atelier

L’atelier des modèles construit la géométrie depuis des esquisses et gère les pièces de la structure. L’atelier des cartes place les instances dans le monde, les ajuste et permet de vérifier collisions, échelle et rendu. Une structure placée peut revenir vers l’atelier des modèles, puis revenir à la même carte avec sa transformation. En carte, le mode de redimensionnement de texture appartient à l’instance : suivre le modèle, étirer les motifs ou garder leur taille dans le monde.

Les outils de transformation agissent sur la sélection. Le point de départ se sélectionne comme un élément de la scène, puis se déplace avec les poignées de l’outil général.

## 1. Lire et inspecter la scène

- Projeter la géométrie des modèles dans le plan. Garder le quadrillage, les repères et le placement sur un plan redimensionnable à la souris ou au clavier.
- Ajouter une coupe d’aperçu à position réglable dans les deux ateliers. La coupe doit respecter la sélection des faces visibles et rester un réglage de vue.
- En complément de la coupe, ajouter masquer la sélection, isoler la sélection, tout réafficher et afficher une pièce temporairement en transparence. Appliquer la même logique à la hiérarchie dans les deux ateliers.
- Valider avec une passerelle courbe et un volume d’eau en vue côte à côte, puis sélectionner une pièce derrière le mur en vue coupée.

## 2. Construire à partir d’une esquisse

- Mettre **Créer** en tête des outils. Le premier choix est **Esquisse**, **Sol / Eau** ou **Bibliothèque**. La bibliothèque contient les modèles déjà enregistrés. Les primitives restent des points de départ dans la palette, avec des intitulés complets.
- Réutiliser l’éditeur de profil existant pour tracer sur le sol, un plan vertical ou une face plane. Exposer l’accrochage, les dimensions, le miroir et la fermeture du profil.
- Commencer par extrusion, révolution et balayage d’un profil sur un chemin. Donner aux opérations modifiables un aperçu avant validation. Ajouter ou retirer de la matière dans une étape dédiée au calcul des solides et à la reconstruction de leurs collisions.
- Pour une forme composée, garder une liste d’opérations rééditables, avec une annulation par geste. Conserver un maillage utilisable en jeu et à l’export. La création depuis une esquisse doit fonctionner aussi avec une carte plus ancienne.
- Pour un modèle saisissable, séparer la forme, le point de prise et les réglages de collision. Les comportements d’objet s’attachent ensuite à cette géométrie.

## 3. Organiser les propriétés autour de la sélection

- **Construction** regroupe la géométrie, le type Sol / Eau, les matériaux et la végétation quand elle s’applique. Le type choisi fait apparaître le relief ou les paramètres de l’eau.
- **Comportement** regroupe les collisions, la physique et les interactions applicables à la sélection.
- **Scène** contient l’éclairage, l’audio et les entités. Les tracés de circulation deviennent une option experte liée à une entité ou à un objet mobile.
- **Sortie** donne accès à Jouer et Exporter. Garder la hiérarchie disponible pendant l’édition.

## 4. Concevoir et réutiliser les matériaux

- Livrer cinq préréglages à comportement distinct : béton mat, céramique vernie, métal brossé, caoutchouc et verre.
- Permettre de dupliquer et nommer un matériau. Régler la teinte, la rugosité, la métallité, la profondeur du vernis et sa rugosité. Afficher l’opacité pour les matériaux qui la prennent en charge.
- Garder l’import des textures et normal maps. Partager le rendu entre aperçu, jeu et ateliers. Embarquer les matériaux utilisés dans le fichier de carte. Reprendre les anciens indices de matériau à l’import.
- Vérifier les différences avec une lumière rasante et comparer la même pièce dans l’atelier et en jeu.

## 5. Texturer sur le modèle et poser des stickers

- Dans **Texturer**, modifier le matériau, la projection, la répétition et l’orientation avec un aperçu immédiat sur le modèle 3D sélectionné. Les réglages de projection plus fins restent accessibles dans ce même espace. La rotation et le zoom du modèle permettent de vérifier les raccords et l’échelle réelle des motifs.
- Ajouter **Stickers** dans l’atelier des modèles. Importer une image avec transparence, puis la poser sur la surface par clic. Régler la taille, la rotation, l’opacité et l’ordre des calques. Utiliser le même outil pour des panneaux, des logos, des graffitis ou des traces.
- Pour une image à fond uni, permettre de prélever la couleur à retirer, ajuster la tolérance et vérifier le contour en aperçu avant d’appliquer le détourage. Conserver la transparence d’origine des images qui la possèdent.
- Peindre directement sur le modèle ou retoucher un calque de sticker avec pinceau, gomme et annulation. Garder les calques éditables et inclure leurs images avec le modèle lors du placement dans une carte, de l’export et de la réimportation.
- Valider en posant un logo transparent et un panneau à fond uni sur un mur texturé, en retouchant le sticker au pinceau, puis en contrôlant les contours et les raccords dans l’atelier et en VR.

## 6. Créer des générateurs de décors

- Créer une bibliothèque de **générateurs**, à la manière de plugins réutilisables. Un générateur associe des modèles ou modules à des règles que le créateur règle dans l’atelier. Un générateur simple peut aligner des façades. Un générateur complexe peut composer des pièces, couloirs et éclairages de type backrooms.
- Dans l’atelier des cartes, délimiter une zone et lui appliquer un générateur. L’éditeur de règles choisit les assets disponibles, leurs poids, l’espacement, les orientations, les raccords, les éléments obligatoires et les zones à garder libres. Prévoir des réglages avancés par catégorie de décor.
- Afficher un aperçu avant de créer les pièces, avec la possibilité de reproduire la même disposition grâce à une graine. Regrouper le résultat pour pouvoir le régénérer, l’annuler en un geste ou transformer le groupe en pièces éditables. Conserver le reste de la carte pendant une régénération.
- Valider avec deux générateurs partageables, un quartier de façades et un labyrinthe intérieur. Vérifier la reproduction à graine identique, la variation avec une autre graine et les raccords de circulation en jeu.

## 7. Relier plusieurs cartes et définir les transitions

- Regrouper plusieurs cartes dans un projet. Pour chaque lien, choisir une carte de destination et un repère d’arrivée avec position et orientation. Prévoir aussi la téléportation vers un repère de la carte actuelle.
- Configurer le déclenchement dans l’atelier des cartes : portail visible, entrée dans une zone discrète ou interaction. Régler la transition, par exemple un fondu, un effet de portail ou un passage conçu pour se faire oublier. Le mode discret doit pouvoir précharger la destination avant le franchissement.
- Définir les règles de retour et les éléments qui suivent le joueur entre les cartes, comme ses réglages ou les objets prévus par le projet. Gérer les liens manquants et prévoir une remise en état sûre si le chargement échoue. Inclure les liens et destinations dans l’export du projet.
- Valider avec deux cartes, un portail à l’aller et un passage discret au retour. Vérifier le point d’arrivée, l’absence de renvoi en boucle et le fonctionnement d’un aller-retour après réimportation. Vérifier le comportement en VR et en room partagée.

## Disponible en R97

- Le plan et la coupe 3D servent à lire la scène. Les commandes de visibilité des ateliers masquent ou isolent les éléments dans l’aperçu.
- L’outil **Esquisse** propose **Extrusion**, **Révolution** et **Balayage**. Pour le balayage, dessine le **Profil**, puis le **Trajet** dans le plan X/Z. Le profil reste vertical le long du trajet. Réouvre l’esquisse pour retoucher les deux tracés.
- Les structures statiques balayées avec collision automatique utilisent des volumes par segment. Cela laisse de l’espace à l’intérieur des virages. Un profil concave peut être simplifié par ces volumes, et les objets saisissables conservent leur collision de modèle.

## Disponible en R98

- Dans un modèle de type **Structure**, sélectionne le volume de base et choisis une seconde pièce dans **Opérations de solide**. **Ajouter** fusionne le volume. **Retirer** le soustrait.
- L’opérande reste enregistré dans le modèle. Tu peux reprendre ses dimensions et sa transformation, inverser l’opération ou le restaurer comme pièce autonome. L’annulation permet aussi de revenir à l’étape précédente.
- Les collisions automatiques des structures statiques respectent les ouvertures. Les découpes alignées sur les axes suivent leurs bords, tandis que les surfaces obliques ou courbes sont approximées par des volumes.
- Les ouvertures d’un modèle existant suivent ses transformations lorsqu’il est placé dans une carte.

## Disponible en R99

- Dans **Texturer** pour une pièce de modèle ou **Matériaux** pour une pièce de carte, choisis béton mat, céramique vernie, métal brossé, caoutchouc ou verre. Tu peux aussi partir d’un matériau neutre.
- Règle la teinte, la rugosité, la métallité, le vernis, la rugosité du vernis, le brossage et l’opacité. L’import de textures et les réglages de projection restent disponibles.
- Nomme le matériau et enregistre-le dans **Mes matériaux** pour le réutiliser dans les deux ateliers. Chaque pièce reçoit sa propre copie des réglages.
- Le JSON de la carte ou du modèle conserve les réglages appliqués. Tu peux partager la carte avec un joueur qui ne possède pas ta bibliothèque locale. Les images restent attachées à leurs surfaces via les contrôles de texture existants.

## Disponible en R99.1

- **Transparence** dans la hiérarchie des deux ateliers allège la sélection et permet de viser les pièces derrière. La sélection reste récupérable dans la liste. **Tout afficher** rétablit l’aperçu.
- L’atelier des cartes réunit dans **Créer** la **Bibliothèque**, les **Formes**, le **Sol**, l’**Eau** et le raccourci vers l’atelier d’esquisse.

## Disponible en R100

- Dans **Texturer → Stickers**, importe un PNG, un WebP ou un JPEG, puis clique sur une face visible. L’alpha est conservé. Pour un fond uni, sélectionne sa couleur et règle la tolérance avant l’import.
- Chaque pièce peut recevoir jusqu’à quatre stickers. Tu peux modifier leur largeur, leur angle et leur opacité, changer leur ordre ou les retirer. Ils suivent les transformations de la pièce et sont conservés dans le JSON du modèle et de la carte.
## Disponible en R100.1

- **Peindre en 3D** ajoute un calque sur la pièce qui conserve le matériau et les textures de base. La gomme enlève l’encre et un geste correspond à une annulation. **Retoucher en 3D** applique ces outils à l’image du sticker sélectionné.
- **Texture de base** permet d’importer une image et de régler sa projection, sa répétition et son angle dans la vue du modèle. La retouche d’image en 2D et les décalages restent accessibles dans les réglages avancés.
- Le détourage d’un sticker affiche la transparence avant la pose. Clique dans l’image pour prélever la couleur à retirer, puis ajuste la tolérance.

## Disponible en R101

- **Atelier des cartes → Créer → Générateurs** ouvre la bibliothèque. Les recettes **Rue des façades** et **Labyrinthe de bureaux** peuvent être modifiées, mémorisées ou exportées en JSON.
- Dessine la zone et les espaces à dégager sur le plan, choisis les modèles de ta bibliothèque ou ajoute une pièce de la carte. Règle le rôle des pièces, leur fréquence, leurs orientations possibles et les modules obligatoires. La graine permet de rejouer la même génération.
- La création laisse des pièces ordinaires et sélectionnables. Rouvre un groupe pour régénérer ses pièces sans modifier le reste de la carte. **Détacher les pièces** les conserve et retire leur lien avec la recette. Chaque opération s’annule en un geste.

## Disponible en R102

- **Atelier des cartes → Créer → Projet et liaisons** permet de regrouper jusqu’à douze cartes et de choisir celle de départ. Le JSON du projet inclut les cartes, leurs repères et leurs liaisons.
- Une pièce peut devenir un portail visible, un passage invisible ou une commande à utiliser. Les destinations comprennent la carte actuelle, son point de départ ou un repère avec position et orientation. Choisis un fondu ou un passage instantané. Le mode discret prépare en avance les cartes déjà chargées en mémoire et réchauffe les premières textures près de l’arrivée.
- Les passages automatiques se réarment une fois le joueur sorti de la zone d’arrivée. Les réglages du joueur restent actifs. En solo, une option de liaison emporte les objets tenus du catalogue, hors accessoires propres à la carte.
- Les transferts entre cartes se jouent en solo. La synchronisation d’un changement de carte pour les participants d’un salon reste à réaliser.

## Disponible en R103

- Quand l’hôte franchit une liaison entre cartes du projet, le salon suit vers le repère choisi. Les invités reçoivent la destination par le transfert habituel du salon, même sans posséder le projet. Un passage local affecte seulement le joueur qui le déclenche.
- Le passage entre cartes se déclenche côté hôte. Une destination indisponible laisse le salon sur la carte précédente. Le point de départ de la carte reste celui défini dans l’atelier.
- Les objets de catalogue tenus par l’hôte peuvent suivre selon le réglage de la liaison. Les objets des invités sont reconstruits avec la nouvelle carte.

## Disponible en R104

- **Ateliers_R104.gorilla.json** est un projet de validation à importer dans l'atelier. Il relie un bassin avec passerelle balayée à une galerie procédurale, avec un mur percé, une gourde et des stickers embarqués.
- La liste **Ateliers_R104_essais.md** propose 24 vérifications. Les cartes et recettes restent éditables dans les ateliers.
- Les petites rides de l'eau croisent leurs directions et se déforment progressivement. L'écume utilise un bruit spatial continu pour éviter les motifs réguliers.

## Validation du flux complet

- Tracer la passerelle, éditer un angle, contrôler les raccords de collision, sauvegarder et rouvrir.
- Créer un objet à partir d’une esquisse, lui attribuer une finition et le saisir en jeu.
- Régler le partage du plan, passer en coupe, puis jouer la carte avec sa géométrie complète.
- Réimporter la carte avec ses matériaux dans un profil de navigateur vierge.
- Texturer le mur, y poser un sticker retouché à la main, puis utiliser ce modèle dans une zone générée.
- Relier cette zone à une seconde carte, publier le projet et parcourir les deux directions en VR.
