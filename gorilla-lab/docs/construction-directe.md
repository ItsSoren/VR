# Foundry R108 — Construction directe

Dans l'atelier de modèles, sélectionner ou créer un modèle, puis cliquer **Construire** (8).
Le volume se construit dans la scène principale et reste éditable après validation. Les pièces
déjà créées avec l'ancien profil conservent leur éditeur. Un cube peut être converti depuis
**Modifier les faces en 3D**.

- L : ligne. Cliquer les sommets et revenir au premier point (ou Fermer contour). Sur une face
  sans trou, une ligne reliant deux arêtes peut la partager en deux faces.
- R : rectangle, deux coins. Entrer largeur ; hauteur pour des dimensions exactes.
- C : cercle, centre puis rayon. A : arc par trois points ; poursuivre le contour avec L.
- P : pousser/tirer. Sélectionner une face, déplacer la souris, cliquer ou entrer une distance
  signée. Un contour intérieur peut produire une saillie ou une poche.
- O : décalage intérieur d'une face ; distance positive.
- S : mise à l'échelle d'une face ; facteur ou déplacement de souris.
- E : effacer une face. V : sélection.
- Ctrl Z / Ctrl Y : historique de la session. Échap : annuler l'action en cours.
- Clic droit glissé : orbite. Bouton du milieu : déplacer la vue. Molette : zoom.
- Mesures en m, cm ou mm ; si la pièce a déjà été mise à l'échelle, les mesures correspondent
  aux unités locales de cette pièce. Maj pendant le tracé verrouille une direction du plan.
- Utiliser le modèle : valide la session dans le brouillon. Enregistrer : sauvegarde pour le jeu.

Les nouveaux profils sont des maillages de faces polygonales sérialisés dans le JSON.
Les contours doivent être simples et plans. Les arcs sont échantillonnés en 16 segments
et les cercles en 32, afin de rester adaptés au jeu. Une extrusion négative sur une face peut
former une poche ; elle ne réalise pas encore une soustraction traversante automatique ni
une résolution générale des intersections entre solides. Pour les structures, les outils
booléens de Foundry restent disponibles après la session. Les surfaces ouvertes ne sont pas
des volumes étanches et peuvent ne pas avoir de collision fiable. Les anciens profils
(extrusion, balayage et révolution) sont préservés et continuent à être éditables.

## Vérification manuelle

1. Créer un rectangle au sol, P, tirer vers le haut, vérifier les six faces.
2. Dessiner un rectangle plus petit sur sa façade, P, tirer vers l'extérieur.
3. Sélectionner le dernier capuchon, S, réduire son échelle.
4. Dessiner un contour intérieur sur une face, P, entrer -5 cm pour creuser.
5. Annuler/rétablir, sauvegarder, recharger et réouvrir Modifier les faces en 3D.
6. Utiliser un ancien profil de révolution et confirmer qu'il reste modifiable.
7. Placer un modèle fermé dans une carte et vérifier le rendu et les collisions.
