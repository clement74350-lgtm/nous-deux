// Réglages de connexion à Supabase.
// Ces deux valeurs sont PUBLIQUES (faites pour être dans le navigateur) : ce ne sont pas des secrets.
// Supabase → Project Settings → API (ou « Connect ») : « Project URL » et la clé « anon public » / « publishable ».
window.ND_CONFIG = {
  url: '',
  key: '',
  // Prénoms proposés à l'écran « Je suis… » quand on rejoint l'espace
  names: ['Pichou', 'Pou']
};
