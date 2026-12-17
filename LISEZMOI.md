# Nous deux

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
