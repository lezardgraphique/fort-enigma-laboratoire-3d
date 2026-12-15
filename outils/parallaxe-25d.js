/* Fort Énigma — caméra 2,5D (rendu façon « moteur Blender », léger).
   Le décor HD affiché par FortFond (.ff-couche) est redessiné dans une seule
   toile WebGL avec sa carte de profondeur (decors/profondeur/*.webp) : les
   plans proches bougent plus que les lointains quand la caméra se déplace.
   Coût : 1 rectangle, 4 lectures de texture par pixel, et rien n'est redessiné
   quand la caméra est immobile. Sans WebGL, en mode économe ou si les
   animations sont réduites, la toile reste invisible et le décor CSS d'origine
   s'affiche comme avant. */
(function () {
  'use strict';
  var D = document, W = window, H = D.documentElement;
  if (!W.WebGLRenderingContext || !W.requestAnimationFrame) return;
  var mq = W.matchMedia ? W.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var souris = W.matchMedia && W.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var MOTIF = /decors\/([a-z0-9_]+_[LP])\.webp/;

  var tropLent = false;
  try { tropLent = sessionStorage.getItem('p25-off') === '1'; } catch (e) {}
  function econome() {
    return tropLent || (mq && mq.matches) || /(^|\s)(ios-ancien|ios-allege|fp-calme)(\s|$)/.test(H.className);
  }

  var toile, gl, prog, loc = {}, texImg, texProf, imgL = 0, imgH = 0;
  var actuel = '', demande = '', pret = false, enMarche = false, perdu = false;
  var cam = [0, 0], cible = [0, 0], dernier = [9, 9], dernierMap = '';
  var dernierMouvement = 0, image = 0, t0 = 0;

  var VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
  var FS = 'precision mediump float;varying vec2 v;uniform sampler2D img,prof;uniform vec4 map;uniform vec2 cam;uniform float focale;' +
    'void main(){vec2 uv=v*map.xy+map.zw;' +
    'float d=texture2D(prof,uv).r;vec2 q=uv+cam*(d-focale);' +
    'd=texture2D(prof,q).r;q=uv+cam*(d-focale);' +
    'd=texture2D(prof,q).r;q=uv+cam*(d-focale);' +
    'gl_FragColor=texture2D(img,clamp(q,.001,.999));}';

  function shader(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  function texture() {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  function installer() {
    toile = D.createElement('canvas');
    toile.id = 'p25-toile';
    toile.setAttribute('aria-hidden', 'true');
    toile.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:-1;pointer-events:none;opacity:0;transition:opacity .45s ease';
    try {
      gl = toile.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    } catch (e) { gl = null; }
    if (!gl) return false;
    var vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return false;
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['img', 'prof', 'map', 'cam', 'focale'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    gl.uniform1i(loc.img, 0); gl.uniform1i(loc.prof, 1);
    texImg = texture(); texProf = texture();
    toile.addEventListener('webglcontextlost', function (e) { e.preventDefault(); perdu = true; masquer(); });
    return true;
  }

  /* La toile se glisse DANS la couche visible, sous ses enfants (grande roue,
     sapin, étals interactifs…) : ils restent cliquables et au-dessus du décor. */
  function placer(el) {
    if (toile.parentNode !== el) el.insertBefore(toile, el.firstChild);
  }

  function masquer() {
    if (toile) toile.style.opacity = '0';
    H.classList.remove('p25-actif');
    pret = false; actuel = ''; demande = '';
  }

  function coucheVisible() {
    var c = D.querySelector('.ff-couche.ff-vu');
    if (!c) return null;
    var m = MOTIF.exec(getComputedStyle(c).backgroundImage || '');
    return m ? { el: c, nom: m[1], url: 'decors/' + m[1] + '.webp' } : null;
  }

  function charger(src) {
    return new Promise(function (ok, ko) {
      var i = new Image(); i.decoding = 'async';
      i.onload = function () { ok(i); }; i.onerror = ko; i.src = src;
    });
  }

  function dimensionner() {
    var r = Math.min(W.devicePixelRatio || 1, souris ? 1.25 : 1);   // le décor source fait 2048 px : inutile d'aller au-delà
    var w = Math.round(toile.clientWidth * r), h = Math.round(toile.clientHeight * r);
    var max = 2048; if (w > max) { h = Math.round(h * max / w); w = max; }
    if (toile.width !== w || toile.height !== h) { toile.width = w; toile.height = h; dernierMap = ''; }
  }

  /* Même cadrage que la couche CSS (background-size: cover + background-position). */
  function cadrer(el) {
    var cs = getComputedStyle(el), pos = (cs.backgroundPosition || '50% 40%').split(' ');
    var px = (parseFloat(pos[0]) || 50) / 100, py = (parseFloat(pos[1] || pos[0]) || 40) / 100;
    var cw = toile.clientWidth, ch = toile.clientHeight, s = Math.max(cw / imgL, ch / imgH);
    var dw = imgL * s, dh = imgH * s, ox = (cw - dw) * px, oy = (ch - dh) * py;
    var cle = [cw / dw, ch / dh, -ox / dw, -oy / dh].map(function (x) { return x.toFixed(5); }).join();
    if (cle !== dernierMap) {
      gl.uniform4f(loc.map, cw / dw, ch / dh, -ox / dw, -oy / dh);
      dernierMap = cle; dernier = [9, 9];
    }
  }

  function basculer(info) {
    demande = info.nom;
    toile.style.opacity = '0';
    Promise.all([charger(info.url), charger('decors/profondeur/' + info.nom + '.webp')]).then(function (r) {
      if (demande !== info.nom || perdu) return;
      setTimeout(function () {
        if (demande !== info.nom || perdu) return;
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texImg);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, r[0]);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texProf);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, r[1]);
        imgL = r[0].naturalWidth; imgH = r[0].naturalHeight;
        actuel = info.nom; pret = true; dernierMap = '';
        placer(info.el); dimensionner(); cadrer(info.el); dessiner(true);
        H.classList.add('p25-actif');
        toile.style.opacity = '1';
      }, 350);
    }, function () { if (demande === info.nom) masquer(); });
  }

  function dessiner(force) {
    if (!force && Math.abs(cam[0] - dernier[0]) < 2e-4 && Math.abs(cam[1] - dernier[1]) < 2e-4) return;
    var ampl = souris ? 0.016 : 0.011;
    gl.viewport(0, 0, toile.width, toile.height);
    gl.uniform2f(loc.cam, -cam[0] * ampl, -cam[1] * ampl * 0.6);
    gl.uniform1f(loc.focale, 0.6);   // plan du marché immobile : les objets cliquables restent calés
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    dernier = [cam[0], cam[1]];
  }

  /* Garde-fou : si l'appareil n'arrive plus à suivre (moins de ~36 images/s
     pendant 3 secondes), la caméra 2,5D se coupe pour la session et le décor
     CSS d'origine reprend sa place. */
  var mesureN = 0, mesureDebut = 0, pretDepuis = 0;
  function surveiller(t) {
    if (!pret) { mesureDebut = 0; pretDepuis = 0; return; }
    if (!pretDepuis) pretDepuis = t;
    if (t - pretDepuis < 2000) return;          // laisser le chargement se terminer
    if (!mesureDebut) { mesureDebut = t; mesureN = 0; return; }
    mesureN++;
    if (t - mesureDebut >= 3000) {
      if (mesureN / ((t - mesureDebut) / 1000) < 36) {
        tropLent = true;
        try { sessionStorage.setItem('p25-off', '1'); } catch (e) {}
      }
      mesureDebut = t; mesureN = 0;
    }
  }

  function boucle(t) {
    surveiller(t);
    if (D.hidden || econome() || perdu) { enMarche = false; masquer(); return; }
    requestAnimationFrame(boucle);
    image++;
    if (image & 1) return;                        // 30 images/s suffisent pour une caméra lente
    var info = coucheVisible();
    if (!info) { if (pret) masquer(); actuel = ''; return; }
    if (info.nom !== actuel && info.nom !== demande) { basculer(info); return; }
    if (!pret) return;
    // caméra : la souris sur PC, une lente dérive automatique sinon
    if (!souris || t - dernierMouvement > 4000) {
      var s = (t - t0) / 1000;
      cible[0] = Math.sin(s * 0.21) * 0.75;
      cible[1] = Math.cos(s * 0.13) * 0.45;
    }
    cam[0] += (cible[0] - cam[0]) * 0.05;
    cam[1] += (cible[1] - cam[1]) * 0.05;
    placer(info.el); dimensionner(); cadrer(info.el); dessiner(false);
  }

  function demarrer() {
    if (enMarche || perdu || econome()) return;
    enMarche = true; t0 = performance.now();
    requestAnimationFrame(boucle);
  }

  function lancer() {
    if (!D.querySelector('.ff-couche')) return false;
    if (!installer()) { if (toile && toile.parentNode) toile.parentNode.removeChild(toile); return true; }
    if (souris) {
      W.addEventListener('pointermove', function (e) {
        cible[0] = (e.clientX / W.innerWidth - 0.5) * 2;
        cible[1] = (e.clientY / W.innerHeight - 0.5) * 2;
        dernierMouvement = performance.now();
      }, { passive: true });
    }
    D.addEventListener('visibilitychange', demarrer);
    new MutationObserver(demarrer).observe(H, { attributes: true, attributeFilter: ['class'] });
    if (mq && mq.addEventListener) mq.addEventListener('change', demarrer);
    W.addEventListener('resize', function () { dernierMap = ''; }, { passive: true });
    demarrer();
    return true;
  }

  W.__p25etat = function () { return { gl: !!gl, pret: pret, actuel: actuel, demande: demande, enMarche: enMarche, perdu: perdu, econome: econome(), essais: essais }; };
  var essais = 0;
  (function attendre() {
    if (lancer() || ++essais > 40) return;
    setTimeout(attendre, 250);
  })();
})();
