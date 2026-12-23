# Relais : design

« Relais » est un nom provisoire. Statut : version B retenue, première version construite.

Les points marqués **(choix de Claude)** n'ont pas été discutés et peuvent être changés.

## Intention

Projet de portfolio GitHub pour décrocher un poste IA (ingénieur IA appliquée). Un recruteur doit pouvoir vérifier lui-même, en moins d'une minute, deux promesses :

1. Le relais ne perd aucun message accepté, même quand on provoque une panne.
2. L'IA diagnostique les pannes avec un taux de réussite mesuré et publié, erreurs comprises.

## Objectifs

- Démo publique utilisable sans compte.
- Page publique montrant le score de l'IA et chacune de ses erreurs.
- Interface au niveau d'un vrai SaaS.
- README d'une page : promesse, démo, résultats, limites, choix écartés.

## Hors périmètre

Comptes utilisateurs, facturation, équipes, vraies intégrations Stripe, réparation automatique sans validation humaine (version C, plus tard).

## Ce qui en ferait un échec

- Un score flatteur mais truqué ou trop facile.
- Une IA décorative, qu'on pourrait retirer sans rien perdre.
- Une démo en panne ou à court de budget le jour où un recruteur l'ouvre.

## Approches

| Approche | Compromis | Décision |
|---|---|---|
| A. Relais seul | Simple, mais ne prouve rien en IA | Écartée |
| B. Relais + diagnostic mesuré, l'humain valide | Plus de travail, prouve produit, fiabilité et évaluation | **Retenue** |
| C. L'IA répare seule | Spectaculaire, plus longue et risquée | Plus tard |

## Parcours du visiteur

1. **Accueil** : la promesse, un aperçu animé, un bouton « Casse-le toi-même ».
2. **Tableau de bord** : il envoie des messages, provoque une panne et voit la file se remplir. L'IA affiche cause, preuves et correction. Il clique sur « Appliquer » et la file se vide.
3. **Fiabilité de l'IA** : score, comparaison des versions, liste filtrable des cas et des erreurs.

Chaque visiteur a son espace isolé et temporaire : il ne voit ni ne casse la démo des autres.

## Le relais

- Un message est enregistré durablement **avant** d'être accusé réception.
- États : en attente, en cours, livré, à traiter.
- En échec, nouvel essai avec délai croissant et une part d'aléatoire. Les délais sont raccourcis dans la démo, et l'interface le dit.
- Après le dernier essai, le message passe « à traiter ». Il reste conservé et peut être relancé.
- Garantie : livraison **au moins une fois**. Un identifiant unique permet à la destination d'ignorer les doublons.
- **Perdus** se calcule en comparant le registre des messages acceptés à celui de la destination : tout message accepté qui n'est ni reçu, ni en attente, ni en cours, ni à traiter est perdu. Le compteur n'est jamais écrit en dur.
- Les tests simulent un arrêt aux moments délicats : après l'enregistrement, et après la livraison mais avant sa confirmation.

## Les pannes

Plusieurs causes partagent volontairement le même symptôme, sinon lire le code d'erreur suffirait. **(choix de Claude)**

| Symptôme | Causes possibles |
|---|---|
| Erreur 401 | clé remplacée ; horloge décalée |
| Erreur 500 | bug sur un seul type de message ; panne générale |
| Délai dépassé | destination lente ; messages trop lourds |
| Erreur 4xx | format de données changé ; adresse déplacée |
| Erreur 429 | trop de messages envoyés |

## Le diagnostic IA

- **Entrée** : uniquement ce qu'un vrai opérateur verrait (essais, codes, durées, extraits de réponses, configuration). Jamais le nom de la panne provoquée.
- **Sortie structurée** : cause dans une liste fermée ou « indéterminé », preuves renvoyant à des essais précis, correction proposée.
- Une preuve qui cite un essai inexistant rend le diagnostic invalide.
- **Corrections** : liste fermée définie dans le code. L'IA nomme une cause, le code en déduit la correction, le visiteur l'approuve.
- Le contenu renvoyé par la destination est traité comme une donnée, jamais comme une consigne. Des cas de test contiennent de fausses instructions.
- Si l'IA est indisponible, le relais continue de livrer normalement.

## La mesure

- 120 cas créés par le générateur de pannes : 80 pour mettre au point, 40 gardés à part et utilisés seulement pour le score publié. **(choix de Claude)**
- Le jeu comprend des cas ambigus, où la bonne réponse est « indéterminé ».
- **Point de comparaison obligatoire** : de simples règles `si/alors`, sans IA. Si l'IA ne fait pas mieux, le README le dit.
- Mesures : causes exactes, erreurs affirmées à tort, « indéterminé » justifiés, coût et durée par diagnostic.
- Chaque résultat publié indique le modèle, la version des consignes et la date.
- Limite affichée : les pannes sont simulées, le score ne garantit pas le même résultat en production.

## Direction artistique

Références choisies : neon.com et vercel.com. On reprend des principes, jamais leurs logos, textes ou images.

- **De Neon** : fond noir, fines lignes de grille, titres en deux tons, classement à barres segmentées pour les scores.
- **De Vercel** : police Geist, grands titres légers et serrés, objet éclairé par derrière.
- **Signature de Relais** : un tableau où une case correspond à un message. La lueur derrière prend la couleur de l'état du système.
- Vert, orange et rouge réservés aux statuts, toujours accompagnés d'un texte.
- Animations limitées aux changements d'état, coupées si le visiteur a réduit les animations.
- Composants : shadcn/ui. shadcn.io demande un compte, même pour ses composants gratuits.
- Interface en anglais, README en anglais avec résumé en français. **(choix de Claude)**

## Technique

- React et TypeScript, hébergés sur Cloudflare Workers.
- Un Durable Object par espace visiteur : stockage, file et reprises programmées.
- Pas de base Supabase pour l'instant : chaque espace est isolé et temporaire. Elle deviendrait utile pour un historique commun à tous les visiteurs.
- API Claude pour le diagnostic. Le modèle est choisi en comparant qualité et coût sur les 80 cas de mise au point.

## Budget et abus

- Limites par visiteur et plafond de dépense quotidien pour l'IA.
- Plafond atteint : les règles simples répondent à la place de l'IA, et l'interface le dit.
- Espaces visiteurs supprimés automatiquement après 24 h. **(choix de Claude)**
- Clé API stockée comme secret, jamais dans le dépôt.

## Terminé quand

- Les tests de panne passent à chaque commit avec 0 message perdu.
- Le score sur les 40 cas réservés est publié, à côté de celui des règles simples.
- Le parcours complet fonctionne en ligne, sur ordinateur et mobile.
- Une personne extérieure comprend le projet et provoque une panne sans aide.

## Laissé au constructeur

Durées exactes des reprises, organisation du code, valeurs des limites, couleur d'accent et détails de mise en page.
