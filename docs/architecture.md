# Architecture — Secret Weekend

> Décisions d'architecture et leurs raisons. La stack est décrite dans `CLAUDE.md`, section 6.

## Secret des affectations (US 3.2)

Décidé le 2026-12-31 : **contrôles d'accès en profondeur et chiffrement au repos**, avec une clé conservée dans Supabase Vault.

### Menace couverte

L'administrateur de l'application gère aussi Supabase, Vercel et le dépôt. Les RLS le bloquent dans l'application, mais pas dans le dashboard Supabase. Le chiffrement évite qu'il découvre les équipes en ouvrant une table, un export ou une sauvegarde.

### Règles

- **Tirage** : exécuté entièrement dans une fonction PostgreSQL, qui ne renvoie que des compteurs. Les affectations en clair ne passent ni par Vercel ni par les logs applicatifs.
- **Stockage** : affectations chiffrées avec `pgcrypto`, dans le schéma `private`, sans aucun droit pour les rôles de l'API. L'ordre des lignes, leurs horodatages et leurs identifiants ne doivent rien révéler.
- **Clé** : générée dans la base et conservée dans Vault. Jamais affichée, commitée, ni copiée dans Vercel. Chaque projet Supabase a la sienne.
- **Lecture** : uniquement la situation de la personne connectée, déduite de `auth.uid()`. Aucune fonction de lecture n'accepte un identifiant d'utilisateur ou d'équipe. L'admin qui participe voit sa propre équipe, comme les autres.
- **Découverte** : `reveal_my_team` renvoie à la personne connectée son année et ses co-équipiers. La base retient seulement qu'une découverte a eu lieu dans la série (`private.draws.revealed`, pour l'US 3.4), sans dire par qui ni quand.
- **Annulation** : `cancel_draw` supprime le tirage et ramène la série en préparation, tant que personne n'a découvert son équipe (US 3.4). Elle ne déchiffre rien et n'indique pas le motif d'un refus. L'écran propose toujours l'annulation d'une série en cours : la masquer après une découverte apprendrait à l'admin quand elle a eu lieu.
- **Salon d'équipe** (US 4.1) : dans `private.team_messages`, l'équipe, l'auteur, l'heure et le texte sont chiffrés ensemble, avec la même clé. Aucune colonne ne distingue les équipes, même sous forme hachée : la base déchiffre les messages de la série et ne renvoie que ceux de l'équipe de la personne connectée. Lire ou écrire dans le salon compte comme une découverte. Le salon est en lecture seule quand la série est terminée.
- **Adresses** : une URL ne contient jamais d'équipe, d'année ou d'heure de dernier message. Deux co-équipiers enverraient la même valeur, visible dans les journaux.
- **Erreurs** : les messages ne contiennent jamais de donnée d'affectation.
- **Épics suivants** : une donnée liée à une équipe (auteur d'un message, dépense, étape) peut trahir sa composition. Chaque US concernée doit la protéger au même niveau.

### Limites acceptées

Le propriétaire du projet Supabase peut toujours contourner le secret volontairement : requête de déchiffrement, usurpation d'un participant, modification du code. La protection vise l'accident et la tentation, pas la tricherie délibérée.

Le dashboard montre aussi le nombre de messages d'une série, leur taille et leur ordre d'arrivée, toutes équipes confondues. Recouper volontairement les journaux de Supabase (heures, tailles des réponses) pourrait faire deviner des équipes.

### À revoir dans l'Épic 7

Un remplaçant lirait les anciens messages de l'équipe qu'il rejoint, car une équipe est identifiée par son année. À confirmer avec l'US 7.1.

### Options écartées

- **RLS seules, sans chiffrement** : les équipes seraient lisibles en clair dans le dashboard.
- **Chiffrement avec un code secret par participant** : résisterait mieux à une tentative délibérée, mais un code oublié peut faire perdre l'accès à l'équipe, et le serveur ne connaîtrait plus les équipes, ce qui compliquerait fortement les épics 4 à 7.
