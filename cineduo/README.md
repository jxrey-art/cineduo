# CinéDuo

Regarder une vidéo YouTube à plusieurs, synchronisés, avec un chat en direct.
Interface en français, anglais et espagnol. HTML, CSS et JavaScript sans framework, Supabase et Vercel.

## Ce que vous devez fournir

1. Un projet **Supabase** (offre gratuite suffisante) : son URL et sa clé publique (`anon` ou `publishable`).
2. Un compte **Vercel** pour la mise en ligne.

La clé `service_role` / `secret` n'est **jamais** nécessaire. Ne la mettez nulle part.

## Installation

Node.js 20 ou plus récent. Aucune dépendance à installer : `supabase-js` est chargé depuis jsDelivr (version fixée).

## Configuration de Supabase

1. Créez un projet sur supabase.com.
2. **Authentication → Sign In / Providers** : activez **Allow anonymous sign-ins**. Sans cela, personne ne peut entrer.
3. **Initialisation de la base** : ouvrez **SQL Editor**, collez tout `database/schema.sql`, puis **Run**.
   Le script peut être relancé sans risque. Il crée les tables, les fonctions, la sécurité (RLS),
   la diffusion temps réel et le nettoyage automatique (`pg_cron`, toutes les 30 s).
4. Vérifiez le nettoyage : `select jobname, schedule from cron.job;` doit afficher `cineduo-cleanup`.
5. **Realtime → Settings** : désactivez **Allow public access** (seuls les canaux privés restent autorisés).
6. Copiez l'URL du projet et la clé publique (**Project Settings → API**).

## Variables d'environnement

| Variable | Valeur |
|---|---|
| `SUPABASE_URL` | `https://votre-projet.supabase.co` |
| `SUPABASE_ANON_KEY` | clé `anon` ou `publishable` |

## Développement local

```bash
cp .env.example .env    # puis remplissez les deux valeurs
npm start               # http://localhost:3000
npm test                # tests unitaires
```

N'ouvrez pas `index.html` directement : YouTube et les fonctions `/api` exigent un serveur.
Pour tester à plusieurs sur une machine, utilisez des navigateurs différents ou une fenêtre privée :
deux onglets du même navigateur sont le même invité.

## Déploiement sur Vercel

1. Poussez le dossier sur un dépôt GitHub.
2. Sur vercel.com : **Add New → Project**, importez le dépôt. Framework Preset : **Other**. Aucune commande de build.
3. Ajoutez les deux variables d'environnement, puis **Deploy**.

Ou en ligne de commande : `npx vercel`, puis `npx vercel env add SUPABASE_URL`,
`npx vercel env add SUPABASE_ANON_KEY` et `npx vercel --prod`.

## Fonctionnement

**Synchronisation.** La base détient l'état (position, lecture ou pause, numéro de séquence).
Chaque commande porte un identifiant unique (anti-doublon) et la séquence sur laquelle elle se base :
si deux commandes arrivent en même temps, la première gagne et l'autre est rejetée.
La dérive est vérifiée chaque seconde et corrigée au-delà de 2 s, jamais pendant une mise en mémoire tampon.
L'état complet est relu toutes les 8 s et à chaque reconnexion.

**Durée de vie des salons.** Fermeture ou départ du dernier membre : suppression 150 s plus tard.
Coupure brutale (réseau, plantage) : la déconnexion est constatée après 30 s sans signal,
puis les 150 s courent, soit environ 3 minutes. Messages et membres sont supprimés avec le salon.

**Sécurité.** Invités anonymes Supabase ; tables inaccessibles directement ; toute lecture ou écriture
passe par des fonctions qui vérifient l'appartenance au salon ; les clients ne peuvent pas émettre
d'événements de lecture ou de chat ; messages affichés comme texte ; limites : 6 messages / 10 s,
20 commandes / 5 s, 5 salons créés / 10 min, 50 membres par salon.
Le lien d'un salon privé **est** son invitation : toute personne qui l'obtient peut entrer.
Un pseudo n'est pas une authentification.

## Limites connues

- **Publicités YouTube** : elles ne sont ni bloquées ni détectables. Un membre qui voit une publicité prend du
  retard, puis est resynchronisé après elle.
- **Lecture automatique** : certains navigateurs (surtout mobiles) exigent un premier geste ; un bouton
  « Rejoindre la lecture » apparaît.
- Les commandes YouTube natives sont masquées au profit des commandes partagées : pas de réglage de qualité
  ni de sous-titres. Le volume est local (sur mobile, utilisez les boutons de l'appareil).
- Une pause déclenchée sur un appareil visible (appel, écouteurs débranchés) met le salon en pause.
- Supabase limite les connexions anonymes par adresse IP (**Authentication → Rate Limits**), et les comptes
  invités s'accumulent dans `auth.users`. Purge possible :
  `delete from auth.users where is_anonymous and created_at < now() - interval '30 days';`
- Avant une ouverture au grand public, activez la protection CAPTCHA de Supabase (demande une petite
  modification du code) et ajoutez une modération des salons publics.

## Structure

```
index.html  css/style.css  assets/
js/        app, rooms, room, player, sync, presence, chat, supabase, i18n, util, dom
api/       config.js (réglages publics), video.js (vérification d'intégration)
database/  schema.sql
tests/     npm test (unitaires) ; bash tests/e2e/run.sh (multi-navigateurs, Linux, FAST=1 pour abréger)
```
