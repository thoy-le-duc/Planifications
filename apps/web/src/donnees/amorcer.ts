/**
 * T11 — page `/diagnostic/amorcer.html`, pour les tests de bout en bout (e2e/plan.e2e.ts, contrat
 * en tête) : remplit la base locale PowerSync de l'utilisateur de TEST du jeu de T07 (ferme
 * d'exemple, 400 emplacements), sans serveur.
 *
 * T13 — `?jeu=aujourdhui&date=AAAA-MM-JJ` : la ferme du jour à la place (src/ecrans/aujourdhui/
 * test/ferme-du-jour.ts, datée relativement à `date`), dans la base de SON utilisateur de test ;
 * contrat : src/ecrans/aujourdhui/test/contrat.ts, « Amorçage ». T22 — `?jeu=aujourdhui-travaux` : la
 * même ferme, avec des travaux prévus (fermeDuJour(date, { travaux: true })).
 *
 * T144 — `?jeu=serie&grande=1` : en plus, 240 planches et 2 400 occupations (src/ecrans/serie/test/ferme-serie-grande.ts ;
 * e2e/remplir.e2e.ts).
 *
 * T12 — `?jeu=serie` : la ferme du plan (src/ecrans/serie/test/ferme-serie.ts : chapelle C3 de
 * T04, batavia de T02), dans la base de SON utilisateur de test ; contrat :
 * src/ecrans/serie/test/contrat.ts, « Amorçage ». Hors navigation, hors service worker et hors
 * précache, jamais liée depuis l'appli, comme /diagnostic/synchro.html.
 *
 * T13b — `?jeu=aujourdhui-grande-ferme&date=AAAA-MM-JJ` : la grande ferme d'Aujourd'hui
 * (src/ecrans/aujourdhui/test/grande-ferme.ts : 3 000 séries actives, ≈ 51 000 événements, datée
 * relativement à `date`), dans la base de SON utilisateur de test (e2e/aujourdhui-grande-ferme.e2e.ts).
 *
 * T24 — `?jeu=itineraires&date=AAAA-MM-JJ` : la ferme des itinéraires
 * (src/ecrans/itineraires/test/ferme-itineraires.ts, datée relativement à `date`), dans la base
 * de SON utilisateur de test ; contrat : src/ecrans/itineraires/test/contrat.ts, « Amorçage ».
 *
 * T28c — `?jeu=t07-place` : la même ferme, placée (origine du plan, serres, contours, bâtiments, planches ;
 * packages/sync/src/test/placement-t07.ts), pour e2e/vue-3d-jumeau.e2e.ts.
 *
 * T91 — `?jeu=aujourdhui&date=…&place=1` : la ferme du jour, chaque zone de premier niveau avec un contour (la 3D ne dessine que ce qui est placé ; e2e/vue-3d-plants.e2e.ts).
 * T185 — `?jeu=aujourdhui&date=…&tardive=1` : la tomate occupe aussi T2-P05, à la fin passée : lue après les cartes (e2e/traitement.e2e.ts).
 * T195 — `&phyto=1` (avec `jeu=aujourdhui` ou `jeu=aujourdhui-grande-ferme`) : 24 produits phyto ; `&traitements=N`, autant de
 * traitements sur 600 jours ; `&stock=1`, un stock suivi ; `&amm=1`, de vrais N° AMM, tous en stock (src/ecrans/ferme/phyto/test/jeu-stock.ts, e2e/stock-produits.e2e.ts).
 * T14b — `?jeu=import` : la ferme de l'import (src/ecrans/import/test/ferme-import.ts, dates fixes).
 * T85 — `?jeu=placement&planches=1` : « Tunnel 1 » a trois planches non placées (e2e/parcelle-planches.e2e.ts).
 * T81 — `?jeu=placement&tunnel=1` : « Tunnel 1 » est une zone de type tunnel (e2e/serre-zone.e2e.ts).
 * T28h — `?jeu=placement&origine=1&sites=2` : en plus, un second site « Verger nord » à 20 km (e2e/placement-adresse.e2e.ts).
 * T28b — `?jeu=placement` : la ferme du placement (src/ecrans/placement/test/ferme-placement.ts :
 * gérant, sans point de départ, rien de placé), dans la base de SON utilisateur de test
 * (e2e/placement.e2e.ts).
 * T10i — `?jeu=refus&date=AAAA-MM-JJ` : la ferme du jour (comme `?jeu=aujourdhui`) et 101 refus de
 * synchro (src/ecrans/ferme/test/refus.ts : 100 de l'utilisateur de test, datés d'avant l'heure
 * du navigateur, et 1 d'un autre utilisateur), dans la base de SON utilisateur de test
 * (e2e/refus.e2e.ts).
 *
 * T49 — `?jeu=ferme-neuve` : une ferme neuve, ni saison, ni zone, ni planche, ni série
 * (src/ecrans/parcellaire/test/ferme-neuve.ts) ; T50 : `&zones=Z&planches=P&series=S` y ajoute la
 * saison de l'année, Z zones de P planches et S séries, dans la base de SON utilisateur de test
 * (e2e/demarrer-ferme.e2e.ts).
 *
 * T122a — `?jeu=ferme-240` : une ferme fictive de 240 planches sous de grandes serres, de l'année du navigateur
 * (src/ecrans/plan3d/test/ferme-240.ts), pour régler et mesurer la 3D à cette échelle. T128 : `&couverture=verre_solaire` : ses serres en
 * verre et panneaux solaires, un hangar solaire à côté.
 *
 * T142 — `?jeu=asperges` : la ferme du plan et des asperges (src/ecrans/dicter/test/ferme-asperges.ts ;
 * e2e/plantation.e2e.ts), dans la base de l'utilisateur de `?jeu=serie`.
 *
 * Garde-fous : seule la base de l'utilisateur du jeu (identifiant de test, jamais un vrai compte)
 * est ouverte, sans session ; la synchro n'est jamais branchée (aucun appel à connect()), et la
 * file d'envoi est vidée : rien de ce jeu ne partira vers un serveur.
 */
import type { BaseLocale } from '@planif/sync';
import { remplirJeuT07, type JeuT07 } from '../../../../packages/sync/src/test/jeu-t07.ts';
import { placerJeuT07 } from '../../../../packages/sync/src/test/placement-t07.ts';
import { ajouterJours, type DateCalendaire } from '@planif/core';
import { cleTravail, ecrireFermeDuJour, EMPLACEMENT, fermeDuJour, SERIE } from '../ecrans/aujourdhui/test/ferme-du-jour.ts';
import { ajouterStock } from '../ecrans/ferme/phyto/test/jeu-stock.ts';
import { ecrireGrandeFerme, grandeFerme } from '../ecrans/aujourdhui/test/grande-ferme.ts';
import { ecrireFermeItineraires, fermeItineraires } from '../ecrans/itineraires/test/ferme-itineraires.ts';
import { ecrireRefus, REFUS_DU_JEU_TOTAL, refusDuJeu } from '../ecrans/ferme/test/refus.ts';
import { ecrireFermeSerie, fermeSerie } from '../ecrans/serie/test/ferme-serie.ts';
import { ajouterGrandChamp } from '../ecrans/serie/test/ferme-serie-grande.ts';
import { ajouterAsperges } from '../ecrans/dicter/test/ferme-asperges.ts';
import { ecrireFermeImport, fermeImport } from '../ecrans/import/test/ferme-import.ts';
import { ecrireFermePlacement, fermePlacement } from '../ecrans/placement/test/ferme-placement.ts';
import { ecrireFermeNeuve, fermeNeuve } from '../ecrans/parcellaire/test/ferme-neuve.ts';
import { ecrireFerme240, ferme240 } from '../ecrans/plan3d/test/ferme-240.ts';
import { ouvrirBaseLocale } from './ouvrir.ts';

interface Amorcage {
  readonly utilisateurId?: string;
  readonly fermeId?: string;
  readonly lignes?: number;
  readonly erreur?: string;
}

function publier(a: Amorcage): void {
  (window as unknown as { __amorcage?: Amorcage }).__amorcage = a;
  const etat = document.getElementById('etat');
  if (etat !== null) etat.textContent = a.erreur === undefined ? `Base remplie : ${String(a.lignes ?? 0)} lignes.` : `Échec : ${a.erreur}`;
}

/** Le jeu calculé sans rien écrire : ses identifiants (graine 7) et le nombre de lignes. */
async function jeuSansEcrire(): Promise<JeuT07> {
  const nulle: Pick<BaseLocale, 'writeTransaction'> = {
    writeTransaction: (fn) => fn({ getAll: () => Promise.resolve([]), execute: () => Promise.resolve(undefined) }),
  };
  return remplirJeuT07(nulle);
}

/**
 * Ouvre la base de `utilisateurId`, la remplit par `remplir` si la ferme n'y est pas déjà, vide la
 * file d'envoi : rien d'un jeu ne doit partir vers un serveur, ni compter comme saisie en attente.
 */
async function remplirBase(utilisateurId: string, fermeId: string, remplir: (base: BaseLocale) => Promise<unknown>): Promise<void> {
  const { base, fermer } = ouvrirBaseLocale(utilisateurId);
  try {
    const deja = await base.getAll<{ id: string }>('SELECT id FROM ferme WHERE id = ?', [fermeId]);
    if (deja.length === 0) await remplir(base);
    await base.writeTransaction(async (tx) => {
      await tx.execute('DELETE FROM ps_crud');
    });
  } finally {
    await fermer();
  }
}

async function amorcerT07(): Promise<Amorcage> {
  const jeu = await jeuSansEcrire();
  await remplirBase(jeu.utilisateurId, jeu.principale.fermeId, (base) => remplirJeuT07(base));
  const lignes = Object.values(jeu.lignes).reduce((total, n) => total + n, 0);
  return { utilisateurId: jeu.utilisateurId, fermeId: jeu.principale.fermeId, lignes };
}

/** T28c : la grande ferme de T07, placée (packages/sync/src/test/placement-t07.ts). */
async function amorcerT07Place(): Promise<Amorcage> {
  const jeu = await jeuSansEcrire();
  await remplirBase(jeu.utilisateurId, jeu.principale.fermeId, async (base) => {
    await remplirJeuT07(base);
    await placerJeuT07(base, jeu.principale.fermeId);
  });
  const lignes = Object.values(jeu.lignes).reduce((total, n) => total + n, 0);
  return { utilisateurId: jeu.utilisateurId, fermeId: jeu.principale.fermeId, lignes };
}

/** T148 : les planches de chaque zone placées côte à côte : une planche seulement rangée n'a pas de pastille (T91). */
async function placerLesPlanches(base: BaseLocale, fermeId: string): Promise<void> {
  const planches = await base.getAll<{ id: string; zone_id: string }>('SELECT id, zone_id FROM emplacement WHERE ferme_id = ? ORDER BY zone_id, code', [fermeId]);
  await base.writeTransaction(async (tx) => {
    const rang = new Map<string, number>();
    for (const p of planches) {
      const i = rang.get(p.zone_id) ?? 0;
      rang.set(p.zone_id, i + 1);
      await tx.execute('UPDATE emplacement SET placement_x_m = 0, placement_y_m = ?, orientation_deg = 90 WHERE id = ?', [3 - 1.8 * i, p.id]);
    }
  });
}

/**
 * T148 (e2e/vue-3d-travailler.e2e.ts) : l'utilisateur de la ferme du jour devient ouvrier (« Moi »),
 * la grelinette est attribuée à un collègue, et un produit phyto existe.
 */
async function faireEquipier(base: BaseLocale, date: string, utilisateurId: string, fermeId: string): Promise<void> {
  const C = `${date}T06:00:00.000Z`;
  const id = (n: number) => `0192f0c1-1480-7000-8000-0000000000${String(n)}`;
  const membres = await base.getAll<{ id: string }>('SELECT id FROM membre WHERE utilisateur_id = ? AND ferme_id = ?', [utilisateurId, fermeId]);
  await base.writeTransaction(async (tx) => {
    await tx.execute("UPDATE membre SET role = 'equipier' WHERE utilisateur_id = ? AND ferme_id = ?", [utilisateurId, fermeId]);
    const personne = 'INSERT INTO personne (id, ferme_id, prenom, membre_id, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?)';
    await tx.execute(personne, [id(11), fermeId, 'Moi', membres[0]?.id ?? null, C, C]);
    await tx.execute(personne, [id(12), fermeId, 'Paul', null, C, C]);
    await tx.execute('INSERT INTO attribution (id, ferme_id, personne_id, cle_tache, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?)', [id(21), fermeId, id(12), cleTravail(SERIE.batavia, 0, ajouterJours(date as DateCalendaire, -12)), C, C]);
    await tx.execute(
      'INSERT INTO produit_phyto (id, ferme_id, nom_commercial, substance_active, delai_avant_recolte_jours, utilisable_en_bio, cree_le, modifie_le) VALUES (?, ?, ?, ?, 5, 0, ?, ?)',
      [id(31), fermeId, 'Soufre test', 'soufre', C, C],
    );
  });
}

/**
 * T13 : la ferme du jour, datée relativement à `date` ('AAAA-MM-JJ'). T22 : `travaux`, la même
 * ferme avec des travaux prévus dans les itinéraires et les séries (?jeu=aujourdhui-travaux).
 */
async function amorcerAujourdhui(date: string, travaux: boolean, placer = false, tardive = false, equipier = false): Promise<Amorcage> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date invalide : « ${date} » (AAAA-MM-JJ attendu)`);
  const options = { travaux };
  const ferme = fermeDuJour(date, options);
  await remplirBase(ferme.utilisateurId, ferme.fermeId, async (base) => {
    await ecrireFermeDuJour(base, date, options);
    if (placer) await donnerUnContourAuxZones(base, ferme.fermeId);
    if (equipier) {
      await faireEquipier(base, date, ferme.utilisateurId, ferme.fermeId);
      await placerLesPlanches(base, ferme.fermeId);
    }
    if (tardive) {
      await base.writeTransaction(async (tx) => {
        const j = (n: number) => ajouterJours(date as DateCalendaire, n);
        await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, position_m, prevu_du, prevu_au) VALUES (?, ?, ?, ?, 30, 0, ?, ?)', ['0192f0c1-1313-7000-8000-00000000f185', ferme.fermeId, EMPLACEMENT.t2p05, SERIE.tomate, j(-90), j(-5)]);
      });
    }
  });
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/**
 * T91 : la 3D ne dessine que ce qui est placé. `&place=1` donne à chaque zone de premier niveau un rectangle de
 * 34 × 8 m, l'un au-dessus de l'autre à 12 m d'écart (compacts comme la ferme, la caméra les voit de près), pour que la ferme du jour apparaisse dans la scène (e2e/vue-3d-plants.e2e.ts).
 */
async function donnerUnContourAuxZones(base: BaseLocale, fermeId: string): Promise<void> {
  const zones = await base.getAll<{ id: string }>('SELECT id FROM zone WHERE ferme_id = ? AND zone_parente_id IS NULL AND contour IS NULL ORDER BY id', [fermeId]);
  await base.writeTransaction(async (tx) => {
    for (const [i, z] of zones.entries()) {
      const contour = [{ x: 0, y: 12 * i }, { x: 34, y: 12 * i }, { x: 34, y: 12 * i + 8 }, { x: 0, y: 12 * i + 8 }];
      await tx.execute('UPDATE zone SET contour = ? WHERE id = ?', [JSON.stringify(contour), z.id]);
    }
  });
}

/** T13b : la grande ferme d'Aujourd'hui, datée relativement à `date` ('AAAA-MM-JJ'). */
async function amorcerGrandeFerme(date: string): Promise<Amorcage> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date invalide : « ${date} » (AAAA-MM-JJ attendu)`);
  const ferme = grandeFerme(date);
  await remplirBase(ferme.utilisateurId, ferme.fermeId, (base) => ecrireGrandeFerme(base, date));
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T12 : la ferme du plan (dates fixes). */
async function amorcerSerie(grande = false): Promise<Amorcage> {
  const ferme = fermeSerie();
  await remplirBase(ferme.utilisateurId, ferme.fermeId, async (base) => {
    await ecrireFermeSerie(base);
    if (grande) await ajouterGrandChamp(base);
  });
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T24 : la ferme des itinéraires, datée relativement à `date` ('AAAA-MM-JJ'). */
async function amorcerItineraires(date: string): Promise<Amorcage> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date invalide : « ${date} » (AAAA-MM-JJ attendu)`);
  const ferme = fermeItineraires(date);
  await remplirBase(ferme.utilisateurId, ferme.fermeId, (base) => ecrireFermeItineraires(base, date));
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T10i : la ferme du jour et les refus du jeu, datés d'avant l'heure du navigateur. */
async function amorcerRefus(date: string): Promise<Amorcage> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date invalide : « ${date} » (AAAA-MM-JJ attendu)`);
  const ferme = fermeDuJour(date);
  const maintenant = new Date();
  await remplirBase(ferme.utilisateurId, ferme.fermeId, async (base) => {
    await ecrireFermeDuJour(base, date);
    await ecrireRefus(base, refusDuJeu(maintenant));
  });
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total + REFUS_DU_JEU_TOTAL };
}

/** T14b : la ferme de l'import (dates fixes). */
async function amorcerImport(): Promise<Amorcage> {
  const ferme = fermeImport();
  await remplirBase(ferme.utilisateurId, ferme.fermeId, (base) => ecrireFermeImport(base));
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T28b : la ferme du placement (sans point de départ, gérant) ; T28f : options par l'adresse. */
async function amorcerPlacement(parametres: URLSearchParams): Promise<Amorcage> {
  // T28f : `saison=1` (une saison, donc un plan et « Voir en 3D »), `origine=1` (ferme placée), `role=equipier`.
  const options = {
    ...(parametres.get('saison') === '1' ? { saison: true } : {}),
    ...(parametres.get('origine') === '1' ? { origine: true } : {}),
    ...(parametres.get('role') === 'equipier' ? { role: 'equipier' as const } : {}),
    // T28h : `sites=2` (avec `origine=1`) ajoute un second site « Verger nord » à 20 km à l'est.
    ...(parametres.get('sites') === '2' ? { deuxSites: true } : {}),
    // T81 : `tunnel=1` : « Tunnel 1 » est une zone de type tunnel (« Placer la serre »).
    ...(parametres.get('tunnel') === '1' ? { zoneTunnel: true } : {}),
    // T85 : `planches=1` : « Tunnel 1 » a trois planches non placées (« Dessiner depuis les planches »).
    ...(parametres.get('planches') === '1' ? { planchesTunnel: true } : {}),
    // T86 : `tri=1` : « Tri-tunnel » (zone tunnel) avec ses sous-zones « Manon 1 » à « Manon 3 » et leurs planches non placées.
    ...(parametres.get('tri') === '1' ? { triTunnel: true } : {}),
  };
  const ferme = fermePlacement(options);
  await remplirBase(ferme.utilisateurId, ferme.fermeId, (base) => ecrireFermePlacement(base, options));
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T122a : la ferme fictive de 240 planches. */
async function amorcerFerme240(couverture: string | null): Promise<Amorcage> {
  const annee = new Date().getFullYear();
  const f = ferme240(annee, couverture);
  await remplirBase(f.utilisateurId, f.fermeId, (base) => ecrireFerme240(base, annee, couverture));
  return { utilisateurId: f.utilisateurId, fermeId: f.fermeId, lignes: Object.values(f.lignes).reduce((n, l) => n + l.length, 0) };
}

/** T49 : la ferme neuve (rien que la ferme, son gérant et la bibliothèque commune). */
async function amorcerFermeNeuve(parametres: URLSearchParams): Promise<Amorcage> {
  // T50 : `zones=Z&planches=P&series=S` : la saison de l'année, Z zones de P planches, S séries.
  const nombre = (cle: string) => {
    const n = Number(parametres.get(cle) ?? '0');
    return Number.isInteger(n) && n >= 0 ? n : 0;
  };
  const options = { zones: nombre('zones'), planches: nombre('planches'), series: nombre('series') };
  const ferme = fermeNeuve(options);
  await remplirBase(ferme.utilisateurId, ferme.fermeId, (base) => ecrireFermeNeuve(base, options));
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

async function amorcerAsperges(): Promise<Amorcage> {
  const ferme = fermeSerie();
  await remplirBase(ferme.utilisateurId, ferme.fermeId, async (base) => {
    await ecrireFermeSerie(base);
    await ajouterAsperges(base);
  });
  return { utilisateurId: ferme.utilisateurId, fermeId: ferme.fermeId, lignes: ferme.total };
}

/** T195 : produits, traitements et stock en plus, dans la ferme déjà amorcée. */
async function avecPhyto(parametres: URLSearchParams, a: Amorcage): Promise<Amorcage> {
  const { utilisateurId, fermeId } = a;
  if (parametres.get('phyto') !== '1' || utilisateurId === undefined || fermeId === undefined) return a;
  const { base, fermer } = ouvrirBaseLocale(utilisateurId);
  try {
    await ajouterStock(base, { fermeId, utilisateurId, date: parametres.get('date') ?? '', traitements: Number(parametres.get('traitements') ?? '0'), suivi: parametres.get('stock') === '1', amm: parametres.get('amm') === '1' });
    await base.writeTransaction((tx) => tx.execute('DELETE FROM ps_crud'));
  } finally {
    await fermer();
  }
  return a;
}

function amorcer(): Promise<Amorcage> {
  const parametres = new URLSearchParams(location.search);
  const jeu = parametres.get('jeu');
  if (jeu === null) return amorcerT07();
  if (jeu === 't07-place') return amorcerT07Place();
  if (jeu === 'aujourdhui') return amorcerAujourdhui(parametres.get('date') ?? '', false, parametres.get('place') === '1', parametres.get('tardive') === '1').then((a) => avecPhyto(parametres, a));
  // T148 : `place=1` (zones placées, pour la 3D), `role=equipier`.
  if (jeu === 'aujourdhui-travaux') return amorcerAujourdhui(parametres.get('date') ?? '', true, parametres.get('place') === '1', false, parametres.get('role') === 'equipier');
  if (jeu === 'aujourdhui-grande-ferme') return amorcerGrandeFerme(parametres.get('date') ?? '').then((a) => avecPhyto(parametres, a));
  if (jeu === 'serie') return amorcerSerie(parametres.get('grande') === '1');
  if (jeu === 'asperges') return amorcerAsperges();
  if (jeu === 'itineraires') return amorcerItineraires(parametres.get('date') ?? '');
  if (jeu === 'refus') return amorcerRefus(parametres.get('date') ?? '');
  if (jeu === 'import') return amorcerImport();
  if (jeu === 'placement') return amorcerPlacement(parametres);
  if (jeu === 'ferme-240') return amorcerFerme240(parametres.get('couverture'));
  if (jeu === 'ferme-neuve') return amorcerFermeNeuve(parametres);
  return Promise.reject(new Error(`jeu inconnu : « ${jeu} »`));
}

amorcer().then(publier, (erreur: unknown) => {
  console.error('Amorçage impossible', erreur);
  publier({ erreur: erreur instanceof Error ? erreur.message : String(erreur) });
});
