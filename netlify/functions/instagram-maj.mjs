// Fort Énigma — rafraîchit toutes les heures le dernier post Instagram.
import { getStore } from "@netlify/blobs";
import { mettreAJour } from "./instagram.mjs";

// Laboratoire 3D : planification désactivée (cette tâche ne tourne que sur le jeu officiel).
export const config = {};

export default async () => {
  try { await mettreAJour(getStore("instagram")); } catch (e) { console.error(e.message); }
  return new Response("ok");
};
