# Chez nous

L'app de couple : agenda partagé, listes, dépenses, petit mot du jour, idées de sorties.
Elle tourne sur **GitHub Pages** (gratuit) avec **Supabase** (gratuit) pour les comptes, la synchro en direct et les photos.

## Mise en route (une seule fois)

1. **Supabase** : créer un projet, puis *SQL Editor* → coller `supabase/schema.sql` → *Run*.
   Chaque couple crée ensuite son espace directement depuis l'app (« Créer notre espace »).
2. **Supabase → Authentication → Sign In / Providers → Email** : désactiver *Confirm email*.
3. **Supabase → Project Settings → API** : copier *Project URL* et la clé *anon public* dans `config.js`.
   (Ces deux valeurs sont faites pour être publiques. Ne jamais mettre la clé *service_role* / *secret* ici.)
4. **GitHub → Settings → Pages** : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
5. Ouvrir `https://<pseudo>.github.io/nous-deux/`, créer son compte puis « Créer notre espace » ; l'app donne un lien avec le code à envoyer à son/sa partenaire.
   Sur iPhone : Safari → Partager → **Sur l'écran d'accueil**.

## Ce qui est automatique

- **Photo du lieu** : quand un événement a un lieu, l'app cherche une photo sur Wikipédia (on peut la remplacer par la sienne).
- **Carte** : le lieu est placé sur une carte OpenStreetMap dans la fiche de l'événement.
- **Synchro en direct** entre vos deux téléphones, et l'app s'ouvre même sans réseau (dernières données connues).

## Bon à savoir

- Supabase met en pause un projet gratuit après 7 jours sans aucune visite : il suffit de le relancer depuis le tableau de bord.
- Le dépôt est public (obligatoire pour GitHub Pages gratuit) : il ne contient aucune donnée, elles sont dans Supabase, protégées par mot de passe.

## Mise à jour 2 : notifications, rappels, agenda iPhone, mot de passe oublié

1. **SQL Editor** → New query → coller `supabase/mise-a-jour-2.sql` → *Run*.
2. **Edge Functions** → *Deploy a new function* → *Via Editor* → nom `notify` →
   coller le contenu de `supabase/functions/notify/index.ts` → *Deploy*.
   Puis dans les réglages de la fonction : désactiver **Verify JWT** (la fonction se protège elle-même).
3. **Mot de passe oublié** : Supabase n'envoie des e-mails qu'aux membres du projet, sauf avec un service d'envoi.
   Créer un compte gratuit Brevo → *SMTP & API* → générer une clé SMTP, puis Supabase →
   *Authentication → Emails → SMTP Settings* : hôte `smtp-relay.brevo.com`, port `587`,
   identifiant et clé SMTP de Brevo, expéditeur = votre adresse validée dans Brevo.
   Et *Authentication → URL Configuration* : *Site URL* = l'adresse GitHub Pages de l'app.
4. **Garder Supabase éveillé** : rien à faire, `.github/workflows/garder-eveille.yml` s'en charge chaque jour.

## Mise à jour 3 : jusqu'à 6 personnes, quitter un espace, supprimer son compte

1. **SQL Editor** → New query → coller `supabase/mise-a-jour-3.sql` → *Run*.
2. **Edge Functions** → `notify` → *Code* → remplacer tout par `supabase/functions/notify/index.ts` → *Deploy*
   (laisser « Verify JWT » désactivé).

## Mise à jour 5 : rappel avant chaque événement

1. **SQL Editor** → New query → coller `supabase/mise-a-jour-5.sql` → *Run*.
2. **Edge Functions** → `notify` → *Code* → remplacer tout par `supabase/functions/notify/index.ts` → *Deploy*
   (laisser « Verify JWT » désactivé).

Chaque événement avec une heure envoie une notification 1 h avant (réglable dans « Rappel » :
aucun, 15 min, 30 min, 1 h, 2 h, 1 jour). Seules les personnes concernées la reçoivent.
