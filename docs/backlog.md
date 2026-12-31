# Backlog — Secret Weekend

> Source de vérité des user stories. Priorisation : MUST (MVP) → SHOULD → COULD.

## Épic 1 — Comptes & participants (MVP)

- **US 1.1** : En tant qu'ami invité, je veux créer un compte avec mon email afin d'accéder à l'application.
- **US 1.2** : En tant qu'administrateur, je veux inviter les 12 amis via un lien d'invitation afin de constituer le vivier de participants d'une série.
- **US 1.3** : En tant que participant, je veux renseigner mon profil (prénom, email) afin d'être identifiable dans l'application.

## Épic 2 — Séries (MVP)

- **US 2.1** : En tant qu'administrateur, je veux créer une série (nom, années couvertes, que je peux ajouter ou supprimer avant le tirage) et saisir les dates de début et de fin de chaque week-end, y compris après le tirage, afin de lancer une nouvelle édition.
- **US 2.2** : En tant qu'administrateur, je veux gérer plusieurs séries en parallèle afin de faire coexister plusieurs éditions.
- **US 2.3** : En tant qu'administrateur, je veux suivre le statut d'une série (préparation / en cours / terminée) afin de savoir où elle en est.

## Épic 3 — Tirage à l'aveugle (MVP) ⚠️ cœur du concept

- **US 3.1** : En tant qu'administrateur, je veux lancer le tirage qui répartit les participants en équipes équilibrées (une personne d'écart au plus) et les assigne aux années, à partir de 2 années et 4 participants et avec au moins un participant par année, afin de mettre en place le mécanisme du jeu.
- **US 3.2** : En tant que système, je veux ne jamais afficher au créateur la correspondance équipe ↔ année ↔ membres, afin de préserver le secret. *(Spike d'architecture requis avant implémentation — voir CLAUDE.md section 8.)*
- **US 3.3** : En tant qu'administrateur, je veux voir uniquement un compteur ("12/12 participants assignés, 3 équipes formées") afin de vérifier que le tirage est complet sans rien connaître.
- **US 3.4** : En tant qu'administrateur, je veux pouvoir relancer le tirage tant qu'aucune révélation n'a eu lieu, afin de corriger une erreur.
- **US 3.5** : En tant que participant, je veux découvrir immédiatement après le tirage mon équipe, mes co-équipiers et mon année d'organisation, afin de connaître mon rôle et rien d'autre.
- **US 3.6** : En tant que participant, je veux ne jamais voir la composition des autres équipes ni leur année, afin que le secret soit préservé pour tous.

## Épic 4 — Communication d'équipe (MVP)

- **US 4.1** : En tant que membre d'une équipe, je veux disposer d'un salon privé accessible uniquement à mes co-équipiers, afin de préparer le week-end entre nous.
- **US 4.2** : En tant qu'équipe organisatrice de l'année en cours, je veux publier des annonces aux participants, afin de leur transmettre les consignes.

## Épic 5 — Budget (SHOULD)

- **US 5.1** : En tant qu'organisateur, je veux saisir mes dépenses avec justificatif photo, afin de tenir la comptabilité du week-end.
- **US 5.2** : En tant que participant, je veux voir qui a payé quoi et mon solde, afin de savoir ce que je dois.
- **US 5.3** : En tant que participant, je veux un calcul d'équilibrage (transactions minimales), afin de régler rapidement en fin de week-end.

## Épic 6 — Déroulement du week-end (SHOULD)

- **US 6.1** : En tant qu'équipe organisatrice, je veux créer un planning en étapes verrouillées, afin que les participants découvrent le programme au fur et à mesure.
- **US 6.2** : En tant qu'équipe organisatrice, je veux débloquer chaque étape manuellement ou en programmant une date et heure de déblocage automatique, afin de contrôler le rythme des révélations.
- **US 6.3** : En tant que participant, je veux recevoir une notification quand une étape est débloquée, afin de la découvrir en temps réel.
- **US 6.4** : En tant que participant, je veux recevoir la notification exactement à la date et heure programmées, afin que la révélation se fasse même si les organisateurs sont occupés. *(Incluse dans US 6.2 — même mécanisme.)*

## Épic 7 — Gestion des imprévus (SHOULD)

- **US 7.1** : En tant qu'administrateur, je veux gérer un désistement par remplacement automatique ou suppression simple, sans jamais révéler les équipes, afin de m'adapter à la situation.
- **US 7.2** : En tant que système, je veux notifier chaque équipe "à vous d'organiser dans X mois", afin qu'aucune équipe ne soit prise au dépourvu.
- **US 7.3** : En tant qu'administrateur, je veux ajouter un participant en cours de série, sans révéler les équipes existantes, afin d'intégrer un retardataire ou un remplacement. Un ajout post-tirage ne voit que sa propre situation (équipe rejointe et année, ou statut "non organisateur").

## Épic 8 — Rétrospective & confort (COULD)

- **US 8.1** : En tant que participant, je veux un album photos et notes par édition, afin de garder la mémoire des week-ends passés.
- **US 8.2** : En tant que participant, je veux consulter l'historique des destinations passées, afin de nourrir les idées des futures équipes.
- **US 8.3** : En tant qu'équipe organisatrice, je veux une check-list de préparation (réservations, courses, budget), afin de ne rien oublier.
- **US 8.4** : En tant qu'administrateur, je veux un journal d'audit prouvant que je n'ai jamais accédé aux affectations, afin de garantir la confiance de tous.
- **US 8.5** : En tant que participant, je veux pouvoir noter l'édition après coup, afin d'aider les prochaines équipes.

## Rappels transverses (voir CLAUDE.md)

- La règle d'or (secret de l'admin) s'applique à toutes les US, sans exception.
- Tests de non-fuite obligatoires pour les Épics 3 et 7.
- Mode plan obligatoire avant toute implémentation des Épics 3 et 7.
- Le spike d'architecture (US 3.2) doit être réalisé avant tout code de l'Épic 3.