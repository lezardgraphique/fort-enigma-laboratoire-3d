/* Fort Énigma — moteur de décor (PixiJS v8).
 *
 * Remplace l'ancienne toile WebGL « p25 ». Le décor HD que FortFond pose en CSS
 * sur .ff-couche est redessiné par PixiJS, dans une toile glissée DANS la couche
 * visible, sous ses enfants HTML (grande roue, sapin, étals…), qui restent
 * cliquables. Au-dessus du décor :
 *   - caméra 2,5D : un seul maillage avec un shader qui lit la carte de
 *     profondeur (decors/profondeur/) — une seule passe, pas de filtre
 *   - lumières qui vacillent : carte des lumières (decors/lumieres/), ajoutée
 *     dans le même shader
 *   - deux nappes de brume et des particules (lucioles, poussières) en sprites
 *   - les objets HTML de la couche suivent la profondeur de leur emplacement ;
 *   - la crypte (et la prison, le tombeau) est rendue en vraie 3D par
 *     salle-3d.js (Three.js), chargé seulement quand on y entre.
 * Rien n'est redessiné quand rien ne bouge ; 30 images/s au plus.
 * Garde-fou : sous ~36 images/s pendant 3 s, le moteur s'éteint pour la session
 * et le décor CSS d'origine reprend sa place. Coupé aussi en mode économe et si
 * les animations sont réduites dans le système.
 */
import { Application, Sprite, Texture, Container, Mesh, Geometry, Shader, Particle, ParticleContainer } from 'pixi.js';
import 'pixi.js/unsafe-eval';

const D = document, W = window, H = D.documentElement;
const MOTIF = /decors\/([a-z0-9_]+_[LP])\.webp/;
const souris = W.matchMedia && W.matchMedia('(hover: hover) and (pointer: fine)').matches;
const mq = W.matchMedia ? W.matchMedia('(prefers-reduced-motion: reduce)') : null;
let tropLent = false;
try { tropLent = sessionStorage.getItem('decor-off') === '1'; } catch (e) {}

function econome() {
  return tropLent || niveauVoulu() >= 3 || (mq && mq.matches) || /(^|\s)(ios-ancien|ios-allege|fp-calme)(\s|$)/.test(H.className);
}
function nuitOuSoir(nom) {
  return /nuit|soir|nocturne|crypte|pirate|manoir|neon|bibliotheque|laboratoire/.test(nom);
}

/* ---------- textures générées (aucun fichier à télécharger) ---------- */
function texRonde(taille, coeur) {
  const c = D.createElement('canvas'); c.width = c.height = taille;
  const g = c.getContext('2d'), r = taille / 2, d = g.createRadialGradient(r, r, 0, r, r, r);
  d.addColorStop(0, coeur); d.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = d; g.fillRect(0, 0, taille, taille);
  return Texture.from(c);
}
function texBrume() {
  const c = D.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = 60 + i * 49, y = 128 + Math.sin(i * 1.7) * 14, r = 60 + (i % 3) * 18;   // tout reste loin des bords : aucune arête visible
    const d = g.createRadialGradient(x, y, 0, x, y, r);
    d.addColorStop(0, 'rgba(255,255,255,.22)'); d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d; g.fillRect(0, 0, 512, 256);
  }
  return Texture.from(c);
}

/* ---------- état ---------- */
let app = null, scene, decor, shader, noir, brumes = [], particules;
let couche = null, actuel = '', demande = '', pret = false, enMarche = false, perdu = false;
let cam = { x: 0, y: 0 }, cible = { x: 0, y: 0 }, dernierMouvement = 0, t0 = 0, image = 0;
let profPixels = null, profL = 0, profH = 0;     // carte de profondeur lue sur le CPU (objets HTML)
let objets = [], texturesActuelles = [], aLumieres = false, imgL = 1, imgH = 1;
let mode3d = false;                               // la crypte est rendue en vraie 3D (salle-3d.js)
const SALLES_3D = /^crypte_/;                     // décors remplacés par une salle 3D
function salle3dPermise() { return !W.__decorSans3D && Q.salle3d; }

function chargerSalle3D() {
  if (W.Salle3D) return Promise.resolve(W.Salle3D);
  return new Promise((ok, ko) => {
    const s = D.createElement('script'); s.src = 'salle-3d.js'; s.async = true;
    s.onload = () => (W.Salle3D ? ok(W.Salle3D) : ko(new Error('salle 3D absente')));
    s.onerror = ko; D.body.appendChild(s);
  });
}
function quitter3D() {
  if (mode3d && W.Salle3D) W.Salle3D.demonter();
  mode3d = false;
}                                  // enfants HTML de la couche à caler
const AMPL = souris ? 0.016 : 0.011;              // amplitude en fraction de la largeur

/* ---------- qualité adaptée à la carte graphique ----------
 * Le niveau suit le palier du moteur du jeu (FortEngine, attribut
 * data-fx-tier : 0 plein, 1 équilibré, 2 économe, 3 minimal) et la mesure
 * propre au décor : s'il manque des images, on descend d'un niveau ; si tout
 * est fluide longtemps, on tente de remonter (deux fois au plus par session).
 *   0 haute     : 60 images/s, définition jusqu'à ×1,5, ombres dans la salle 3D
 *   1 équilibrée: 30 images/s, définition ×1,25 (PC) ou ×1 (mobile), 60 % des lucioles
 *   2 économe   : 30 images/s, définition ×0,75, sans lucioles ni brume, sans 3D
 *   3 coupé     : décor CSS d'origine */
const NIVEAUX = [
  { ips: 60, res: souris ? 1.5 : 1.25, part: 1, brume: true, salle3d: true, ombres: true },
  { ips: 30, res: souris ? 1.25 : 1, part: 0.6, brume: true, salle3d: true, ombres: false },
  { ips: 30, res: 0.75, part: 0, brume: false, salle3d: false, ombres: false },
];
let niveauMesure = 0, remontees = 0;
try { niveauMesure = +(sessionStorage.getItem('decor-niveau') || 0) || 0; } catch (e) {}
function tierJeu() { const v = parseInt(H.getAttribute('data-fx-tier'), 10); return isNaN(v) ? 1 : v; }
function niveauVoulu() { return Math.min(3, Math.max(niveauMesure, tierJeu())); }
let niveau = -1, Q = NIVEAUX[1];
function memoriserNiveau() { try { sessionStorage.setItem('decor-niveau', String(niveauMesure)); } catch (e) {} }
function appliquerNiveau() {
  const n = niveauVoulu();
  if (n === niveau || n >= 3) return;
  const avant = Q; niveau = n; Q = NIVEAUX[n];
  if (!app) return;
  const r = Q.res < 1 ? Q.res : Math.min(W.devicePixelRatio || 1, Q.res);
  if (app.renderer.resolution !== r) { app.renderer.resolution = r; if (pret && !mode3d) cadrer(true); }
  brumes.forEach((b) => { b.visible = Q.brume; });
  // la salle 3D se recrée si elle n'est plus permise ou si les ombres changent
  if (mode3d && (!Q.salle3d || avant.ombres !== Q.ombres)) { quitter3D(); actuel = ''; demande = ''; pret = false; }
}
const FOCALE = 0.6;                               // plan immobile : la place du marché

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;
/* Parallaxe par carte de profondeur, affinée en deux passes, + lumières. */
const FRAGMENT = `
in vec2 vUV;
uniform sampler2D uTexture;
uniform sampler2D uProf;
uniform sampler2D uLum;
uniform vec2 uCam;
uniform float uFocale;
uniform float uLumi;
void main() {
  float d = texture2D(uProf, vUV).r;
  vec2 q = vUV + uCam * (d - uFocale);
  d = texture2D(uProf, q).r;
  q = clamp(vUV + uCam * (d - uFocale), 0.001, 0.999);
  vec3 c = texture2D(uTexture, q).rgb + texture2D(uLum, q).rgb * uLumi;
  gl_FragColor = vec4(c, 1.0);
}`;

async function creer() {
  app = new Application();
  await app.init({
    preference: 'webgl',            // voir note en fin de fichier
    backgroundAlpha: 0,
    antialias: false,
    autoStart: false,
    resolution: 1,                  // réglée ensuite par appliquerNiveau()
    autoDensity: true,
    powerPreference: 'low-power',
    width: 2, height: 2,
  });
  const v = app.canvas;
  v.id = 'decor-moteur';
  v.setAttribute('aria-hidden', 'true');
  v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:-1;pointer-events:none;opacity:0;transition:opacity .45s ease';
  v.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perdu = true; masquer(); });

  scene = new Container();
  app.stage.addChild(scene);
  noir = texRonde(2, 'rgba(0,0,0,1)');
  shader = Shader.from({
    gl: { vertex: VERTEX, fragment: FRAGMENT },
    resources: {
      uTexture: Texture.WHITE.source, uProf: Texture.WHITE.source, uLum: noir.source,
      decorUniformes: {
        uCam: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
        uFocale: { value: FOCALE, type: 'f32' },
        uLumi: { value: 0, type: 'f32' },
      },
    },
  });
  const geo = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1], aUV: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  decor = new Mesh({ geometry: geo, shader });
  scene.addChild(decor);

  const tb = texBrume();
  for (let i = 0; i < 2; i++) {
    const b = new Sprite(tb);
    b.anchor.set(0.5); b.alpha = 0;
    brumes.push(b); scene.addChild(b);
  }
  const tp = texRonde(32, 'rgba(255,236,190,1)');
  particules = new ParticleContainer({ dynamicProperties: { position: true, color: true, vertex: false, rotation: false, uvs: false } });
  particules.blendMode = 'add';
  scene.addChild(particules);
  for (let i = 0; i < (souris ? 70 : 36); i++) {
    const p = new Particle({ texture: tp, x: 0, y: 0, anchorX: 0.5, anchorY: 0.5 });
    p.vx = (Math.random() - 0.5) * 0.15; p.vy = -0.05 - Math.random() * 0.12;
    p.phase = Math.random() * 6.28; p.taille = 0.15 + Math.random() * 0.35; p.prof = Math.random();
    p.scaleX = p.scaleY = p.taille;
    particules.addParticle(p);
  }
}

function masquer() {
  quitter3D();
  if (app) app.canvas.style.opacity = '0';
  H.classList.remove('decor-actif');
  pret = false; actuel = ''; demande = '';
  restaurer();
}

function coucheVisible() {
  const c = D.querySelector('.ff-couche.ff-vu');
  if (!c) return null;
  const m = MOTIF.exec(getComputedStyle(c).backgroundImage || '');
  return m ? { el: c, nom: m[1] } : null;
}

/* Garde une copie CPU de la carte de profondeur : elle sert à caler les
   objets HTML de la couche sur la profondeur de leur emplacement. */
function preparerProfondeur(img) {
  const c = D.createElement('canvas'); c.width = profL = img.naturalWidth; c.height = profH = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), px = id.data;
  profPixels = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) profPixels[j] = px[i];
  return Texture.from(c);
}

function charger(src) {
  return new Promise((ok, ko) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = ko; i.src = src; });
}

async function basculer(info) {
  demande = info.nom;
  app.canvas.style.opacity = '0';
  if (SALLES_3D.test(info.nom) && salle3dPermise()) {
    try {
      const salle = await chargerSalle3D();
      await new Promise((r) => setTimeout(r, 350));
      if (demande !== info.nom || perdu) return;
      restaurer();
      salle.monter(info.el, { souris, ombres: Q.ombres && souris, ratio: Q.res });
      mode3d = true; actuel = info.nom; pret = true; couche = info.el;
      H.classList.add('decor-actif');
      return;
    } catch (e) { mode3d = false; /* repli : décor peint en 2,5D ci-dessous */ }
  }
  quitter3D();
  try {
    const [img, prof, lum] = await Promise.all([
      charger('decors/' + info.nom + '.webp'),
      charger('decors/profondeur/' + info.nom + '.webp'),
      charger('decors/lumieres/' + info.nom + '.webp').catch(() => null),
    ]);
    await new Promise((r) => setTimeout(r, 350));
    if (demande !== info.nom || perdu) return;
    texturesActuelles.forEach((t) => t.destroy(true));
    const ti = Texture.from(img), tp = preparerProfondeur(prof), tl = lum ? Texture.from(lum) : null;
    texturesActuelles = [ti, tp].concat(tl ? [tl] : []);
    shader.resources.uTexture = ti.source;
    shader.resources.uProf = tp.source;
    shader.resources.uLum = (tl || noir).source;
    aLumieres = !!tl; imgL = ti.width; imgH = ti.height;
    const nuit = nuitOuSoir(info.nom);
    particules.visible = true;
    particules.particleChildren.forEach((p) => { p.tint = nuit ? 0xffd27a : 0xfff4e0; });
    actuel = info.nom; pret = true; couche = info.el;
    placer(); cadrer(true); recenserObjets();
    H.classList.add('decor-actif');
    app.canvas.style.opacity = '1';
  } catch (e) {
    if (demande === info.nom) masquer();
  }
}

function placer() {
  const v = app.canvas;
  if (v.parentNode !== couche) couche.insertBefore(v, couche.firstChild);
}

/* Même cadrage que la couche CSS (background-size: cover + background-position). */
let cadre = { cw: 0, ch: 0, px: 0, py: 0 };
function cadrer(force) {
  const cw = couche.clientWidth, ch = couche.clientHeight;
  const cs = getComputedStyle(couche), pos = (cs.backgroundPosition || '50% 40%').split(' ');
  const px = (parseFloat(pos[0]) || 50) / 100, py = (parseFloat(pos[1] || pos[0]) || 40) / 100;
  if (!force && cw === cadre.cw && ch === cadre.ch && px === cadre.px && py === cadre.py) return false;
  cadre = { cw, ch, px, py };
  app.renderer.resize(cw, ch);
  const s = Math.max(cw / imgL, ch / imgH);
  const dw = imgL * s, dh = imgH * s, ox = (cw - dw) * px, oy = (ch - dh) * py;
  decor.x = ox; decor.y = oy; decor.scale.set(dw, dh);
  brumes.forEach((b, i) => { b.width = cw * 1.5; b.height = ch * 0.35; b.y = ch * (0.62 + i * 0.16); });
  particules.particleChildren.forEach((p) => { p.x = Math.random() * cw; p.y = ch * (0.3 + Math.random() * 0.65); });
  cadre.dw = dw; cadre.dh = dh; cadre.ox = ox; cadre.oy = oy;
  return true;
}

/* ---------- objets HTML de la couche : ils suivent la profondeur ---------- */
function restaurer() {
  objets.forEach((o) => { o.el.style.translate = o.inline; });
  objets = [];
}
function recenserObjets() {
  restaurer();
  if (!couche || !profPixels) return;
  const r0 = couche.getBoundingClientRect();
  const liste = new Set([
    ...couche.querySelectorAll(':scope > *:not(canvas), .pp-port > *'),
    ...D.querySelectorAll('#fs-deco > *, #dpc-objets > *'),
  ]);
  for (const el of liste) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.width > r0.width * 0.6) continue;   // les calques plein cadre restent fixes
    const u = (r.left + r.width / 2 - r0.left - cadre.ox) / cadre.dw;
    const v = (r.top + r.height * 0.85 - r0.top - cadre.oy) / cadre.dh; // pied de l'objet
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const d = profPixels[Math.floor(v * (profH - 1)) * profL + Math.floor(u * (profL - 1))] / 255;
    // le jeu centre certains objets avec la propriété translate : on compose avec elle
    const inline = el.style.translate;
    el.style.translate = '';
    const base = getComputedStyle(el).translate;
    const [bx, by] = base && base !== 'none' ? (base.split(' ').concat('0px')).slice(0, 2) : ['0px', '0px'];
    el.style.translate = inline;
    objets.push({ el, k: d - FOCALE, inline, bx: inline ? (inline.split(' ')[0]) : bx, by: inline ? (inline.split(' ')[1] || '0px') : by });
  }
}

/* ---------- boucle ---------- */
let mesureN = 0, mesureDebut = 0, pretDepuis = 0, dernierObjets = 0, fenetresFluides = 0, dernierRendu = 0;
function surveiller(t) {
  if (W.__decorSansGardeFou) return;   // essais automatisés uniquement
  if (!pret) { mesureDebut = 0; pretDepuis = 0; return; }
  if (!pretDepuis) pretDepuis = t;
  if (t - pretDepuis < 2000) return;   // laisser le chargement se terminer
  if (!mesureDebut) { mesureDebut = t; mesureN = 0; return; }
  mesureN++;
  if (t - mesureDebut < 3000) return;
  const ips = mesureN / ((t - mesureDebut) / 1000);
  mesureDebut = t; mesureN = 0;
  const seuil = Q.ips === 60 ? 50 : 36;
  if (ips < seuil) {                                  // il manque des images : un cran plus bas
    niveauMesure = Math.min(3, niveau + 1); fenetresFluides = 0; memoriserNiveau();
    if (niveauMesure >= 3) tropLent = true;
  } else if (ips >= 57 && niveauMesure > tierJeu() && remontees < 2) {
    if (++fenetresFluides >= 4) {                    // 12 s de fluidité : on retente un cran plus haut
      niveauMesure--; remontees++; fenetresFluides = 0; memoriserNiveau();
    }
  } else fenetresFluides = 0;
}

function boucle(t) {
  surveiller(t);
  if (D.hidden || econome() || perdu) { enMarche = false; masquer(); return; }
  requestAnimationFrame(boucle);
  appliquerNiveau();
  if (t - dernierRendu < 1000 / Q.ips - 3) return;  // 60 ou 30 images/s selon le niveau
  dernierRendu = t;
  const info = coucheVisible();
  if (!info) { if (pret) masquer(); return; }
  if (info.nom !== actuel && info.nom !== demande) { basculer(info); return; }
  if (!pret) return;
  const s3 = (t - t0) / 1000;
  if (!souris || t - dernierMouvement > 4000) {
    cible.x = Math.sin(s3 * 0.21) * 0.75;
    cible.y = Math.cos(s3 * 0.13) * 0.45;
  }
  if (mode3d) {
    cam.x += (cible.x - cam.x) * 0.05; cam.y += (cible.y - cam.y) * 0.05;
    if (info.el !== couche) { couche = info.el; W.Salle3D.monter(couche, { souris, ombres: Q.ombres && souris, ratio: Q.res }); }
    W.Salle3D.rendre(t, cam.x, cam.y);
    return;
  }
  if (info.el !== couche) { couche = info.el; placer(); cadrer(true); recenserObjets(); }
  placer();
  if (cadrer(false) || t - dernierObjets > 2500) { recenserObjets(); dernierObjets = t; }

  const s = s3;
  cam.x += (cible.x - cam.x) * 0.05;
  cam.y += (cible.y - cam.y) * 0.05;

  // caméra 2,5D : un point de profondeur d se déplace de -uCam × (d - focale)
  const u = shader.resources.decorUniformes.uniforms;
  const cx = cam.x * AMPL, cy = cam.y * AMPL * 0.6;
  u.uCam[0] = cx; u.uCam[1] = cy;
  for (const o of objets) {
    const dx = (-cx * o.k * cadre.dw).toFixed(1), dy = (-cy * o.k * cadre.dh).toFixed(1);
    o.el.style.translate = 'calc(' + o.bx + ' + ' + dx + 'px) calc(' + o.by + ' + ' + dy + 'px)';
  }

  // lumières qui vacillent (lanternes, fenêtres)
  u.uLumi = aLumieres ? 0.35 + Math.sin(s * 7.3) * 0.07 + Math.sin(s * 13.1) * 0.05 : 0;

  // brume : glisse lentement, plus présente le soir et la nuit
  const nuit = nuitOuSoir(actuel);
  brumes.forEach((b, i) => {
    b.x = cadre.cw * (0.5 + Math.sin(s * (0.025 + i * 0.012) + i * 2) * 0.12) - cam.x * AMPL * cadre.dw * 0.6;
    b.alpha = (nuit ? 0.55 : 0.35) * (0.8 + Math.sin(s * 0.2 + i) * 0.2);
  });

  // particules : lucioles le soir / la nuit, poussières en suspension le jour
  const cw = cadre.cw, ch = cadre.ch;
  const nVisibles = Math.round(particules.particleChildren.length * Q.part);
  for (let i = 0; i < particules.particleChildren.length; i++) {
    const p = particules.particleChildren[i];
    if (i >= nVisibles) { p.alpha = 0; continue; }
    p.x += p.vx + Math.sin(s * 0.6 + p.phase) * 0.12;
    p.y += p.vy;
    if (p.y < ch * 0.25 || p.x < -10 || p.x > cw + 10) { p.x = Math.random() * cw; p.y = ch * (0.6 + Math.random() * 0.4); }
    p.alpha = (nuit ? 0.75 : 0.35) * (0.5 + 0.5 * Math.sin(s * 1.7 + p.phase));
  }

  app.render();
}

function demarrer() {
  if (enMarche || perdu || econome() || !app) return;
  enMarche = true; t0 = performance.now();
  requestAnimationFrame(boucle);
}

async function lancer() {
  if (econome() || !W.WebGLRenderingContext) return;
  // l'ancienne toile p25, si elle existe encore, s'efface
  const vieille = D.getElementById('p25-toile'); if (vieille) vieille.remove();
  try { await creer(); } catch (e) { app = null; return; }
  if (souris) {
    W.addEventListener('pointermove', (e) => {
      cible.x = (e.clientX / W.innerWidth - 0.5) * 2;
      cible.y = (e.clientY / W.innerHeight - 0.5) * 2;
      dernierMouvement = performance.now();
    }, { passive: true });
  }
  D.addEventListener('visibilitychange', demarrer);
  new MutationObserver(demarrer).observe(H, { attributes: true, attributeFilter: ['class', 'data-fx-tier'] });
  if (mq && mq.addEventListener) mq.addEventListener('change', demarrer);
  appliquerNiveau();
  demarrer();
}

W.__decorEtat = () => ({ niveau, tierJeu: tierJeu(), niveauMesure, mode3d, moteur: !!app, renderer: app && app.renderer.name, pret, actuel, enMarche, perdu, econome: econome(), objets: objets.length });

let essais = 0;
(function attendre() {
  if (D.querySelector('.ff-couche')) { lancer(); return; }
  if (++essais < 40) setTimeout(attendre, 250);
})();

/* Note : le moteur démarre en WebGL. PixiJS sait aussi rendre en WebGPU
 * (preference: 'webgpu') ; on l'activera après des essais sur de vrais
 * appareils, le rendu WebGPU n'étant pas encore homogène selon les navigateurs. */
