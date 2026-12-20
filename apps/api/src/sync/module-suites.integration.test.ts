/**
 * Tests d'acceptation T112c — suites des relectures de T112b, POST /sync/upload contre un vrai Postgres (même amorçage que
 * zone-module.integration.test.ts : DATABASE_URL, base jetable). Ticket : docs/backlog/T112c-module-suites.md.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 *
 * Constat 1 — la grille d'un module ne laisse jamais une zone fille hors grille. Une écriture sur un BÂTIMENT qui abrite une zone est
 *   refusée ('ecriture_invalide', lot refusé en entier, message en français sans jargon qui dit « chapelle » ou « tronçon » et nomme la zone
 *   fautive) quand, après elle, une zone fille VIVANTE (zone_parente_id = la zone abritée, non supprimée, au moment où l'écriture est
 *   examinée dans le lot) aurait une place hors de la grille : fin > nb_chapelles, ou tronçon > nb_troncons (1 si nul). Cas : réduire
 *   nb_chapelles ou nb_troncons ; supprimer le bâtiment ; le détacher de sa zone (zone_id nul) ou l'abriter sous une autre zone. Une fille
 *   sans chapelles ni tronçon (téléphone d'avant la mise à jour) ne retient rien ; une fille supprimée, ou déplacée plus haut dans le même
 *   lot, non plus ; réduire jusqu'à la borne exacte reste permis.
 * Constat 2 — (a) rétablir une zone supprimée qui a des chapelles ou un tronçon (même sans contour) est un placement : gérant seulement
 *   (« seul le gérant peut placer… », comme B1) ; la supprimer reste permis à tout membre (T10s). (b) deux zones vivantes de la MÊME zone
 *   parente ne se chevauchent pas : mêmes tronçons (nul = 1) et chapelles qui se recouvrent, à la création, au déplacement, au
 *   rétablissement, ou entre deux écritures du même lot ; refus 'ecriture_invalide', message qui contient « chevauche » et le nom de l'autre
 *   zone. Des cases voisines, un autre tronçon, une autre parente, une zone sans chapelles ou une zone supprimée ne chevauchent rien ; un
 *   renvoi identique de la même zone n'est pas un chevauchement avec elle-même.
 * Constat 3 (règle retenue, la plus simple et sûre) — une zone dont un événement `etat_abri` de la MÊME ferme désigne l'identifiant
 *   (detail.zoneId, annulations et corrections comprises : c'est un historique) ne se retire pas : refus 'ecriture_invalide', message
 *   qui contient « état d’abri » ; rien d'écrit, lot refusé en entier. Un événement d'une autre ferme ne retient rien (isolement). Pas
 *   d'exception : le journal ne se réécrit pas, rien ne peut le « rattacher » au module.
 * Constat 4 — figé : un équipier peut changer la parente d'une zone SANS chapelles (avant ni après), T10s ; avec des chapelles, avant ou après,
 *   c'est le gérant seulement. La question à Théophane reste ouverte (docs/backlog/T112c-module-suites.md).
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { defautsDeForme, jargon } from './test/jargon.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-20T06:00:00Z');
const DEBUT_INVALIDE = 'Saisie non enregistrée, données invalides : ';

interface EcritureEnvoyee {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface ReponseUpload {
  readonly refus: readonly { readonly table: string; readonly id: string; readonly motif: string }[];
}
type Ligne = Record<string, unknown>;

const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);
const retrait = { supprime_le: MAINTENANT.toISOString() };

decrireAvecBase('T112c')('T112c : suites de T112b dans POST /sync/upload', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let gerantVoisin: { id: string; jeton: string };
  let ferme: string;
  let fermeVoisine: string;
  let compteur = 0;
  const unique = (p: string): string => `${p}-${String(++compteur)}`;

  const jetonPour = (id: string): Promise<string> => emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, MAINTENANT);

  async function envoyer(ecritures: readonly EcritureEnvoyee[], jeton: string): Promise<ReponseUpload> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ReponseUpload;
  }
  const accepte = async (ecritures: readonly EcritureEnvoyee[], jeton: string = gerant.jeton): Promise<void> => {
    expect(await envoyer(ecritures, jeton)).toEqual({ refus: [] });
  };
  async function ligne(table: 'zone' | 'batiment', id: string): Promise<Ligne | null> {
    const r = await base.pool.query<{ l: Ligne }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id]);
    return r.rows[0]?.l ?? null;
  }
  async function dernierMessage(id: string): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = $1 ORDER BY cree_le DESC LIMIT 1`, [id]);
    const message = r.rows[0]?.message ?? '';
    expect(message, `un refus enregistré pour ${id}`).not.toBe('');
    expect(jargon(message), `jargon dans « ${message} »`).toEqual([]);
    expect(defautsDeForme(message), `forme de « ${message} »`).toEqual([]);
    return message;
  }
  /** Lot refusé en entier ('ecriture_invalide' pour la ligne fautive), message en français qui répond à `attendu`, ligne fautive inchangée. */
  async function refuse(
    ecritures: readonly EcritureEnvoyee[],
    fautive: EcritureEnvoyee,
    attendu: RegExp,
    jeton: string = gerant.jeton,
    table: 'zone' | 'batiment' = fautive.table === 'batiment' ? 'batiment' : 'zone',
  ): Promise<void> {
    const avant = await ligne(table, fautive.id);
    const reponse = await envoyer(ecritures, jeton);
    expect(reponse.refus.filter((r) => r.id === fautive.id).map((r) => r.motif)).toEqual(['ecriture_invalide']);
    for (const e of ecritures) expect(reponse.refus.some((r) => r.id === e.id), `${e.id} refusé aussi (tout ou rien)`).toBe(true);
    expect(await ligne(table, fautive.id)).toEqual(avant);
    const message = await dernierMessage(fautive.id);
    expect(message.startsWith(DEBUT_INVALIDE), message).toBe(true);
    expect(message).toMatch(attendu);
  }

  const patchZone = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'zone', id, donnees });
  const patchBatiment = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'batiment', id, donnees });
  const putZone = (parente: string, nom: string, debut: number | null, fin: number | null, troncon: number | null = null): EcritureEnvoyee => ({
    op: 'PUT',
    table: 'zone',
    id: nouvelId(),
    donnees: { ferme_id: ferme, nom, zone_parente_id: parente, type_abri: 'serre', surface_m2: null, chapelle_debut: debut, chapelle_fin: fin, troncon },
  });

  async function zoneEn(fermeId: string, nom: string, parente: string | null = null, debut: number | null = null, fin: number | null = null, troncon: number | null = null): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, chapelle_debut, chapelle_fin, troncon) VALUES ($1, $2, $3, $4, 'serre', $5, $6, $7)`,
      [id, fermeId, unique(nom), parente, debut, fin, troncon],
    );
    return id;
  }
  /** Un module : une zone abritée par un bâtiment à grille (écrit en base, ferme `fermeId`). */
  async function module(chapelles: number, troncons: number, fermeId: string = ferme): Promise<{ zone: string; batiment: string }> {
    const zone = await zoneEn(fermeId, 'Module');
    const batiment = randomUUID();
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m)
       VALUES ($1, $2, $3, 'serre_chapelle', 40, 124.8, 6, 50, 30, 0, $4, $5, $6, $7)`,
      [batiment, fermeId, unique('Serre'), zone, chapelles, troncons, troncons > 1 ? 4.7 : null],
    );
    return { zone, batiment };
  }
  async function nomDe(id: string): Promise<string> {
    return String((await ligne('zone', id))?.nom);
  }
  const echappe = (texte: string): string => texte.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  /** Événement d'état d'abri de la serre `zoneId`, écrit directement (comme le fait la synchro d'un téléphone). */
  async function etatAbri(fermeId: string, zoneId: string, auteur: string, annulation: string | null = null): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, remplace_sorte, remplace_evenement_id, detail)
       VALUES ($1, $2, 'etat_abri', '2026-10-22', '2026-10-22T06:00:00Z', $3, 'tap', $4, $5, $6)`,
      [id, fermeId, auteur, annulation === null ? null : 'annulation', annulation, JSON.stringify({ zoneId, equipement: 'ouvrants_lateraux', actif: true })],
    );
    return id;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t112c_module_suites');
    cles = { active: await genererCleSignature('cle-t112c'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    fermeVoisine = await creerFerme(base.pool, 'Ferme voisine');
    await base.pool.query(`UPDATE ferme SET origine_plan = '{"latitude":44,"longitude":1.5}' WHERE id = ANY($1)`, [[ferme, fermeVoisine]]);
    const g = await creerUtilisateur(base.pool);
    const e = await creerUtilisateur(base.pool);
    const v = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, e.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, v.id, fermeVoisine, { role: 'gerant' });
    gerant = { id: g.id, jeton: await jetonPour(g.id) };
    equipier = { id: e.id, jeton: await jetonPour(e.id) };
    gerantVoisin = { id: v.id, jeton: await jetonPour(v.id) };
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  // ── Constat 1 ────────────────────────────────────────────────────────────────────────────
  describe('constat 1 : la grille d’un module occupé ne se réduit pas sous ses zones', () => {
    it('13 chapelles → 6 alors qu’« Asperges 1 » est sur les chapelles 4 à 7 : refusé, message qui nomme la zone et dit « chapelle »', async () => {
      const m = await module(13, 1);
      const f = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const p = patchBatiment(m.batiment, { nb_chapelles: 6 });
      const nom = echappe(await nomDe(f));
      await refuse([p], p, new RegExp(`chapelle.*${nom}|${nom}.*chapelle`, 'isu'));
      expect((await ligne('batiment', m.batiment))?.nb_chapelles).toBe(13);
    });

    it('réduction jusqu’à la borne exacte (7 chapelles, la fille finit en 7) : acceptée', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await accepte([patchBatiment(m.batiment, { nb_chapelles: 7 })]);
      expect((await ligne('batiment', m.batiment))?.nb_chapelles).toBe(7);
    });

    it('serre à légumes 6 × 3 → 2 tronçons alors qu’une zone est au tronçon 3 : refusé, message qui dit « tronçon »', async () => {
      const m = await module(6, 3);
      await zoneEn(ferme, 'E3', m.zone, 3, 3, 3);
      const p = patchBatiment(m.batiment, { nb_troncons: 2 });
      await refuse([p], p, /tronçon/iu);
      expect((await ligne('batiment', m.batiment))?.nb_troncons).toBe(3);
    });

    it('une zone sans tronçon compte pour le tronçon 1 : 3 → 1 tronçon est accepté', async () => {
      const m = await module(6, 3);
      await zoneEn(ferme, 'F1', m.zone, 1, 1, null);
      await accepte([patchBatiment(m.batiment, { nb_troncons: 1, largeur_allee_m: null })]);
      expect((await ligne('batiment', m.batiment))?.nb_troncons).toBe(1);
    });

    it('zones filles sans chapelles (téléphone d’avant la mise à jour) : la grille se réduit, rien n’est retenu', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Ancienne zone', m.zone);
      await accepte([patchBatiment(m.batiment, { nb_chapelles: 2 })]);
    });

    it('une fille supprimée ne retient rien', async () => {
      const m = await module(13, 1);
      const f = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await base.pool.query(`UPDATE zone SET supprime_le = now() WHERE id = $1`, [f]);
      await accepte([patchBatiment(m.batiment, { nb_chapelles: 3 })]);
    });

    it('la fille est replacée plus haut dans le même lot : la réduction qui suit est acceptée (ordre du téléphone)', async () => {
      const m = await module(13, 1);
      const f = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await accepte([patchZone(f, { chapelle_debut: 1, chapelle_fin: 2 }), patchBatiment(m.batiment, { nb_chapelles: 2 })]);
      expect(await ligne('zone', f)).toMatchObject({ chapelle_debut: 1, chapelle_fin: 2 });
    });

    it('supprimer le bâtiment d’un module dont une zone est sur des chapelles : refusé, lot refusé en entier', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const autre = await zoneEn(ferme, 'Plein champ');
      const nouveauNom = unique('Renommée');
      const fautive = patchBatiment(m.batiment, retrait);
      await refuse([patchZone(autre, { nom: nouveauNom }), fautive], fautive, /chapelle/iu);
      expect((await ligne('batiment', m.batiment))?.supprime_le).toBeNull();
      expect((await ligne('zone', autre))?.nom).not.toBe(nouveauNom);
    });

    it('supprimer le bâtiment d’un module dont les filles sont déjà ailleurs ou supprimées : accepté', async () => {
      const m = await module(13, 1);
      const f = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await accepte([patchZone(f, { zone_parente_id: null, chapelle_debut: null, chapelle_fin: null, troncon: null }), patchBatiment(m.batiment, retrait)]);
      expect((await ligne('batiment', m.batiment))?.supprime_le).not.toBeNull();
    });

    it('détacher le bâtiment de sa zone (zone_id nul) : refusé tant qu’une fille est sur des chapelles', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const p = patchBatiment(m.batiment, { zone_id: null });
      await refuse([p], p, /chapelle/iu);
      expect((await ligne('batiment', m.batiment))?.zone_id).toBe(m.zone);
    });

    it('abriter le bâtiment sous une autre zone : refusé de la même façon', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const neuve = await zoneEn(ferme, 'Autre zone');
      const p = patchBatiment(m.batiment, { zone_id: neuve });
      await refuse([p], p, /chapelle/iu);
      expect((await ligne('batiment', m.batiment))?.zone_id).toBe(m.zone);
    });

    it('un serre sans fille placée se supprime toujours (comportement existant)', async () => {
      const m = await module(6, 1);
      await accepte([patchBatiment(m.batiment, retrait)]);
    });

    it('isolement : le gérant d’une autre ferme ne touche ni ne réduit le module occupé de cette ferme', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const p = patchBatiment(m.batiment, { nb_chapelles: 7 });
      const reponse = await envoyer([p], gerantVoisin.jeton);
      expect(reponse.refus.map((r) => r.id)).toContain(p.id);
      expect((await ligne('batiment', m.batiment))?.nb_chapelles).toBe(13);
    });
  });

  // ── Constat 2 ────────────────────────────────────────────────────────────────────────────
  describe('constat 2a : rétablir une zone placée sur des chapelles (même sans contour) est réservé au gérant', () => {
    async function zoneSupprimee(debut: number | null, fin: number | null, troncon: number | null = null): Promise<{ id: string; parente: string }> {
      const m = await module(13, 3);
      const id = await zoneEn(ferme, 'Asperges', m.zone, debut, fin, troncon);
      await base.pool.query(`UPDATE zone SET supprime_le = now() WHERE id = $1`, [id]);
      return { id, parente: m.zone };
    }

    it('un équipier rétablit une zone qui a des chapelles : refusé « seul le gérant », la zone reste supprimée', async () => {
      const z = await zoneSupprimee(4, 7);
      const p = patchZone(z.id, { supprime_le: null });
      await refuse([p], p, /gérant/iu, equipier.jeton);
      expect((await ligne('zone', z.id))?.supprime_le).not.toBeNull();
    });

    it('même chose pour un simple tronçon (sans chapelles)', async () => {
      const z = await zoneSupprimee(null, null, 2);
      const p = patchZone(z.id, { supprime_le: null });
      await refuse([p], p, /gérant/iu, equipier.jeton);
    });

    it('le gérant la rétablit : accepté', async () => {
      const z = await zoneSupprimee(4, 7);
      await accepte([patchZone(z.id, { supprime_le: null })]);
      expect((await ligne('zone', z.id))?.supprime_le).toBeNull();
    });

    it('un équipier rétablit une zone sans chapelles ni contour : accepté (T10s, inchangé)', async () => {
      const z = await zoneSupprimee(null, null, null);
      await accepte([patchZone(z.id, { supprime_le: null })], equipier.jeton);
      expect((await ligne('zone', z.id))?.supprime_le).toBeNull();
    });

    it('un équipier supprime une zone qui a des chapelles : accepté (T10s, inchangé)', async () => {
      const m = await module(13, 1);
      const f = await zoneEn(ferme, 'Asperges', m.zone, 4, 7);
      await accepte([patchZone(f, retrait)], equipier.jeton);
      expect((await ligne('zone', f))?.supprime_le).not.toBeNull();
    });
  });

  describe('constat 2b : deux zones d’un même module ne se chevauchent pas', () => {
    it('nouvelle zone sur les chapelles 6 à 9 alors qu’« Asperges 1 » tient 4 à 7 : refusé, « chevauche » et le nom de l’autre zone', async () => {
      const m = await module(13, 1);
      const a = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const z = putZone(m.zone, unique('Pivoines'), 6, 9);
      await refuse([z], z, new RegExp(`chevauche.*${echappe(await nomDe(a))}`, 'isu'));
      expect(await ligne('zone', z.id)).toBeNull();
    });

    it('cases voisines (8 à 10 après 4 à 7), ou une seule chapelle commune refusée : la frontière est exacte', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await accepte([putZone(m.zone, unique('Asperges 2'), 8, 10), putZone(m.zone, unique('Pivoines'), 1, 3)]);
      const z = putZone(m.zone, unique('Trop'), 7, 8);
      await refuse([z], z, /chevauche/iu);
    });

    it('mêmes chapelles sur un autre tronçon : accepté ; sur le même tronçon : refusé', async () => {
      const m = await module(6, 3);
      await zoneEn(ferme, 'E', m.zone, 1, 6, 3);
      await accepte([putZone(m.zone, unique('F'), 1, 6, 1), putZone(m.zone, unique('M'), 1, 6, 2)]);
      const z = putZone(m.zone, unique('Doublon'), 2, 3, 3);
      await refuse([z], z, /chevauche/iu);
    });

    it('un tronçon nul vaut le tronçon 1', async () => {
      const m = await module(6, 3);
      await zoneEn(ferme, 'F', m.zone, 1, 3, null);
      const z = putZone(m.zone, unique('F bis'), 2, 2, 1);
      await refuse([z], z, /chevauche/iu);
      await accepte([putZone(m.zone, unique('M'), 2, 2, 2)]);
    });

    it('la même plage sous une AUTRE zone parente ne chevauche rien', async () => {
      const a = await module(13, 1);
      const b = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', a.zone, 4, 7);
      await accepte([putZone(b.zone, unique('Asperges 1'), 4, 7)]);
    });

    it('une zone supprimée ne retient plus sa place', async () => {
      const m = await module(13, 1);
      const a = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await base.pool.query(`UPDATE zone SET supprime_le = now() WHERE id = $1`, [a]);
      await accepte([putZone(m.zone, unique('Asperges 1 bis'), 4, 7)]);
    });

    it('une zone sans chapelles ne chevauche rien, ni ne fait chevaucher', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await accepte([putZone(m.zone, unique('Sans place'), null, null)]);
    });

    it('déplacer une zone sur la place d’une autre : refusé, la zone ne bouge pas ; la déplacer sur une place libre : accepté', async () => {
      const m = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      const b = await zoneEn(ferme, 'Pivoines', m.zone, 1, 2);
      const p = patchZone(b, { chapelle_debut: 5, chapelle_fin: 6 });
      await refuse([p], p, /chevauche/iu);
      expect(await ligne('zone', b)).toMatchObject({ chapelle_debut: 1, chapelle_fin: 2 });
      await accepte([patchZone(b, { chapelle_debut: 11, chapelle_fin: 13 })]);
    });

    it('une zone qui change de parente pour arriver sur une place occupée du nouveau module : refusé', async () => {
      const a = await module(13, 1);
      const b = await module(13, 1);
      await zoneEn(ferme, 'Asperges 1', a.zone, 4, 7);
      const z = await zoneEn(ferme, 'Venue d’ailleurs', b.zone, 5, 5);
      const p = patchZone(z, { zone_parente_id: a.zone });
      await refuse([p], p, /chevauche/iu);
      expect((await ligne('zone', z))?.zone_parente_id).toBe(b.zone);
    });

    it('rétablir (gérant) une zone dont la place a été reprise : refusé', async () => {
      const m = await module(13, 1);
      const ancienne = await zoneEn(ferme, 'Asperges 1', m.zone, 4, 7);
      await base.pool.query(`UPDATE zone SET supprime_le = now() WHERE id = $1`, [ancienne]);
      await zoneEn(ferme, 'Asperges 1 bis', m.zone, 5, 8);
      const p = patchZone(ancienne, { supprime_le: null });
      await refuse([p], p, /chevauche/iu);
      expect((await ligne('zone', ancienne))?.supprime_le).not.toBeNull();
    });

    it('renvoi identique de la même zone (réponse perdue) : pas de chevauchement avec elle-même', async () => {
      const m = await module(13, 1);
      const z = putZone(m.zone, unique('Asperges 1'), 4, 7);
      await accepte([z]);
      await accepte([z]);
      await accepte([patchZone(z.id, { chapelle_debut: 4, chapelle_fin: 7 })]);
    });

    it('deux zones qui se chevauchent dans le MÊME lot : le lot est refusé en entier', async () => {
      const m = await module(13, 1);
      const a = putZone(m.zone, unique('Asperges 1'), 4, 7);
      const b = putZone(m.zone, unique('Asperges 2'), 6, 9);
      await refuse([a, b], b, /chevauche/iu);
      expect(await ligne('zone', a.id)).toBeNull();
    });

    it('le regroupement (zones réparentées une à une sur des cases distinctes) reste accepté', async () => {
      const m = await module(6, 3);
      const filles = await Promise.all([zoneEn(ferme, 'F1', null), zoneEn(ferme, 'M1', null), zoneEn(ferme, 'E1', null)]);
      await accepte(filles.map((f, k) => patchZone(f, { zone_parente_id: m.zone, chapelle_debut: 1, chapelle_fin: 1, troncon: k + 1 })));
    });
  });

  // ── Constat 3 ────────────────────────────────────────────────────────────────────────────
  describe('constat 3 : une zone de serre qui a un historique d’état d’abri ne se retire pas', () => {
    it('la zone d’une ancienne serre (plus de bâtiment, plus de planche) avec un événement d’état d’abri : refusé, « état d’abri »', async () => {
      const z = await zoneEn(ferme, 'Serre F');
      await etatAbri(ferme, z, gerant.id);
      const p = patchZone(z, retrait);
      await refuse([p], p, /état d’abri/iu);
      expect((await ligne('zone', z))?.supprime_le).toBeNull();
    });

    it('même quand seule l’annulation reste dans le journal : c’est un historique', async () => {
      const z = await zoneEn(ferme, 'Serre M');
      const e = await etatAbri(ferme, z, gerant.id);
      await etatAbri(ferme, z, gerant.id, e);
      const p = patchZone(z, retrait);
      await refuse([p], p, /état d’abri/iu);
    });

    it('lot du regroupement : le lot entier est refusé, le module n’est pas créé', async () => {
      const ancienne = await zoneEn(ferme, 'Serre E');
      await etatAbri(ferme, ancienne, gerant.id);
      const zoneModule: EcritureEnvoyee = {
        op: 'PUT',
        table: 'zone',
        id: nouvelId(),
        donnees: { ferme_id: ferme, nom: unique('Module'), zone_parente_id: null, type_abri: 'serre', surface_m2: null },
      };
      const p = patchZone(ancienne, retrait);
      await refuse([zoneModule, p], p, /état d’abri/iu);
      expect(await ligne('zone', zoneModule.id)).toBeNull();
    });

    it('une zone sans historique d’état d’abri se retire toujours', async () => {
      const z = await zoneEn(ferme, 'Serre sans journal');
      await accepte([patchZone(z, retrait)]);
    });

    it('l’historique d’une AUTRE zone ne retient pas celle-ci', async () => {
      const a = await zoneEn(ferme, 'Serre A');
      const b = await zoneEn(ferme, 'Serre B');
      await etatAbri(ferme, a, gerant.id);
      await accepte([patchZone(b, retrait)]);
    });

    it('isolement : un événement d’une autre ferme qui cite l’identifiant de la zone ne la retient pas', async () => {
      const z = await zoneEn(ferme, 'Serre citée');
      await etatAbri(fermeVoisine, z, gerantVoisin.id);
      await accepte([patchZone(z, retrait)]);
      expect((await ligne('zone', z))?.supprime_le).not.toBeNull();
    });

    it('un autre type d’événement qui cite la zone dans son détail ne la retient pas', async () => {
      const z = await zoneEn(ferme, 'Serre récolte');
      await base.pool.query(
        `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, detail)
         VALUES ($1, $2, 'recolte', '2026-10-01', '2026-10-01T06:00:00Z', $3, 'tap', $4)`,
        [randomUUID(), ferme, gerant.id, JSON.stringify({ quantite: 3, unite: 'kg', categorie: null, zoneId: z })],
      );
      await accepte([patchZone(z, retrait)]);
    });
  });

  // ── Constat 4 ────────────────────────────────────────────────────────────────────────────
  describe('constat 4 : un équipier change la parente d’une zone sans chapelles (T10s) ; avec des chapelles, c’est le gérant', () => {
    it('zone sans chapelles, de « Plein champ » à un module : accepté pour l’équipier, historique « modification »', async () => {
      const m = await module(13, 1);
      const champ = await zoneEn(ferme, 'Plein champ');
      const z = await zoneEn(ferme, 'Asperges', champ);
      await accepte([patchZone(z, { zone_parente_id: m.zone })], equipier.jeton);
      expect(await ligne('zone', z)).toMatchObject({ zone_parente_id: m.zone, chapelle_debut: null, chapelle_fin: null, troncon: null });
      const r = await base.pool.query<{ operation: string }>(`SELECT operation FROM modification WHERE ligne_id = $1 AND operation = 'modification'`, [z]);
      expect(r.rows).toHaveLength(1);
    });

    it('et de nouveau vers une autre zone sans chapelles : accepté', async () => {
      const a = await zoneEn(ferme, 'Parcelle A');
      const b = await zoneEn(ferme, 'Parcelle B');
      const z = await zoneEn(ferme, 'Asperges', a);
      await accepte([patchZone(z, { zone_parente_id: b })], equipier.jeton);
    });

    it('zone qui A des chapelles : l’équipier ne change pas sa parente, la zone ne bouge pas', async () => {
      const a = await module(13, 1);
      const b = await module(13, 1);
      const z = await zoneEn(ferme, 'Asperges 1', a.zone, 4, 7);
      const p = patchZone(z, { zone_parente_id: b.zone });
      await refuse([p], p, /gérant/iu, equipier.jeton);
      expect((await ligne('zone', z))?.zone_parente_id).toBe(a.zone);
    });

    it('zone sans chapelles : l’équipier ne peut pas lui donner des chapelles en changeant sa parente', async () => {
      const m = await module(13, 1);
      const z = await zoneEn(ferme, 'Asperges');
      const p = patchZone(z, { zone_parente_id: m.zone, chapelle_debut: 4, chapelle_fin: 7 });
      await refuse([p], p, /gérant/iu, equipier.jeton);
    });
  });
});
