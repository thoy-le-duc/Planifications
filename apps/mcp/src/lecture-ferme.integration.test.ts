/**
 * Tests d'acceptation T104 — l'agent lit la ferme par le serveur MCP, en lecture seule
 * (docs/backlog/T104-agent-lit-la-ferme.md), contre un vrai Postgres (même amorçage que les tests
 * d'intégration de apps/api : DATABASE_URL, base jetable `t104_…` supprimée à la fin ; sans
 * DATABASE_URL, échec en CI et saut signalé en local).
 *
 * ── Interface fixée par ces tests (le développeur la suit) ──────────────────────────────────
 *
 * Création : `creerServeur(dep)` (apps/mcp/src/serveur.ts), `dep` de type `DependancesMcp` :
 *   { pool: pg.Pool,            base de la ferme (lecture seule : le serveur n'écrit jamais)
 *     cles: TrousseauCles,      trousseau de l'API (verifierJetonAcces, apps/api/src/auth)
 *     emetteur, audience,       claims iss / aud du jeton d'accès existant (aucun nouveau type de jeton)
 *     jeton: string,            jeton d'accès de la personne connectée (celui de l'API)
 *     fermeId: string,          la ferme de la session, fixée à la connexion (variable d'environnement
 *                               en stdio) : JAMAIS un paramètre d'outil
 *     maintenant?: () => Date } horloge ; le « jour courant » est celui de Paris
 * `creerServeur()` sans argument reste permis (serveur sans outil : serveur.test.ts inchangé).
 *
 * Droits, relus en base À CHAQUE appel d'outil (pas une fois pour toutes à la connexion) : le jeton
 * est valide (signature, iss, aud, exp d'après `maintenant`) ET l'utilisateur n'est pas supprimé ET
 * il est membre ACTIF de `fermeId` (état « accepte », membre, ferme et utilisateur non supprimés :
 * règle `fermes_actives` de powersync/sync-config.yaml). Sinon : refus UNIQUE, identique à celui
 * d'une ferme inexistante : résultat `isError: true`, un seul bloc texte, exactement
 * `REFUS_FERME` ci-dessous, sans structuredContent et sans rien révéler (ni nom, ni raison).
 *
 * Rôles : la synchro (powersync/sync-config.yaml) donne les mêmes lignes à tout membre actif,
 * gérant ou équipier. L'équipier lit donc la même chose que le gérant, pas plus : jamais d'e-mail,
 * de code de connexion ni de jeton dans une réponse.
 *
 * Outils : exactement les 7 du ticket, tous annotés `readOnlyHint: true`, aucun paramètre ferme.
 *   plan_de_la_ferme  {}                                    lignes { type: 'batiment'|'zone'|'emplacement',
 *                                                             id, nom?, code?, zone_id?, sorte?, longueur_m? }
 *   series            { zone_id?, emplacement_id?, du?, au? } lignes { id, espece, statut, prevu_mise_en_place,
 *                                                             prevu_debut_recolte, prevu_fin_recolte, emplacement_ids }
 *                                                             (séries dont [mise en place, fin de récolte] touche [du, au])
 *   travaux_du_jour   { date: 'AAAA-MM-JJ' }               lignes { type: 'semis'|'plantation', serie_id, emplacement_ids }
 *   recoltes          { du, au }                             lignes { id, date, serie_id, quantite, unite } ;
 *                                                             une récolte annulée (ou sa chaîne) n'y est jamais
 *   traitements_en_cours { date? }                           lignes { id, date, produit, recolte_autorisee_le,
 *                                                             emplacement_ids } : DAR non écoulé à `date`
 *                                                             (par défaut le jour courant), recolte_autorisee_le >= date
 *   vannes            {}                                     lignes { id, numero, nom, emplacement_ids }
 *   trouver_emplacement { texte }                            { resultat: 'unique'|'ambigu'|'aucun', lignes: candidats }
 *                                                             candidat { id, code, zone_id, zone }
 *
 * Réponse de succès (tous les outils) : `isError` absent ou faux, `content[0].text` = résumé en
 * français non vide, `structuredContent` = { lignes: object[], suite: string | null } (+ `resultat`
 * pour trouver_emplacement). 200 lignes au plus par réponse ; `suite` (jeton opaque) à repasser
 * dans le paramètre `suite` de l'outil pour la page suivante, null à la dernière page. Ordre stable,
 * sans doublon ni trou d'une page à l'autre. Un `suite` invalide → refus `isError: true`, sans ligne.
 *
 * Identifiants : l'`id` Postgres de la ligne, stable. Dates `AAAA-MM-JJ`, quantités en nombres.
 *
 * trouver_emplacement : comparaison sans casse ni espaces autour, code ENTIER (« E1 » ne trouve pas
 * « E12 »), codes uniques par zone seulement (Q27) : « E1 » dans deux zones → 'ambigu' avec les deux
 * candidats, jamais « le plus proche » ; « planche 3 du tunnel 2 » = code `P3` de la zone « Tunnel 2 »
 * → 'unique' ; « planche 3 » seul, présent dans deux zones → 'ambigu' ; rien → 'aucun' (pas une
 * erreur). Emplacements supprimés ignorés.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');
const REFUS_FERME = 'Ferme introuvable.';

const OUTILS = ['plan_de_la_ferme', 'series', 'travaux_du_jour', 'recoltes', 'traitements_en_cours', 'vannes', 'trouver_emplacement'] as const;
type Outil = (typeof OUTILS)[number];
const QUESTIONS_T143 = ['place_libre', 'ce_qu_il_y_a', 'a_faire', 'total_recolte', 'recolte_possible'] as const;

/** Arguments valides de chaque outil, pour les tests qui les passent tous. */
const ARGS: Record<Outil, Record<string, unknown>> = {
  plan_de_la_ferme: {},
  series: {},
  travaux_du_jour: { date: '2026-08-05' },
  recoltes: { du: '2026-10-01', au: '2026-10-31' },
  traitements_en_cours: { date: '2026-10-10' },
  vannes: {},
  trouver_emplacement: { texte: 'E1' },
};

const PARAMETRES_ITINERAIRE = {
  mode: 'plant_maison',
  densite: { facon: 'ecartement', rangsParPlanche: 3, ecartementSurRangCm: 30 },
  dureePepiniereJours: 28,
  grainesParMotte: 1,
  plantsParMotte: 1,
  pertePepiniere: 10,
  alveolesParPlaque: 77,
  periodeUsage: null,
  typeAbri: 'tunnel',
  dureeAvantRecolteJours: 50,
  fenetreRecolteJours: 14,
  margeSecurite: 10,
  rendementAttendu: null,
  perenne: null,
};

interface Reponse {
  readonly erreur: boolean;
  readonly texte: string;
  readonly blocs: number;
  readonly structure: { lignes?: Record<string, unknown>[]; suite?: string | null; resultat?: string } | undefined;
  readonly brut: string;
}

interface Culture {
  readonly saison: string;
  readonly espece: string;
  readonly itineraire: string;
}

interface FermeDeTest {
  readonly id: string;
  readonly nom: string;
  readonly gerant: { id: string; email: string };
  readonly equipier: { id: string; email: string };
  readonly batiment: string;
  readonly zone1: string;
  readonly zone2: string;
  readonly e1Zone1: string;
  readonly e1Zone2: string;
  readonly p3Zone1: string;
  readonly p3Zone2: string;
  readonly serieZone2: string;
  readonly serieZone1: string;
  readonly vanne: string;
  readonly recolte: string;
  readonly traitement: string;
}

decrireAvecBase('T104')('T104 : l’agent lit la ferme (MCP, lecture seule)', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let a: FermeDeTest;
  let b: FermeDeTest;
  let horloge = MAINTENANT;
  const ouverts: Client[] = [];

  const jetonPour = (utilisateurId: string, emisLe: Date = MAINTENANT): Promise<string> =>
    emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, utilisateurId, emisLe);

  async function ouvrir(o: { jeton: string; fermeId: string; maintenant?: () => Date }): Promise<Client> {
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({
      pool: base.pool,
      cles,
      emetteur: EMETTEUR,
      audience: AUDIENCE,
      jeton: o.jeton,
      fermeId: o.fermeId,
      maintenant: o.maintenant ?? (() => MAINTENANT),
    }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    ouverts.push(client);
    return client;
  }

  /** Session d'un membre de la ferme `f`. */
  const sessionDe = async (u: { id: string }, f: { id: string }): Promise<Client> => ouvrir({ jeton: await jetonPour(u.id), fermeId: f.id });

  async function appeler(client: Client, nom: string, args: Record<string, unknown> = {}): Promise<Reponse> {
    const r = (await client.callTool({ name: nom, arguments: args })) as {
      isError?: boolean;
      content?: { type: string; text?: string }[];
      structuredContent?: Reponse['structure'];
    };
    const contenu = r.content ?? [];
    return {
      erreur: r.isError === true,
      texte: contenu.map((c) => c.text ?? '').join('\n'),
      blocs: contenu.length,
      structure: r.structuredContent,
      brut: JSON.stringify(r),
    };
  }

  const lignes = (r: Reponse): Record<string, unknown>[] => r.structure?.lignes ?? [];
  const ids = (r: Reponse): unknown[] => lignes(r).map((l) => l.id);

  async function creerCulture(fermeId: string): Promise<Culture> {
    const [famille, espece, itineraire, saison] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await base.pool.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Astéracées', 2, 3)`, [famille, fermeId]);
    await base.pool.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Laitue', 'legume', false, 'kg')`, [espece, fermeId, famille]);
    await base.pool.query(`INSERT INTO itineraire (id, ferme_id, espece_id, nom, mode, parametres) VALUES ($1, $2, $3, 'Batavia', 'plant_maison', $4)`, [
      itineraire,
      fermeId,
      espece,
      JSON.stringify(PARAMETRES_ITINERAIRE),
    ]);
    await base.pool.query(`INSERT INTO saison (id, ferme_id, nom, debut, fin) VALUES ($1, $2, '2026', '2026-01-01', '2026-12-31')`, [saison, fermeId]);
    return { saison, espece, itineraire };
  }

  async function creerSerie(fermeId: string, c: Culture, emplacementId: string, d: { semis: string; plantation: string; debut: string; fin: string }): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO serie (id, ferme_id, saison_id, espece_id, itineraire_id, parametres, ancre_type, ancre_date,
                          prevu_semis_pepiniere, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut)
       VALUES ($1, $2, $3, $4, $5, $6, 'plantation', $7, $8, $7, $9, $10, 30, 'en_cours')`,
      [id, fermeId, c.saison, c.espece, c.itineraire, JSON.stringify(PARAMETRES_ITINERAIRE), d.plantation, d.semis, d.debut, d.fin],
    );
    await base.pool.query(
      `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au) VALUES ($1, $2, $3, $4, 30, $5, $6)`,
      [randomUUID(), fermeId, emplacementId, id, d.plantation, d.fin],
    );
    return id;
  }

  async function creerEmplacement(fermeId: string, zoneId: string, code: string, supprime = false): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du, supprime_le)
       VALUES ($1, $2, $3, $4, 'planche', 30, '2026-01-01', $5)`,
      [id, fermeId, zoneId, code, supprime ? new Date('2026-09-01T00:00:00Z') : null],
    );
    return id;
  }

  async function evenement(fermeId: string, auteur: string, type: string, date: string, serieId: string | null, emplacements: string[], detail: unknown, remplace?: { id: string; sorte: string }): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, emplacement_ids, detail, remplace_sorte, remplace_evenement_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'tap', $7, $8, $9, $10, $11)`,
      [id, fermeId, type, date, new Date(`${date}T10:00:00Z`), auteur, serieId, emplacements, JSON.stringify(detail), remplace?.sorte ?? null, remplace?.id ?? null],
    );
    return id;
  }

  /** Une ferme complète : deux zones qui ont chacune un « E1 » et un « P3 », une série, une vanne, des récoltes, un traitement. */
  async function peuplerUneFerme(nom: string, marque: string): Promise<FermeDeTest> {
    const id = await creerFerme(base.pool, nom);
    const gerant = await creerUtilisateur(base.pool, `gerant-${marque}@secret.test`);
    const equipier = await creerUtilisateur(base.pool, `equipier-${marque}@secret.test`);
    await ajouterMembre(base.pool, gerant.id, id, { role: 'gerant' });
    await ajouterMembre(base.pool, equipier.id, id, { role: 'equipier' });
    const [batiment, zone1, zone2] = [randomUUID(), randomUUID(), randomUUID()];
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $3, 'Tunnel 1', 'tunnel'), ($2, $3, 'Tunnel 2', 'tunnel')`, [zone1, zone2, id]);
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg)
       VALUES ($1, $2, $3, 'hangar', 20, 10, 4, 0, 0, 0)`,
      [batiment, id, `Hangar ${marque}`],
    );
    const e1Zone1 = await creerEmplacement(id, zone1, 'E1');
    const e1Zone2 = await creerEmplacement(id, zone2, 'E1');
    await creerEmplacement(id, zone1, 'E12');
    await creerEmplacement(id, zone1, 'E7', true);
    const p3Zone1 = await creerEmplacement(id, zone1, 'P3');
    const p3Zone2 = await creerEmplacement(id, zone2, 'P3');
    await creerEmplacement(id, zone2, 'P1');
    const culture = await creerCulture(id);
    const serieZone2 = await creerSerie(id, culture, p3Zone2, { semis: '2026-07-08', plantation: '2026-08-05', debut: '2026-09-25', fin: '2026-10-31' });
    const serieZone1 = await creerSerie(id, culture, p3Zone1, { semis: '2026-02-01', plantation: '2026-03-01', debut: '2026-04-20', fin: '2026-05-30' });
    const vanne = randomUUID();
    await base.pool.query(`INSERT INTO secteur_irrigation (id, ferme_id, numero_vanne, nom) VALUES ($1, $2, 12, $3)`, [vanne, id, `Vanne 12 ${marque}`]);
    await base.pool.query(`INSERT INTO secteur_emplacement (id, ferme_id, secteur_irrigation_id, emplacement_id, du) VALUES ($1, $2, $3, $4, '2026-01-01')`, [randomUUID(), id, vanne, p3Zone2]);
    const recolte = await evenement(id, gerant.id, 'recolte', '2026-10-05', serieZone2, [p3Zone2], { quantite: 12, unite: 'kg' });
    await evenement(id, gerant.id, 'recolte', '2026-10-12', serieZone2, [p3Zone2], { quantite: 8, unite: 'kg' });
    await evenement(id, gerant.id, 'recolte', '2026-11-20', serieZone2, [p3Zone2], { quantite: 5, unite: 'kg' });
    const annulee = await evenement(id, gerant.id, 'recolte', '2026-10-06', serieZone2, [p3Zone2], { quantite: 99, unite: 'kg' });
    await evenement(id, gerant.id, 'recolte', '2026-10-06', serieZone2, [p3Zone2], { quantite: 99, unite: 'kg' }, { id: annulee, sorte: 'annulation' });
    const produit = randomUUID();
    await base.pool.query(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio)
       VALUES ($1, $2, $3, '2010427', 'cuivre', 21, true)`,
      [produit, id, `Bouillie ${marque}`],
    );
    const detailTraitement = (fin: string) => ({ produitPhytoId: produit, recolteAutoriseeLe: fin, dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 100 });
    const traitement = await evenement(id, gerant.id, 'traitement', '2026-10-01', null, [p3Zone2], detailTraitement('2026-10-22'));
    await evenement(id, gerant.id, 'traitement', '2026-09-20', null, [p3Zone1], detailTraitement('2026-10-05'));
    return { id, nom, gerant, equipier, batiment, zone1, zone2, e1Zone1, e1Zone2, p3Zone1, p3Zone2, serieZone2, serieZone1, vanne, recolte, traitement };
  }

  /** Ferme `G-…` avec `planches` emplacements dans une zone et `series` séries sur sa première planche. */
  async function peuplerGrandeFerme(planches: number, series: number): Promise<{ id: string; gerant: { id: string; email: string } }> {
    const id = await creerFerme(base.pool, 'Grande ferme');
    const gerant = await creerUtilisateur(base.pool, `gerant-${randomUUID()}@secret.test`);
    await ajouterMembre(base.pool, gerant.id, id, { role: 'gerant' });
    const zone = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Grande zone', 'plein_champ')`, [zone, id]);
    await base.pool.query(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du)
       SELECT gen_random_uuid(), $1, $2, 'G-' || n, 'planche', 30, '2026-01-01' FROM generate_series(1, $3::int) AS n`,
      [id, zone, planches],
    );
    if (series > 0) {
      const c = await creerCulture(id);
      await base.pool.query(
        `INSERT INTO serie (id, ferme_id, saison_id, espece_id, itineraire_id, parametres, ancre_type, ancre_date,
                            prevu_semis_pepiniere, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut)
         SELECT gen_random_uuid(), $1, $2, $3, $4, $5, 'plantation', '2026-08-05', '2026-07-08', '2026-08-05', '2026-09-25', '2026-10-08', 30, 'en_cours'
         FROM generate_series(1, $6::int)`,
        [id, c.saison, c.espece, c.itineraire, JSON.stringify(PARAMETRES_ITINERAIRE), series],
      );
    }
    return { id, gerant };
  }

  /** Nombre de lignes de chaque table du schéma public : l'empreinte « rien n'a été écrit ». */
  async function empreinte(): Promise<Record<string, number>> {
    const { rows } = await base.pool.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`);
    const r: Record<string, number> = {};
    for (const { table_name } of rows) {
      const { rows: n } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table_name}"`);
      r[table_name] = n[0]?.n ?? -1;
    }
    return r;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t104');
    cles = { active: await genererCleSignature('cle-t104'), precedentes: [] };
    a = await peuplerUneFerme('Ferme Alpha', 'alpha');
    b = await peuplerUneFerme('Ferme Bêta', 'beta');
  });

  afterAll(async () => {
    await Promise.all(ouverts.map((c) => c.close().catch(() => undefined)));
    await base.supprimer();
  });

  describe('les outils', () => {
    // T143 : les cinq questions s’ajoutent aux 7 lectures ; elles sont testées dans ./questions.integration.test.ts.
    it('expose les 7 outils de T104 et les 5 questions de T143, tous en lecture seule, sans paramètre de ferme', async () => {
      const client = await sessionDe(a.gerant, a);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([...OUTILS, ...QUESTIONS_T143].sort());
      for (const t of tools) {
        expect(t.annotations?.readOnlyHint, t.name).toBe(true);
        const proprietes = Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
        expect(proprietes.filter((p) => /ferme/i.test(p)), t.name).toEqual([]);
      }
    });

    it('plan_de_la_ferme : bâtiments, zones et emplacements avec leurs codes, de la ferme seule', async () => {
      const r = await appeler(await sessionDe(a.gerant, a), 'plan_de_la_ferme');
      expect(r.erreur).toBe(false);
      expect(r.texte.length).toBeGreaterThan(0);
      const l = lignes(r);
      expect(l.filter((x) => x.type === 'batiment').map((x) => x.id)).toEqual([a.batiment]);
      expect(l.filter((x) => x.type === 'zone').map((x) => x.id).sort()).toEqual([a.zone1, a.zone2].sort());
      const emplacements = l.filter((x) => x.type === 'emplacement');
      expect(emplacements.map((x) => x.code).sort()).toEqual(['E1', 'E1', 'E12', 'P1', 'P3', 'P3']);
      const e1 = emplacements.find((x) => x.id === a.e1Zone2);
      expect(e1).toMatchObject({ code: 'E1', zone_id: a.zone2 });
      expect(r.structure?.suite).toBeNull();
    });

    it('series : toutes, puis par zone, par planche et par période', async () => {
      const client = await sessionDe(a.gerant, a);
      expect(ids(await appeler(client, 'series')).sort()).toEqual([a.serieZone1, a.serieZone2].sort());
      expect(ids(await appeler(client, 'series', { zone_id: a.zone2 }))).toEqual([a.serieZone2]);
      expect(ids(await appeler(client, 'series', { emplacement_id: a.p3Zone1 }))).toEqual([a.serieZone1]);
      expect(ids(await appeler(client, 'series', { du: '2026-10-01', au: '2026-10-31' }))).toEqual([a.serieZone2]);
      expect(ids(await appeler(client, 'series', { du: '2026-12-01', au: '2026-12-31' }))).toEqual([]);
      const une = lignes(await appeler(client, 'series', { zone_id: a.zone2 }))[0];
      expect(une).toMatchObject({ prevu_mise_en_place: '2026-08-05', prevu_debut_recolte: '2026-09-25', prevu_fin_recolte: '2026-10-31', statut: 'en_cours' });
      expect(une?.emplacement_ids).toEqual([a.p3Zone2]);
    });

    it('travaux_du_jour : semis et plantation prévus ce jour-là, rien un autre jour', async () => {
      const client = await sessionDe(a.gerant, a);
      const plantation = lignes(await appeler(client, 'travaux_du_jour', { date: '2026-08-05' }));
      expect(plantation).toHaveLength(1);
      expect(plantation[0]).toMatchObject({ type: 'plantation', serie_id: a.serieZone2, emplacement_ids: [a.p3Zone2] });
      const semis = lignes(await appeler(client, 'travaux_du_jour', { date: '2026-07-08' }));
      expect(semis.map((l) => [l.type, l.serie_id])).toEqual([['semis', a.serieZone2]]);
      const rien = await appeler(client, 'travaux_du_jour', { date: '2026-08-06' });
      expect(rien.erreur).toBe(false);
      expect(lignes(rien)).toEqual([]);
    });

    it('recoltes : celles de la période, jamais une récolte annulée', async () => {
      const client = await sessionDe(a.gerant, a);
      const r = await appeler(client, 'recoltes', { du: '2026-10-01', au: '2026-10-31' });
      expect(lignes(r).map((l) => [l.date, l.quantite, l.unite])).toEqual([
        ['2026-10-05', 12, 'kg'],
        ['2026-10-12', 8, 'kg'],
      ]);
      expect(lignes(r)[0]).toMatchObject({ id: a.recolte, serie_id: a.serieZone2 });
      expect(lignes(r).map((l) => l.quantite)).not.toContain(99);
      expect(r.texte).not.toMatch(/(^|[^0-9a-f-])99([^0-9a-f-]|$)/);
      expect(lignes(await appeler(client, 'recoltes', { du: '2026-11-01', au: '2026-11-30' }))).toHaveLength(1);
    });

    it('traitements_en_cours : seulement ceux dont le délai avant récolte court encore', async () => {
      const client = await sessionDe(a.gerant, a);
      const r = await appeler(client, 'traitements_en_cours', { date: '2026-10-10' });
      expect(lignes(r)).toHaveLength(1);
      expect(lignes(r)[0]).toMatchObject({ id: a.traitement, produit: 'Bouillie alpha', recolte_autorisee_le: '2026-10-22', emplacement_ids: [a.p3Zone2] });
      expect(lignes(await appeler(client, 'traitements_en_cours', { date: '2026-10-22' }))).toHaveLength(1);
      expect(lignes(await appeler(client, 'traitements_en_cours', { date: '2026-10-23' }))).toEqual([]);
      // Sans date : le jour courant de l'horloge injectée (2026-10-10).
      expect(ids(await appeler(client, 'traitements_en_cours'))).toEqual([a.traitement]);
    });

    it('vannes : les secteurs et leurs planches', async () => {
      const r = await appeler(await sessionDe(a.gerant, a), 'vannes');
      expect(lignes(r)).toHaveLength(1);
      expect(lignes(r)[0]).toMatchObject({ id: a.vanne, numero: 12, nom: 'Vanne 12 alpha', emplacement_ids: [a.p3Zone2] });
    });

    it('trouver_emplacement("E1") dans deux zones : les deux candidats, jamais le plus proche', async () => {
      const client = await sessionDe(a.gerant, a);
      for (const texte of ['E1', ' e1 ']) {
        const r = await appeler(client, 'trouver_emplacement', { texte });
        expect(r.erreur).toBe(false);
        expect(r.structure?.resultat, texte).toBe('ambigu');
        expect(lignes(r).map((c) => c.id).sort(), texte).toEqual([a.e1Zone1, a.e1Zone2].sort());
        expect(lignes(r).map((c) => [c.zone_id, c.zone, c.code]).sort()).toEqual(
          [
            [a.zone1, 'Tunnel 1', 'E1'],
            [a.zone2, 'Tunnel 2', 'E1'],
          ].sort(),
        );
      }
    });

    it('trouver_emplacement : « planche 3 du tunnel 2 » est unique, « planche 3 » seul est ambigu, un code absent est « aucun »', async () => {
      const client = await sessionDe(a.gerant, a);
      const unique = await appeler(client, 'trouver_emplacement', { texte: 'planche 3 du tunnel 2' });
      expect(unique.structure?.resultat).toBe('unique');
      expect(ids(unique)).toEqual([a.p3Zone2]);
      const ambigu = await appeler(client, 'trouver_emplacement', { texte: 'planche 3' });
      expect(ambigu.structure?.resultat).toBe('ambigu');
      expect(ids(ambigu).sort()).toEqual([a.p3Zone1, a.p3Zone2].sort());
      const aucun = await appeler(client, 'trouver_emplacement', { texte: 'planche 9 du tunnel 2' });
      expect(aucun.erreur).toBe(false);
      expect(aucun.structure?.resultat).toBe('aucun');
      expect(lignes(aucun)).toEqual([]);
    });

    it('trouver_emplacement : « E12 » seul ne cherche pas « E1 », un emplacement supprimé est ignoré', async () => {
      const client = await sessionDe(a.gerant, a);
      const e12 = await appeler(client, 'trouver_emplacement', { texte: 'E12' });
      expect(e12.structure?.resultat).toBe('unique');
      expect(lignes(e12)[0]).toMatchObject({ code: 'E12', zone_id: a.zone1 });
      const supprime = await appeler(client, 'trouver_emplacement', { texte: 'E7' });
      expect(supprime.structure?.resultat).toBe('aucun');
    });
  });

  describe('isolement entre deux fermes (la ferme vient du jeton, jamais d’un paramètre)', () => {
    it.each(OUTILS)('%s : la ferme Alpha ne voit rien de la ferme Bêta, et inversement', async (outil) => {
      const deA = await appeler(await sessionDe(a.gerant, a), outil, ARGS[outil]);
      const deB = await appeler(await sessionDe(b.gerant, b), outil, ARGS[outil]);
      expect(deA.erreur).toBe(false);
      expect(deB.erreur).toBe(false);
      expect(lignes(deA).length).toBeGreaterThan(0);
      expect(lignes(deB).length).toBeGreaterThan(0);
      const marquesB = [b.id, b.nom, 'beta', b.batiment, b.zone1, b.zone2, b.e1Zone1, b.e1Zone2, b.p3Zone1, b.p3Zone2, b.serieZone1, b.serieZone2, b.vanne, b.recolte, b.traitement];
      for (const m of marquesB) expect(deA.brut, `${outil} : ${m} de Bêta chez Alpha`).not.toContain(m);
      const marquesA = [a.id, a.nom, 'alpha', a.batiment, a.zone1, a.zone2, a.e1Zone1, a.e1Zone2, a.p3Zone1, a.p3Zone2, a.serieZone1, a.serieZone2, a.vanne, a.recolte, a.traitement];
      for (const m of marquesA) expect(deB.brut, `${outil} : ${m} d'Alpha chez Bêta`).not.toContain(m);
    });

    it.each(OUTILS)('%s : une ferme passée en paramètre est sans effet', async (outil) => {
      const client = await sessionDe(a.gerant, a);
      const sans = await appeler(client, outil, ARGS[outil]);
      for (const cle of ['ferme_id', 'fermeId', 'ferme']) {
        const avec = await appeler(client, outil, { ...ARGS[outil], [cle]: b.id });
        for (const m of [b.id, b.nom, b.zone1, b.zone2, b.e1Zone1, b.p3Zone2, b.serieZone2, b.vanne]) expect(avec.brut, `${outil} avec ${cle}`).not.toContain(m);
        if (!avec.erreur) expect(avec.structure, `${outil} avec ${cle}`).toEqual(sans.structure);
      }
    });

    it('un identifiant de la ferme Bêta, demandé depuis Alpha, ne donne rien de Bêta', async () => {
      const client = await sessionDe(a.gerant, a);
      for (const args of [{ zone_id: b.zone2 }, { emplacement_id: b.p3Zone2 }]) {
        const r = await appeler(client, 'series', args);
        expect(r.brut).not.toContain(b.serieZone2);
        expect(lignes(r)).toEqual([]);
      }
    });

    it('un curseur de page de la ferme Alpha, présenté par la ferme Bêta, ne fait rien lire d’Alpha', async () => {
      const grande = await peuplerGrandeFerme(250, 0);
      const page1 = await appeler(await sessionDe(grande.gerant, grande), 'plan_de_la_ferme');
      const curseur = page1.structure?.suite;
      expect(typeof curseur).toBe('string');
      const r = await appeler(await sessionDe(b.gerant, b), 'plan_de_la_ferme', { suite: curseur });
      expect(r.brut).not.toContain(grande.id);
      expect(r.brut).not.toContain('G-');
    });
  });

  describe('refus : même message que « introuvable », sans rien révéler', () => {
    const attendreRefus = (r: Reponse, contexte: string): void => {
      expect(r.erreur, contexte).toBe(true);
      expect(r.blocs, contexte).toBe(1);
      expect(r.texte, contexte).toBe(REFUS_FERME);
      expect(r.structure, contexte).toBeUndefined();
    };

    /** Le refus d'une ferme qui n'existe pas : la référence que tous les autres refus doivent égaler. */
    it('ferme inexistante ou identifiant mal formé : le message de référence', async () => {
      const jeton = await jetonPour(a.gerant.id);
      for (const outil of OUTILS) {
        attendreRefus(await appeler(await ouvrir({ jeton, fermeId: randomUUID() }), outil, ARGS[outil]), `${outil} ferme inexistante`);
        attendreRefus(await appeler(await ouvrir({ jeton, fermeId: 'pas-un-uuid' }), outil, ARGS[outil]), `${outil} identifiant mal formé`);
      }
    });

    it.each(OUTILS)('%s : jeton d’une autre ferme', async (outil) => {
      // Le gérant de Bêta présente son jeton, valide, pour la ferme Alpha.
      const client = await ouvrir({ jeton: await jetonPour(b.gerant.id), fermeId: a.id });
      const r = await appeler(client, outil, ARGS[outil]);
      attendreRefus(r, outil);
      expect(r.brut).not.toContain(a.nom);
      expect(r.brut).not.toContain(b.nom);
    });

    it.each(OUTILS)('%s : jeton expiré', async (outil) => {
      const vieux = await jetonPour(a.gerant.id, new Date(MAINTENANT.getTime() - 2 * 60 * 60 * 1000));
      attendreRefus(await appeler(await ouvrir({ jeton: vieux, fermeId: a.id }), outil, ARGS[outil]), outil);
    });

    it.each(OUTILS)('%s : jeton falsifié, signé d’une autre clé, ou qui n’en est pas un', async (outil) => {
      const autreCle: TrousseauCles = { active: await genererCleSignature('cle-t104'), precedentes: [] };
      const faux = await emettreJetonAcces({ cles: autreCle, emetteur: EMETTEUR, audience: AUDIENCE }, a.gerant.id, MAINTENANT);
      const mauvaiseAudience = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: 'autre' }, a.gerant.id, MAINTENANT);
      for (const jeton of [faux, mauvaiseAudience, 'pas-un-jeton', '']) {
        attendreRefus(await appeler(await ouvrir({ jeton, fermeId: a.id }), outil, ARGS[outil]), `${outil} « ${jeton.slice(0, 12)} »`);
      }
    });

    it('jeton révoqué : membre retiré, invité non accepté, utilisateur supprimé, ferme supprimée', async () => {
      const f = await peuplerUneFerme('Ferme Gamma', 'gamma');
      const retire = await creerUtilisateur(base.pool, 'retire@secret.test');
      await ajouterMembre(base.pool, retire.id, f.id, { role: 'equipier', retire: true });
      const invite = await creerUtilisateur(base.pool, 'invite@secret.test');
      await ajouterMembre(base.pool, invite.id, f.id, { role: 'equipier', etat: 'invite' });
      const supprime = await creerUtilisateur(base.pool, 'supprime@secret.test');
      await ajouterMembre(base.pool, supprime.id, f.id, { role: 'equipier' });
      await base.pool.query(`UPDATE utilisateur SET supprime_le = $2 WHERE id = $1`, [supprime.id, new Date('2026-10-01T00:00:00Z')]);
      for (const [nom, u] of [['membre retiré', retire], ['invité non accepté', invite], ['utilisateur supprimé', supprime]] as const) {
        for (const outil of OUTILS) attendreRefus(await appeler(await sessionDe(u, f), outil, ARGS[outil]), `${outil} : ${nom}`);
      }
      const gerantAvant = await sessionDe(f.gerant, f);
      expect((await appeler(gerantAvant, 'vannes')).erreur).toBe(false);
      await base.pool.query(`UPDATE ferme SET supprime_le = $2 WHERE id = $1`, [f.id, new Date('2026-10-02T00:00:00Z')]);
      for (const outil of OUTILS) attendreRefus(await appeler(gerantAvant, outil, ARGS[outil]), `${outil} : ferme supprimée`);
    });

    it('les droits sont relus à chaque appel : retiré ou expiré en cours de session, le prochain appel est refusé', async () => {
      const f = await peuplerUneFerme('Ferme Delta', 'delta');
      const client = await ouvrir({ jeton: await jetonPour(f.equipier.id), fermeId: f.id, maintenant: () => horloge });
      horloge = MAINTENANT;
      expect((await appeler(client, 'plan_de_la_ferme')).erreur).toBe(false);
      await base.pool.query(`UPDATE membre SET supprime_le = $2 WHERE utilisateur_id = $1`, [f.equipier.id, new Date('2026-10-10T09:00:00Z')]);
      attendreRefus(await appeler(client, 'plan_de_la_ferme'), 'membre retiré en cours de session');

      const gerant = await ouvrir({ jeton: await jetonPour(f.gerant.id), fermeId: f.id, maintenant: () => horloge });
      expect((await appeler(gerant, 'vannes')).erreur).toBe(false);
      horloge = new Date(MAINTENANT.getTime() + 61 * 60 * 1000);
      attendreRefus(await appeler(gerant, 'vannes'), 'jeton expiré en cours de session');
      horloge = MAINTENANT;
    });

    it('un refus ne dit ni la raison ni la ferme : tous les messages de refus sont identiques', async () => {
      const textes = new Set<string>();
      const cas: [string, string][] = [
        [await jetonPour(b.gerant.id), a.id],
        [await jetonPour(a.gerant.id, new Date(MAINTENANT.getTime() - 7_200_000)), a.id],
        [await jetonPour(a.gerant.id), randomUUID()],
        ['n’importe quoi', a.id],
      ];
      for (const [jeton, fermeId] of cas) textes.add((await appeler(await ouvrir({ jeton, fermeId }), 'plan_de_la_ferme')).brut);
      expect(textes.size).toBe(1);
    });
  });

  describe('rôles : l’équipier lit ce que la synchro lui donne, pas plus', () => {
    it.each(OUTILS)('%s : l’équipier lit comme le gérant (mêmes règles que la synchro)', async (outil) => {
      const gerant = await appeler(await sessionDe(a.gerant, a), outil, ARGS[outil]);
      const equipier = await appeler(await sessionDe(a.equipier, a), outil, ARGS[outil]);
      expect(equipier.erreur).toBe(false);
      expect(equipier.structure).toEqual(gerant.structure);
    });

    it.each(OUTILS)('%s : aucune donnée de compte dans les réponses (e-mails, codes de connexion, jetons)', async (outil) => {
      await base.pool.query(`INSERT INTO code_connexion (id, email, code_hache, expire_le) VALUES (gen_random_uuid(), $1, 'hash-secret-a-ne-jamais-voir', now() + interval '1 hour')`, [a.gerant.email]);
      for (const u of [a.gerant, a.equipier]) {
        const r = await appeler(await sessionDe(u, a), outil, ARGS[outil]);
        expect(r.erreur, outil).toBe(false);
        for (const interdit of [a.gerant.email, a.equipier.email, '@secret.test', 'hash-secret', 'code_connexion', 'jeton_renouvellement']) {
          expect(r.brut, `${outil} : ${interdit}`).not.toContain(interdit);
        }
      }
    });
  });

  describe('taille : 200 lignes au plus, avec suite paginée', () => {
    async function toutesLesPages(client: Client, outil: string, args: Record<string, unknown>): Promise<Record<string, unknown>[][]> {
      const pages: Record<string, unknown>[][] = [];
      let suite: string | null | undefined;
      do {
        const r = await appeler(client, outil, suite === undefined || suite === null ? args : { ...args, suite });
        expect(r.erreur).toBe(false);
        pages.push(lignes(r));
        suite = r.structure?.suite;
        expect(suite === null || typeof suite === 'string').toBe(true);
        expect(pages.length).toBeLessThan(20);
      } while (suite !== null && suite !== undefined);
      return pages;
    }

    it('plan_de_la_ferme : 250 emplacements, une zone → pages de 200 au plus, rien perdu, rien en double', async () => {
      const g = await peuplerGrandeFerme(250, 0);
      const pages = await toutesLesPages(await sessionDe(g.gerant, g), 'plan_de_la_ferme', {});
      expect(pages.length).toBeGreaterThanOrEqual(2);
      for (const p of pages) expect(p.length).toBeLessThanOrEqual(200);
      const tout = pages.flat();
      expect(new Set(tout.map((l) => l.id)).size).toBe(tout.length);
      expect(tout.filter((l) => l.type === 'emplacement')).toHaveLength(250);
      expect(tout.filter((l) => l.type === 'zone')).toHaveLength(1);
    });

    it('series : 250 séries → pages de 200 au plus, rien perdu, rien en double', async () => {
      const g = await peuplerGrandeFerme(1, 250);
      const pages = await toutesLesPages(await sessionDe(g.gerant, g), 'series', {});
      expect(pages.length).toBeGreaterThanOrEqual(2);
      for (const p of pages) expect(p.length).toBeLessThanOrEqual(200);
      const tout = pages.flat();
      expect(tout).toHaveLength(250);
      expect(new Set(tout.map((l) => l.id)).size).toBe(250);
    });

    it('un petit résultat tient en une page : suite à null', async () => {
      const r = await appeler(await sessionDe(a.gerant, a), 'vannes');
      expect(r.structure?.suite).toBeNull();
    });

    it('un curseur invalide est refusé sans aucune ligne', async () => {
      const r = await appeler(await sessionDe(a.gerant, a), 'plan_de_la_ferme', { suite: 'curseur-bidon' });
      expect(r.erreur).toBe(true);
      expect(r.structure?.lignes ?? []).toEqual([]);
      expect(r.brut).not.toContain(a.zone1);
    });
  });

  describe('aucune écriture', () => {
    it('aucun outil ne modifie la base : mêmes lignes dans toutes les tables après tous les appels', async () => {
      const avant = await empreinte();
      const instantAvant = (await base.pool.query<{ n: string }>(`SELECT coalesce(max(modifie_le)::text, '') AS n FROM emplacement`)).rows[0]?.n;
      for (const [u, f] of [[a.gerant, a], [a.equipier, a], [b.gerant, b]] as const) {
        const client = await sessionDe(u, f);
        for (const outil of OUTILS) {
          await appeler(client, outil, ARGS[outil]);
          await appeler(client, outil, {});
        }
        await appeler(client, 'trouver_emplacement', { texte: 'planche 3 du tunnel 2' });
        await appeler(client, 'series', { zone_id: f.zone1, du: '2026-01-01', au: '2026-12-31' });
      }
      // Refus et appels invalides n'écrivent rien non plus (journal de refus, sessions, jetons…).
      await appeler(await ouvrir({ jeton: 'pas-un-jeton', fermeId: a.id }), 'plan_de_la_ferme');
      await appeler(await ouvrir({ jeton: await jetonPour(b.gerant.id), fermeId: a.id }), 'vannes');
      expect(await empreinte()).toEqual(avant);
      const instantApres = (await base.pool.query<{ n: string }>(`SELECT coalesce(max(modifie_le)::text, '') AS n FROM emplacement`)).rows[0]?.n;
      expect(instantApres).toBe(instantAvant);
    });

    it('un outil d’écriture n’existe pas : l’appeler est une erreur et ne change rien', async () => {
      const client = await sessionDe(a.gerant, a);
      const avant = await empreinte();
      for (const nom of ['ajouter_emplacement', 'creer_serie', 'supprimer_serie', 'enregistrer_recolte']) {
        const r = await client.callTool({ name: nom, arguments: { code: 'X1', zone_id: a.zone1 } }).catch(() => ({ isError: true }));
        expect((r as { isError?: boolean }).isError, nom).toBe(true);
      }
      expect(await empreinte()).toEqual(avant);
    });
  });
});
