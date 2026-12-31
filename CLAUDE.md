# CLAUDE.md — Projet Secret Weekend

Ce fichier définit les règles de développement de l'application **Secret Weekend**. Il doit être respecté par toute session de travail. En cas de doute, demander avant de décider seul.

## ⚠️ RÈGLE D'OR — NE JAMAIS ENFREINDRE

L'administrateur (créateur du concept) ne doit **JAMAIS** pouvoir consulter les affectations équipe ↔ année ↔ membres d'une série dont il n'est pas lui-même le membre révélé.

- Aucun endpoint, aucune requête SQL, aucune vue, aucun export ne doit exposer les affectations au rôle admin.
- Les données d'affectation ne doivent jamais apparaître dans les logs, les messages d'erreur, les réponses d'API génériques ou les outils de débogage exposés.
- Interdiction de créer des vues admin "de contrôle" ou des pages de débogage listant les équipes, même protégées par un drapeau de configuration.
- L'admin ne voit que des compteurs agrégés (ex. "12/12 participants assignés, 3 équipes formées").

## ⚠️ DÉPÔT PUBLIC — AUCUNE INFORMATION SENSIBLE

Le dépôt GitHub (`vano00/Secret`) est **public**. Tout ce qui est commité est lisible par n'importe qui, y compris dans l'historique.

- Ne jamais commiter de clé (API, SSH, `service_role` Supabase, Resend…), mot de passe, jeton, chaîne de connexion ou fichier `.env*` contenant de vraies valeurs.
- Ne jamais commiter de données personnelles ou réelles : prénoms et emails des participants, liens d'invitation, affectations, justificatifs, exports de base. Utiliser des données fictives dans les tests, les seeds et la documentation.
- Avant chaque commit, relire le diff complet pour vérifier l'absence de ces informations. En cas de doute, ne pas commiter et demander.
- Si un secret a été poussé, le considérer comme compromis : prévenir immédiatement le développeur et le révoquer. Le supprimer dans un nouveau commit ne suffit pas.

## 1. Le produit en une phrase

Application web pour organiser des week-ends surprises entre 12 amis : chaque année, une équipe d'organisateurs (tirée au sort, inconnue des autres) prépare un week-end que les participants découvrent au fur et à mesure. L'admin lance le tirage mais ne doit pas connaître le résultat.

## 2. Règles métier fondamentales

- **Tirage** : lancé par l'admin ; répartit les participants en équipes équilibrées (une personne d'écart au plus) et assigne chaque équipe à une année. Possible à partir de 2 années et 4 participants, avec au moins un participant par année, sans maximum. Aucun humain ne voit la table complète des affectations.
- **Révélation** : chaque participant découvre immédiatement après le tirage uniquement sa propre équipe, ses co-équipiers et son année d'organisation. Il ne voit jamais les autres équipes ni leur année.
- **Séries multiples** : plusieurs séries (éditions) peuvent coexister en parallèle ; toutes les données sont cloisonnées par série.
- **Comptes** : inscription par lien d'invitation ; profil minimal (prénom, email). Pas de collecte d'allergies ni de contraintes.
- **Déblocage des étapes** : manuel par l'équipe organisatrice, ou programmé à une date et heure précises (le déblocage automatique doit être fiable, indépendant de la présence des organisateurs).
- **Imprévus** : l'admin peut gérer un désistement (remplacement automatique ou suppression simple) et ajouter un participant en cours de série, sans jamais révéler les affectations existantes. Un ajout post-tirage ne voit que sa propre situation.
- **Budget** : saisie des dépenses avec justificatif photo, soldes par participant, calcul d'équilibrage à transactions minimales.

## 3. Priorisation du backlog

| Priorité | Épics | Points |
|---|---|---|
| MVP (MUST) | 1. Comptes & participants · 2. Séries · 3. Tirage à l'aveugle · 4. Communication d'équipe | 45 |
| SHOULD | 5. Budget · 6. Déroulement du week-end · 7. Gestion des imprévus | 26 |
| COULD | 8. Rétrospective & confort | 10 |

Le backlog détaillé (user stories) se trouve dans `docs/backlog.md` ; les décisions d'architecture dans `docs/architecture.md`. Les consulter avant toute implémentation.

## 4. Méthode de travail

- **Une user story à la fois** : implémenter uniquement l'US demandée, jamais un lot. Ne pas "anticiper" les US suivantes ni créer des structures non requises (YAGNI strict).
- **Mode plan obligatoire** pour toute US de l'Épic 3 (tirage) et 7 (imprévus) : proposer l'approche et attendre la validation avant d'écrire du code.
- **Commits petits et atomiques** : un commit par US, message au format `US X.Y : description`. Les choix de sécurité de l'Épic 3 doivent être expliqués dans le message de commit.
- **Une branche courte par US** : créée depuis `main` et nommée `us-X.Y-description` (ex. `us-1.1-inscription`). La pousser pour tester sur la prévisualisation Vercel, puis la fusionner dans `main` une fois les tests passés, et la supprimer. Pas de branche `develop` permanente. Tout push sur `main` est déployé automatiquement en production.
- **Pas de refactoring non demandé** : ne pas réorganiser le code existant sans y avoir été invité.
- En cas d'ambiguïté dans une US : poser **une** question claire plutôt que de deviner.

## 5. Tests — obligatoires

- Chaque US est livrée avec des tests couvrant le chemin nominal et les cas d'erreur.
- **Tests de non-fuite (Épics 3 et 7)** : pour chaque route de l'application, un client authentifié avec le rôle admin ne doit jamais recevoir de données d'affectation (équipe, année, membres) d'une série où il n'est pas lui-même participant révélé. Écrire ces tests systématiquement, y compris pour les routes ajoutées plus tard.
- Tests de permissions : un participant d'une équipe A ne doit jamais accéder aux données de l'équipe B, ni aux étapes verrouillées, ni au salon d'une autre équipe.
- Tests du planificateur : le déblocage programmé se déclenche à la date et heure exactes (fuseau Europe/Zurich).
- Ne jamais marquer une US comme terminée si les tests ne passent pas.

## 6. Stack technique

**Stack minimaliste, optimisée pour un coût d'exploitation quasi nul (tiers gratuits uniquement pour 12 utilisateurs). Ne pas dévier sans décision explicite.**

| Couche | Choix | Rôle |
|---|---|---|
| Framework | **Next.js (App Router) full-stack, TypeScript** | Frontend + API routes dans un seul projet |
| Style | **CSS simple + variables CSS** | Styles globaux partagés, sans framework (voir section 11) |
| Base de données | **PostgreSQL via Supabase** | Données + Row Level Security (RLS) |
| Auth | **Supabase Auth** | Inscription, connexion, sessions (US 1.1) |
| Storage | **Supabase Storage** | Justificatifs photo, albums (US 5.1, 8.1) |
| Hébergement | **Vercel (tier gratuit)** | Déploiement, Vercel Cron pour les tâches programmées |
| Jobs programmés | **Vercel Cron + pg_cron Supabase** | Déblocages automatiques (US 6.2), rappels (US 7.2) |
| Emails | **Resend (3 000/mois gratuits)** | Invitations, notifications, rappels |

- **TypeScript de bout en bout** : un seul langage, types partagés entre front et back.
- **Row Level Security obligatoire** : les règles "un participant ne voit que son équipe" doivent être appliquées au niveau RLS Supabase en plus des contrôles applicatifs (défense en profondeur pour la règle d'or).
- **Deux projets Supabase gratuits, jamais de branches Supabase (payantes)** :
  - `secret-dev` (créé) : développement local et prévisualisations Vercel, données fictives uniquement.
  - `secret-prod` (en service) : production (`main`), données réelles.
  - Ne jamais utiliser les clés ou l'URL de `secret-prod` en local ou en prévisualisation. Appliquer chaque migration d'abord sur `secret-dev`, puis sur `secret-prod` une fois l'US validée et **avant** de fusionner dans `main`.
- **Pas de WebSocket** : polling simple (10 s) pour la messagerie et les notifications. 12 utilisateurs max.
- Temps : stocker en UTC, afficher en Europe/Zurich.

## 7. Conventions de code

- Langue du code, des commentaires et des noms : **anglais** ; langue de l'interface utilisateur : **français**.
- Structure : conventions Next.js App Router (app/, composants serveur par défaut, API routes sous app/api/).
- Migrations de base de données versionnées (Supabase migrations), jamais de modification de schéma à la main.
- Secrets et clés uniquement via variables d'environnement Vercel/Supabase — jamais dans le code, jamais dans les logs.
- Privilégier les dépendances matures et peu nombreuses ; justifier toute nouvelle dépendance dans le commit.

## 8. Décision d'architecture — le secret de l'admin

**Décision prise le 2026-12-31 (US 3.2), immuable sauf décision explicite du développeur : contrôles d'accès en profondeur et chiffrement au repos.**

- Le tirage s'exécute entièrement dans PostgreSQL et ne renvoie que des compteurs.
- Les affectations sont chiffrées dans le schéma `private`, sans aucun droit pour les rôles de l'API. La clé est générée dans la base et conservée dans Supabase Vault, jamais dans le code ni dans Vercel.
- La seule lecture possible renvoie la situation de la personne connectée (`auth.uid()`), sans paramètre d'utilisateur ou d'équipe.

**Justification** : les RLS seules laisseraient l'admin, propriétaire du projet Supabase, lire les équipes en clair dans le dashboard. Le chiffrement écarte l'accident et la tentation. Un contournement délibéré reste possible et cette limite est acceptée : l'empêcher exigerait un code secret par participant, trop fragile et trop coûteux pour les épics 4 à 7.

Détails et règles à respecter : `docs/architecture.md`.

## 9. Choix de simplicité assumés (MVP)

- **Pas d'intégration de paiement** : l'équilibrage calcule qui doit quoi ; les règlements se font hors app.
- **Pas de réservations intégrées** (hôtels, restaurants) : hors périmètre.
- Un seul projet (Next.js), un seul déploiement (Vercel), une seule base (Supabase).

## 10. Interdictions explicites

- Créer un endpoint, une vue ou un script qui liste les affectations complètes d'une série.
- Logger le contenu des affectations, même en mode debug.
- Afficher la composition des autres équipes à un participant.
- Stocker des secrets en clair dans le code ou les fichiers de configuration versionnés.
- Contourner ou désactiver les politiques RLS, même temporairement pour déboguer.
- Installer des dépendances sans le valider au préalable si la commande le demande.
- Supprimer ou écraser des données de séries existantes sans demande explicite.

## 11. Design — consignes

- Pas de design system complet ni de bibliothèque de composants externe.
- Utiliser du CSS simple avec des variables CSS (custom properties) définies dans un fichier unique (ex. `styles/variables.css`).
- **Mobile-first** : l'app sera principalement consultée sur téléphone pendant l'événement.
- Charte visuelle minimale, définie une seule fois dans les variables CSS :
  - Couleur principale : `#2E7D32` (vert)
  - Couleur d'accent : `#F9A825` (jaune ambre)
  - Fond : `#FAFAFA`, texte : `#212121`
  - Police : `system-ui, sans-serif`
  - Rayon de bordure : 8px, ombres discrètes
- Réutiliser les mêmes classes et les mêmes styles entre tous les écrans : pas de styles dupliqués en inline ni redéfinis par page.
- Composants visuels communs (bouton, carte, champ de formulaire, badge) : définis une fois en CSS global, réutilisés partout.
- Rester léger : aucune dépendance ajoutée uniquement pour le style (pas de UI kit, pas de framework CSS lourd).