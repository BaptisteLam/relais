# Relais, la plateforme : conception

Statut : approche, tarifs et ordre validés le 23 décembre 2026. Complète `docs/design.md`, qui reste valable pour la démo.

Les points marqués **(choix de Claude)** n'ont pas été discutés et peuvent être changés.

## Intention

Transformer la démo en service réellement utilisable : créer un compte, brancher ses webhooks, payer si on en a besoin. D'abord pour appuyer une candidature à un poste IA, ensuite pour rapporter de l'argent.

**L'angle :** Hookdeck et Hook0 proposent déjà un accès MCP. Relais se distingue par une cause appuyée sur des preuves, un score public et une correction que l'humain valide.

## Objectifs

- Un inconnu crée un compte, obtient une adresse, envoie un webhook et le voit arriver chez lui en moins de cinq minutes.
- La démo publique reste ouverte sans compte.
- Un abonnement Stripe change réellement les quotas.
- Un agent IA peut enquêter par MCP, jamais appliquer une correction.

## Hors périmètre

Hébergement chez le client, SSO d'entreprise, transformation des messages par du code client, application mobile.

## Ce qui en ferait un échec

- Perdre un message accepté.
- Servir de relais à des attaques contre des adresses privées ou des tiers.
- Afficher des clients, des chiffres ou une disponibilité inventés.
- Laisser voir les données d'un compte à un autre.

## Approches

| Approche | Compromis | Décision |
|---|---|---|
| Tout sur Cloudflare : D1 pour les comptes, un Durable Object par projet | Un seul fournisseur, continuité avec l'existant ; connexion à écrire | **Retenue** |
| Supabase pour comptes et données, Cloudflare pour livrer | Connexion toute faite ; deux services à payer et à synchroniser | Écartée |

## Tarifs

| | Gratuit | Pro, 19 €/mois | Équipe, 59 €/mois |
|---|---|---|---|
| Messages par mois | 10 000 | 100 000 | 1 million |
| Historique | 3 jours | 30 jours | 90 jours |
| Diagnostics IA par mois | 10 | 100 | 300 |
| Membres | 1 | 1 | 10 |

- Un message compte une fois ; ses nouveaux essais sont gratuits. **(choix de Claude)**
- Quota atteint : les nouveaux messages reçoivent une erreur 429 explicite, ceux déjà acceptés sont livrés. Pas de dépassement facturé par surprise. **(choix de Claude)**
- Le coût réel d'un diagnostic est à mesurer avant d'ouvrir les paiements.

## Étape 1 : le service

**Connexion.** GitHub, avec les droits minimaux (profil et e-mail). Session dans un cookie `HttpOnly`, dont seule l'empreinte est stockée. En local, une connexion de test existe ; elle ne peut pas s'activer en ligne.

**Projet.** Nom, adresse de destination, secret de signature, clés d'accès. Une clé n'est affichée qu'une fois ; seule son empreinte est stockée. Gratuit : 2 projets par compte. **(choix de Claude)**

**Réception.** `POST /api/v1/events` avec la clé d'accès. Corps JSON de 256 Ko au plus. L'en-tête `Idempotency-Key` évite les doublons. Réponse 202 seulement après enregistrement.

**Livraison.** Reprend les garanties du relais actuel : bail, délais croissants avec hasard, mise de côté. Les délais deviennent réalistes : environ 24 h d'essais au total. Signature au format Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`), pour que le client vérifie avec une bibliothèque existante. **(choix de Claude)**

**Protections.**
- HTTPS obligatoire, port 443, sans identifiants dans l'adresse.
- Adresses IP, noms locaux et domaines de Relais refusés ; redirections jamais suivies.
- Réponse lue sur 2 Ko au plus, délai maximal de 10 s.
- L'adresse doit prouver qu'elle attend Relais avant la première livraison : elle renvoie un code de vérification. Sans cela, on pourrait bombarder un tiers. **(choix de Claude)**

**Écrans.** Connexion, liste des projets, création guidée, projet (activité, messages, détail d'un message et de ses essais, relance), réglages (destination, secret, clés, suppression), profil.

**Suppression.** Supprimer un projet efface ses messages. Supprimer son compte efface tout.

## Étape 2 : l'argent

Stripe Checkout et portail client, en mode test. Le plan n'est modifié que par les webhooks Stripe dont la signature est vérifiée. Membres et invitations pour l'offre Équipe. Encaisser réellement exige une entreprise déclarée, des CGV et des mentions légales.

## Étape 3 : l'IA

Diagnostic sur les vraies livraisons, à partir des essais seulement, jamais du contenu des messages sans accord. Score publié sur les 40 cas réservés. Serveur MCP distant : lister, lire, diagnostiquer, proposer. Appliquer une correction demande un clic dans l'interface.

## Étape 4 : la vitrine

Accueil, tarifs, comparatif sourcé et daté, sécurité, documentation, MCP, statut mesuré. Le tableau animé reste la signature ; composants shadcn/ui ; mêmes références Neon et Vercel.

**Direction visuelle (demandée le 23 décembre : « une vraie patte », choix de Claude).** Repérage : Oxide, Resend, Inngest, Trigger.dev, turbopuffer. Les plus marquants ont un objet physique qu'on retient. Celui de Relais : un cube noir à tranches tournantes (demandé le 24 décembre, inspiré du cube de Resend, modélisé à neuf), dont une face porte le logo en cases allumées. Il remplace le rideau de néons. Il tourne quand les messages passent et se bloque quand le fil est coupé ; la case centrale est verte, orange ou rouge selon l'état réel. Les chiffres sont en matrice de points.

**Ajouts pour couvrir les cas d'usage (choix de Claude).** Adresse de réception pour Stripe, GitHub et Shopify ; alertes Slack et Discord ; santé sur 24 h ; recherche ; événement de test libre ; déconnexion de tous les appareils ; palette de navigation.

## Technique

- D1 : comptes, sessions, projets, empreintes des clés, usage mensuel.
- Un Durable Object `Project` par projet : messages, essais, reprises.
- La démo garde ses propres objets et n'est pas touchée.
- Interface en anglais.

## Laissé au constructeur

Organisation du code, détails de mise en page, valeurs exactes des délais.
