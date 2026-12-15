// ============================================================
// Fort Énigma -- VEILLE QUOTIDIENNE : le site en ligne = GitHub ?
// ------------------------------------------------------------
// Une fois par jour (5 h 30, heure de Paris), Netlify compare les fichiers
// servis par le Fort avec ceux de la branche main sur GitHub
// (lezardgraphique/fort-enigma), à l'octet près (empreinte SHA-256).
//
//   - Tout est identique : rien à faire, l'état est noté « à jour ».
//   - Un écart (un envoi sur GitHub qui n'a pas été publié, une
//     publication ratée, un fichier modifié à la main…) : si le dernier
//     commit de main a moins de 15 min, une publication est sans doute en
//     cours (rien à signaler) ; sinon
//       · si la variable FORT_BUILD_HOOK est définie (crochet de
//         publication Netlify), on relance la publication depuis GitHub ;
//       · dans tous les cas, l'écart est noté dans l'état du Fort
//         (/api/etat → synchro), repris par la vigie horaire, qui donne
//         l'alerte (journal « [ALERTE-FORT] » et ticket GitHub si
//         GITHUB_ALERTES_TOKEN est défini).
// Aucune clé n'est nécessaire : le dépôt est public.
//
// Délai : le planificateur Netlify coupe la tâche au bout d'environ 15 s
// (réponse 499, constatée le 14/12/2026 : la veille n'avait rien noté).
// Tout doit donc tenir en ~10 s : 4 s pour lire le commit, 6 s par
// fichier (lectures en parallèle), et plus d'attente de 90 s.
// La tâche note d'abord « synchro-tentative » : si elle est coupée avant la
// fin, la vigie horaire le voit et donne l'alerte (problème « synchro-veille »).
// ============================================================
import { magasin } from "../lib/vigie.mjs";

// Laboratoire 3D : planification désactivée (cette tâche ne tourne que sur le jeu officiel).
export const config = {};

export const FICHIERS = ["index.html", "sw.js", "version.json", "robots.txt", "sitemap.xml", "mentions-legales.html"];
const DEPOT = "lezardgraphique/fort-enigma";

function env(k) { try { return Netlify.env.get(k); } catch (e) { return process.env[k]; } }

async function empreinte(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const DELAI_COMMIT = 4000, DELAI_FICHIER = 6000, COMMIT_RECENT = 15 * 6e4;

export async function lire(url, f = fetch, ms = DELAI_FICHIER) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await f(url, { signal: c.signal, headers: { "user-agent": "Fort-Enigma-Veille", "cache-control": "no-cache" } });
    if (r.status !== 200) return { statut: r.status };
    const buf = await r.arrayBuffer();
    return { statut: 200, h: await empreinte(buf), buf };
  } catch (e) { return { statut: 0 }; }
  finally { clearTimeout(t); }
}

// ---- Écart sur un fichier HTML : de quoi s'agit-il ? ----
// Netlify peut modifier le HTML au moment de le servir (injection de code
// « Snippet injection », extension…) : la publication est alors identique
// à GitHub, mais pas le fichier servi (constaté le 15/12/2026 sur
// index.html et mentions-legales.html). analyserHtml() cherche si le
// fichier en ligne = le fichier GitHub + des balises ajoutées (<script>,
// <link>, <meta>, <noscript>, espaces). Un tel ajout n'est toléré QUE si
// son empreinte figure dans la variable Netlify FORT_AJOUTS_ACCEPTES
// (empreintes séparées par des virgules, 12 premiers caractères
// suffisent) : un script ajouté par un tiers reste donc signalé. Dans
// tous les cas, l'écart est décrit (ajout et son empreinte, ou position
// de la première différence) pour qu'on sache quoi regarder.
const AJOUT = /(?:\s+|<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>|<noscript\b[^>]*>[\s\S]*?<\/noscript\b[^>]*>|<link\b[^>]*>|<meta\b[^>]*>)+/iy;
export const AJOUTS_MAX = 5, AJOUTS_TAILLE_MAX = 50000;
const court = (s, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);

export async function analyserHtml(enLigne, github) {
  const L = new TextDecoder().decode(enLigne), G = new TextDecoder().decode(github);
  const ajouts = []; let i = 0, j = 0, taille = 0;
  while (i < L.length || j < G.length) {
    if (i < L.length && j < G.length && L.charCodeAt(i) === G.charCodeAt(j)) { i++; j++; continue; }
    // écart : un ajout commence ici, ou au dernier « < » commun (ex. « <script » contre « </body> »)
    let m = null;
    const dernier = L.lastIndexOf("<", i);
    for (const k of [i, dernier >= i - 200 ? dernier : -1]) {
      if (k < 0 || k > i) continue;
      AJOUT.lastIndex = k; const r = AJOUT.exec(L);
      if (!r || !r[0].length) continue;
      const jj = j - (i - k);   // même point dans le fichier GitHub
      const n = Math.min(8, G.length - jj);   // court : un 2ᵉ ajout peut suivre de près
      for (const fin of new Set([k + r[0].length, k + r[0].trimEnd().length])) {   // sans les espaces finaux, s'ils existent aussi sur GitHub
        if (fin > k && L.slice(fin, fin + n) === G.slice(jj, jj + n) && (n > 0 || fin === L.length)) { m = { debut: k, fin, recul: i - k }; break; }
      }
      if (m) break;
    }
    if (!m || ajouts.length >= AJOUTS_MAX || taille + (m.fin - m.debut) > AJOUTS_TAILLE_MAX) {
      return { type: "different", decalage: j, enLigne: court(L.slice(Math.max(0, i - 20), i + 60)), github: court(G.slice(Math.max(0, j - 20), j + 60)), tailleEnLigne: enLigne.byteLength, tailleGithub: github.byteLength };
    }
    const texte = L.slice(m.debut, m.fin);
    if (texte.trim()) ajouts.push(texte);
    taille += texte.length;
    i = m.fin; j = j - m.recul;
  }
  if (!ajouts.length) return { type: "espaces" };   // seuls des espaces diffèrent
  const h = await empreinte(new TextEncoder().encode(ajouts.join("\n")));
  return { type: "ajout", empreinte: h.slice(0, 12), extrait: ajouts.map((a) => court(a, 60)).join(" + ") };
}

export function ajoutAccepte(emp, liste) {
  return !!emp && String(liste || "").split(",").map((s) => s.trim().toLowerCase()).some((s) => s.length >= 8 && emp.startsWith(s.slice(0, 12)));
}

// dernier commit de main (pour lire les fichiers à ce commit précis, sans cache) ; repli : « main »
export async function commitMain(f = fetch, ms = DELAI_COMMIT) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await f("https://api.github.com/repos/" + DEPOT + "/commits/main", { signal: c.signal, headers: { accept: "application/vnd.github+json", "user-agent": "Fort-Enigma-Veille" } });
    if (r.status === 200) { const j = await r.json(); if (j && /^[0-9a-f]{40}$/.test(j.sha)) return { sha: j.sha, titre: String((j.commit && j.commit.message) || "").split("\n")[0].slice(0, 120), date: j.commit && j.commit.committer && j.commit.committer.date || null }; }
  } catch (e) {}
  finally { clearTimeout(t); }
  return { sha: "main", titre: null, date: null };
}

function decrire(x) {
  if (x.etat === "absent-en-ligne") return x.nom + " (absent en ligne)";
  const a = x.analyse;
  if (!a) return x.nom;
  if (a.type === "ajout") return x.nom + " (ajout en ligne, empreinte " + a.empreinte + " : " + a.extrait + ")";
  if (a.type === "different") return x.nom + " (différent à l'octet " + a.decalage + " ; en ligne « " + a.enLigne + " », GitHub « " + a.github + " » ; " + a.tailleEnLigne + " / " + a.tailleGithub + " octets)";
  return x.nom;
}

export async function comparer({ base, f = fetch, maintenant = Date.now(), acceptes = "" }) {
  const commit = await commitMain(f);
  const res = await Promise.all(FICHIERS.map(async (nom) => {
    const [enLigne, github] = await Promise.all([
      lire(base + "/" + nom + "?veille=" + maintenant, f),
      lire("https://raw.githubusercontent.com/" + DEPOT + "/" + commit.sha + "/" + nom, f),
    ]);
    let etat = "identique", analyse = null;
    if (github.statut !== 200) etat = "github-illisible";
    else if (enLigne.statut !== 200) etat = "absent-en-ligne";
    else if (enLigne.h !== github.h) {
      etat = "different";
      if (/\.html$/.test(nom)) {
        try { analyse = await analyserHtml(enLigne.buf, github.buf); } catch (e) { analyse = null; }
        if (analyse && (analyse.type === "espaces" || (analyse.type === "ajout" && ajoutAccepte(analyse.empreinte, acceptes)))) etat = "ajout-accepte";
      }
    }
    return { nom, etat, analyse };
  }));
  const ecarts = res.filter((x) => x.etat === "different" || x.etat === "absent-en-ligne");
  const illisibles = res.filter((x) => x.etat === "github-illisible");
  const tolere = res.filter((x) => x.etat === "ajout-accepte");
  const dateCommit = commit.date ? Date.parse(commit.date) : NaN;
  return {
    verifie: maintenant,
    commitRecent: Number.isFinite(dateCommit) && maintenant - dateCommit < COMMIT_RECENT,
    commit: commit.sha === "main" ? null : commit.sha.slice(0, 7),
    commitTitre: commit.titre,
    ok: ecarts.length === 0 && illisibles.length < FICHIERS.length,
    controleImpossible: illisibles.length === FICHIERS.length,
    ecarts: ecarts.map(decrire),
    toleres: tolere.map((x) => x.nom + (x.analyse && x.analyse.empreinte ? " (ajout accepté " + x.analyse.empreinte + ")" : " (espaces seulement)")),
  };
}

export async function relancerPublication(hook, f = fetch) {
  if (!hook || !/^https:\/\/api\.netlify\.com\/build_hooks\/[A-Za-z0-9]+$/.test(hook)) return null;
  try { const r = await f(hook + "?trigger_title=" + encodeURIComponent("Veille quotidienne : resynchronisation avec GitHub"), { method: "POST" }); return r.status; }
  catch (e) { return 0; }
}

export default async () => {
  const t = Date.now();
  try {
    const store = await magasin("vigie");
    const base = (env("URL") || "https://fort-enigma.netlify.app").replace(/\/$/, "");
    console.log("[FORT-SYNCHRO] Début de la veille quotidienne.");
    await store.setJSON("synchro-tentative", { debut: t }).catch(() => {});   // si la tâche est coupée, la vigie le verra
    const r = await comparer({ base, maintenant: t, acceptes: env("FORT_AJOUTS_ACCEPTES") });
    if (r.toleres.length) console.log("[FORT-SYNCHRO] Écart toléré : " + r.toleres.join(", ") + ".");
    r.relance = null;
    if (!r.ok && !r.controleImpossible && r.commitRecent) {   // commit de moins de 15 min : publication sans doute en cours
      r.ok = true; r.relance = "publication en cours (commit récent), écart non compté : " + r.ecarts.join(", ");
      console.log("[FORT-SYNCHRO] Écart ignoré : commit de main trop récent, publication sans doute en cours (" + r.ecarts.join(", ") + ").");
    } else if (!r.ok && !r.controleImpossible) {
      const statut = await relancerPublication(env("FORT_BUILD_HOOK"));
      r.relance = statut == null ? "aucun crochet de publication (FORT_BUILD_HOOK)" : statut >= 200 && statut < 300 ? "publication relancée depuis GitHub" : "échec de la relance (statut " + statut + ")";
      console.error("[ALERTE-FORT] ATTENTION synchro-github — le site en ligne diffère de GitHub (" + r.ecarts.join(", ") + ") ; " + r.relance + ".");
    } else if (r.controleImpossible) console.error("[ALERTE-FORT] ATTENTION synchro-github — GitHub illisible, contrôle impossible aujourd'hui.");
    else console.log("[FORT-SYNCHRO] Site en ligne identique à GitHub (commit " + (r.commit || "main") + ").");
    await store.setJSON("synchro", r);
    return new Response("ok");
  } catch (e) {
    console.error("[ALERTE-FORT] PANNE veille-github — la veille quotidienne a échoué :", e && e.message);
    return new Response("erreur", { status: 500 });
  }
};
