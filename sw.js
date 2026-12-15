/* Fort Énigma — service worker : le jeu reste jouable sans connexion.
   - La page du jeu : réseau d'abord (pour recevoir les mises à jour), copie
     en cache en repli quand il n'y a pas de réseau.
   - Icônes et manifeste : cache d'abord, rafraîchis en arrière-plan.
   - Météo, géolocalisation et chat du Gardien : jamais mis en cache, le jeu
     a déjà ses solutions de repli hors connexion. */
const VERSION = 'fort-enigma-v86';
const NOYAU = ['./', './index.html', './manifest.webmanifest', './icone-192.png', './icone-512.png', './icone-masquable-512.png', './favicon.ico', './favicon-32.png', './embleme-fort-enigma.png', './logo-fort-enigma-chargement.webp'];
// Décors haute définition : ils étaient encodés dans index.html (lui-même préchargé
// ci-dessus), donc les précharger ici ne télécharge pas un octet de plus qu'avant,
// et les lancements suivants n'ont plus à les retélécharger avec la page.
const DECORS = ['./decors/accueil_jour_L.webp', './decors/accueil_jour_P.webp', './decors/accueil_nuit_L.webp', './decors/accueil_nuit_P.webp', './decors/accueil_soir_L.webp', './decors/accueil_soir_P.webp', './decors/desert_L.webp', './decors/desert_P.webp', './decors/foraine_L.webp', './decors/foraine_P.webp', './decors/fort_L.webp', './decors/fort_P.webp', './decors/intro_L.webp', './decors/intro_P.webp', './decors/jungle_L.webp', './decors/jungle_P.webp', './decors/manoir_L.webp', './decors/manoir_P.webp', './decors/neon_L.webp', './decors/neon_P.webp', './decors/nocturne_L.webp', './decors/nocturne_P.webp', './decors/nordique_L.webp', './decors/nordique_P.webp', './decors/pirate_L.webp', './decors/pirate_P.webp', './decors/steampunk_L.webp', './decors/steampunk_P.webp', './decors/tresor_L.webp', './decors/tresor_P.webp'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => Promise.all(NOYAU.map((u) => c.add(u).catch(() => null))
        .concat(DECORS.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function avecDelai(promesse, ms) {
  return new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error('délai')), ms);
    promesse.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); ko(e); });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // API externes : réseau seul
  if (url.pathname.startsWith('/.netlify/') || url.pathname.startsWith('/api/')) return; // fonctions : réseau seul

  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    e.respondWith(
      avecDelai(fetch(req), 5000)
        .then((rep) => {
          if (rep && rep.ok) { const copie = rep.clone(); caches.open(VERSION).then((c) => c.put('./index.html', copie)); }
          return rep;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((enCache) => {
      const reseau = fetch(req).then((rep) => {
        if (rep && rep.ok) { const copie = rep.clone(); caches.open(VERSION).then((c) => c.put(req, copie)); }
        return rep;
      }).catch(() => enCache);
      return enCache || reseau;
    })
  );
});
