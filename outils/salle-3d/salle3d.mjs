/* Fort Énigma — salle en vraie 3D (Three.js) : la crypte.
 * Chargée à la demande par le moteur de décor (decor-moteur.js) quand le décor
 * affiché est celui de la crypte (crypte, prison, tombeau). Tout est généré
 * par le code : textures de pierre, voûte, torches, autel aux runes, brume.
 * Économies : 30 images/s au plus (cadence donnée par le moteur de décor),
 * ombres calculées une seule fois (le décor ne bouge pas), résolution plafonnée,
 * ombres et définition réglées par le niveau de qualité du moteur de décor.
 */
import * as THREE from 'three';

function construire(ombres) {
  const S = new THREE.Scene();
  S.background = new THREE.Color(0x07090a);
  S.fog = new THREE.FogExp2(0x101a17, 0.065);
  const cam = new THREE.PerspectiveCamera(58, 1, 0.1, 80);
  cam.position.set(0, 1.65, 7.5); cam.lookAt(0, 1.3, -8);

  /* ---------- textures procédurales (aucun fichier) ---------- */
  function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  function pierre(w, h, rangs, cols, seed, teinte) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const n = document.createElement('canvas'); n.width = w; n.height = h; const gn = n.getContext('2d');
    const r = rnd(seed);
    g.fillStyle = '#151513'; g.fillRect(0, 0, w, h);
    gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, w, h);
    const bh = h / rangs;
    for (let y = 0; y < rangs; y++) {
      const dec = (y % 2) * 0.5, bw = w / cols;
      for (let x = -1; x <= cols; x++) {
        const x0 = (x + dec) * bw + 3, y0 = y * bh + 3, ww = bw * (0.9 + r() * 0.1) - 6, hh = bh - 6;
        const l = 62 + r() * 48, t = teinte;
        g.fillStyle = `rgb(${l * t[0]},${l * t[1]},${l * t[2]})`;
        g.fillRect(x0, y0, ww, hh);
        for (let k = 0; k < 6; k++) {                       // taches d'humidité et de mousse
          const cx = x0 + r() * ww, cy = y0 + r() * hh, rr = 10 + r() * 40, dg = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
          dg.addColorStop(0, r() < 0.5 ? 'rgba(20,30,18,.35)' : 'rgba(0,0,0,.3)'); dg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = dg; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
        }
        for (let k = 0; k < 160; k++) {                     // grain de la pierre
          const a = r() * 0.12; g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,240,210,${a * 0.6})`;
          g.fillRect(x0 + r() * ww, y0 + r() * hh, 2 + r() * 9, 1 + r() * 5);
        }
        // normales : biseau des pierres
        const grd = gn.createLinearGradient(x0, 0, x0 + ww, 0);
        grd.addColorStop(0, 'rgb(60,128,235)'); grd.addColorStop(0.08, 'rgb(128,128,255)');
        grd.addColorStop(0.92, 'rgb(128,128,255)'); grd.addColorStop(1, 'rgb(196,128,235)');
        gn.fillStyle = grd; gn.fillRect(x0, y0, ww, hh);
        gn.fillStyle = 'rgba(128,60,235,.9)'; gn.fillRect(x0, y0, ww, 4);
        gn.fillStyle = 'rgba(128,196,235,.9)'; gn.fillRect(x0, y0 + hh - 4, ww, 4);
      }
    }
    const mk = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    return { map: mk(c, true), normalMap: mk(n, false) };
  }
  const murT = pierre(1024, 1024, 8, 4, 7, [0.86, 0.87, 0.82]);
  const solT = pierre(1024, 1024, 5, 5, 11, [0.78, 0.8, 0.77]);
  murT.map.repeat.set(4, 1.4); murT.normalMap.repeat.set(4, 1.4);
  solT.map.repeat.set(2, 9); solT.normalMap.repeat.set(2, 9);
  const murM = new THREE.MeshStandardMaterial({ ...murT, roughness: 0.92, normalScale: new THREE.Vector2(1.2, 1.2) });
  const solM = new THREE.MeshStandardMaterial({ ...solT, roughness: 0.32, metalness: 0.05, normalScale: new THREE.Vector2(1, 1) }); // dalles un peu humides

  /* ---------- couloir voûté ---------- */
  const L = 26, LARG = 4.4, HM = 2.6;
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(LARG, L), solM);
  sol.rotation.x = -Math.PI / 2; sol.position.z = -L / 2 + 6; sol.receiveShadow = true; S.add(sol);
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, HM), murM);
    m.rotation.y = -s * Math.PI / 2; m.position.set(s * LARG / 2, HM / 2, -L / 2 + 6); m.receiveShadow = true; S.add(m);
  }
  const voute = new THREE.Mesh(new THREE.CylinderGeometry(LARG / 2, LARG / 2, L, 32, 1, true, -Math.PI / 2, Math.PI), murM.clone());
  voute.material.side = THREE.BackSide; voute.material.map = murT.map.clone(); voute.material.map.repeat.set(3, 4);
  voute.rotation.x = -Math.PI / 2; voute.position.set(0, HM, -L / 2 + 6); voute.receiveShadow = true; S.add(voute);
  // arcs doubleaux tous les 3 m
  const arcM = new THREE.MeshStandardMaterial({ color: 0x5a5247, roughness: 0.85, map: murT.map, normalMap: murT.normalMap });
  for (let z = 4; z > -L + 6; z -= 3.2) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(LARG / 2 - 0.05, 0.16, 8, 32, Math.PI), arcM);
    arc.position.set(0, HM, z); arc.castShadow = arc.receiveShadow = true; S.add(arc);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.34, HM, 0.36), arcM);
      p.position.set(s * (LARG / 2 - 0.05), HM / 2, z); p.castShadow = p.receiveShadow = true; S.add(p);
    }
  }
  // fond : porte en arc éclairée de vert (comme le décor peint)
  const fond = new THREE.Mesh(new THREE.PlaneGeometry(LARG, HM + 2.2), new THREE.MeshStandardMaterial({ color: 0x9fe8c8, emissive: 0x3aa27a, emissiveIntensity: 1.6 }));
  fond.position.set(0, 2, -L + 6.01); S.add(fond);

  /* ---------- autel aux runes ---------- */
  const autel = new THREE.Group();
  const pierreAutel = new THREE.MeshStandardMaterial({ color: 0x8a8576, roughness: 0.8, map: murT.map, normalMap: murT.normalMap });
  const bloc = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.95, 1.0), pierreAutel); bloc.position.y = 0.475;
  const dessus = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 1.15), pierreAutel); dessus.position.y = 1.0;
  bloc.castShadow = dessus.castShadow = bloc.receiveShadow = dessus.receiveShadow = true;
  const rc = document.createElement('canvas'); rc.width = 512; rc.height = 128; const rg = rc.getContext('2d');
  rg.fillStyle = '#000'; rg.fillRect(0, 0, 512, 128); rg.fillStyle = '#7dffc0'; rg.font = '600 70px serif'; rg.textAlign = 'center'; rg.fillText('ᚠ ᚱ ᛉ ᚨ ᚠ', 256, 88);
  const runeT = new THREE.CanvasTexture(rc); runeT.colorSpace = THREE.SRGBColorSpace;
  const runes = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: runeT, blending: THREE.AdditiveBlending, transparent: true }));
  runes.position.set(0, 0.55, 0.505);
  autel.add(bloc, dessus, runes); autel.position.set(0, 0, -6); S.add(autel);
  const lueur = new THREE.PointLight(0x6dffb4, 10, 6, 2); lueur.position.set(0, 0.6, -5.2); S.add(lueur);

  /* ---------- torches ---------- */
  const torches = [];
  const flammeT = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const d = g.createRadialGradient(32, 32, 0, 32, 32, 32); d.addColorStop(0, 'rgba(255,240,200,1)'); d.addColorStop(0.3, 'rgba(255,170,60,.8)'); d.addColorStop(1, 'rgba(255,90,0,0)');
    g.fillStyle = d; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const z = 2.4 - i * 3.2;
    const support = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.03, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0x2b2118, metalness: 0.6, roughness: 0.5 }));
    support.position.set(s * (LARG / 2 - 0.12), 1.75, z); support.rotation.z = s * 0.5; S.add(support);
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flammeT, blending: THREE.AdditiveBlending, depthWrite: false }));
    f.position.set(s * (LARG / 2 - 0.3), 2.02, z); f.scale.set(0.55, 0.85, 1); S.add(f);
    const l = new THREE.PointLight(0xff8a2c, 9, 8, 2); l.position.set(s * (LARG / 2 - 0.4), 2.0, z);
    if (i < 2 && ombres) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.004; }
    S.add(l); torches.push({ l, f, p: Math.random() * 6 });
  }
  S.add(new THREE.HemisphereLight(0x5f7f78, 0x1a1612, 0.55));

  /* ---------- brume au sol et poussières ---------- */
  const brumeT = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const d = g.createRadialGradient(64, 64, 0, 64, 64, 64); d.addColorStop(0, 'rgba(200,235,220,.35)'); d.addColorStop(1, 'rgba(200,235,220,0)'); g.fillStyle = d; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const brumes = [];
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: brumeT, depthWrite: false, transparent: true, opacity: 0.5 }));
    b.position.set((Math.random() - 0.5) * 3.5, 0.25, 3 - Math.random() * 16); b.scale.set(3, 1.1, 1); S.add(b); brumes.push(b);
  }


  return { S, cam, torches, lueur, brumes };
}

let R = null, scene = null, toile = null, t0 = 0;

function monter(parent, options) {
  const souris = !!(options && options.souris);
  const ombres = !!(options && options.ombres);
  const ratio = (options && options.ratio) || 1;
  if (!R) {
    R = new THREE.WebGLRenderer({ antialias: souris && ratio > 1, powerPreference: 'low-power' });
    R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.85;
    R.outputColorSpace = THREE.SRGBColorSpace;
    R.shadowMap.enabled = ombres; R.shadowMap.type = THREE.PCFSoftShadowMap;
    R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = true;   // ombres calculées une fois
    toile = R.domElement; toile.id = 'salle-3d'; toile.setAttribute('aria-hidden', 'true');
    toile.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:-1;pointer-events:none;opacity:0;transition:opacity .5s ease';
    scene = construire(ombres);
    R.setPixelRatio(ratio < 1 ? ratio : Math.min(window.devicePixelRatio || 1, ratio));
    t0 = performance.now();
  }
  if (toile.parentNode !== parent) parent.insertBefore(toile, parent.firstChild);
  dimensionner(parent);
  requestAnimationFrame(() => { toile.style.opacity = '1'; });
  return toile;
}

function dimensionner(parent) {
  const w = parent.clientWidth, h = parent.clientHeight;
  if (!w || !h) return;
  const c = R.getSize(new THREE.Vector2());
  if (c.x === w && c.y === h) return;
  R.setSize(w, h, false);
  scene.cam.aspect = w / h;
  scene.cam.fov = w < h ? 72 : 58;            // portrait : champ plus large
  scene.cam.updateProjectionMatrix();
}

/* camX, camY entre -1 et 1 : la souris sur PC, la dérive lente sinon. */
function rendre(t, camX, camY) {
  if (!R) return;
  const { S, cam, torches, lueur, brumes } = scene;
  const s = (t - t0) / 1000;
  if (toile.parentNode) dimensionner(toile.parentNode);
  torches.forEach((o) => { const k = 0.85 + Math.sin(s * 9 + o.p) * 0.08 + Math.sin(s * 23 + o.p * 2) * 0.06; o.l.intensity = 9 * k; o.f.scale.set(0.55 * k, 0.85 * k, 1); });
  lueur.intensity = 10 + Math.sin(s * 1.3) * 1.5;
  brumes.forEach((b, i) => { b.position.x += Math.sin(s * 0.3 + i) * 0.002; });
  cam.position.x = camX * 0.45; cam.position.y = 1.65 - camY * 0.15;
  cam.lookAt(camX * 0.2, 1.3, -8);
  R.render(S, cam);
}

function demonter() {
  if (!R) return;
  if (toile.parentNode) toile.parentNode.removeChild(toile);
  scene.S.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { for (const k in o.material) { const v = o.material[k]; if (v && v.isTexture) v.dispose(); } o.material.dispose(); }
  });
  R.dispose(); R.forceContextLoss();
  R = null; scene = null; toile = null;
}

window.Salle3D = { monter, rendre, demonter, actif: () => !!R };
