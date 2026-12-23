/**
 * Tests d'acceptation T127 — « Regrouper en un module » sur la grande serre (dix bâtiments collés, mesures du ticket), de la base
 * locale à la base locale, et les cases dans l'éditeur. Contrat : core/src/placement/test/contrat-serre-un-batiment.ts.
 */
import { regrouperEnModule } from '@planif/core/placement';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement } from '@planif/sync';
import type { Id } from '@planif/core';
import { describe, expect, it } from 'vitest';
import { GRILLE_GRANDE_SERRE, MESURES_GRANDE_SERRE, POINTS_DEHORS } from '../../../../../packages/core/src/placement/test/contrat-serre-un-batiment.ts';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { decouperSerres } from './bandes-serre.ts';
import type { Batiment, Zone } from './donnees.ts';
import { changementsDuModule, lireFermePourRegrouper } from './regrouper-module.tsx';

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c7${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(1) as Id<'Utilisateur'>;
const FERME = uuid(2) as Id<'Ferme'>;
const PLANCHE = uuid(3);
/** [chapelle de début, nombre, y du centre, longueur] : six au tronçon 1, quatre au tronçon 2. */
const MORCEAUX = [
  [1, 1, -91.35, 118.1], [2, 1, -91.35, 118.1], [3, 1, -91.35, 118.1], [4, 4, -91.35, 118.1], [8, 3, -91.35, 118.1], [11, 3, -91.35, 118.1],
  [1, 3, 61.45, 177.9], [4, 3, 61.45, 177.9], [7, 3, 61.45, 177.9], [10, 1, 85, 130.8],
] as const;

function baseDeFerme(): BaseMemoire {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  const r = (sql: string, p: readonly unknown[]): void => {
    base.recevoir(sql, p);
  };
  r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'F', 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [FERME]);
  r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
  MORCEAUX.forEach(([debut, n, y, longueur], i) => {
    r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, supprime_le) VALUES (?, ?, ?, NULL, 'serre', NULL)`, [uuid(0x100 + i), FERME, `Zone ${String(i)}`]);
    r(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, supprime_le)
       VALUES (?, ?, ?, 'serre_chapelle', ?, ?, 6, ?, ?, 0, ?, ?, 1, NULL, NULL)`,
      [uuid(0x200 + i), FERME, `Morceau ${String(i)}`, longueur, Math.round(96 * n) / 10, Math.round((-624 + 96 * (debut - 1) + 48 * n)) / 10, y, uuid(0x100 + i), n],
    );
  });
  // Une planche de la chapelle 10 nord, à 10 m au nord du centre de son bâtiment : (28,8 ; 95) sur le terrain.
  r(
    `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, supprime_le)
     VALUES (?, ?, ?, 'KN-1', 'planche', 30, 0.8, NULL, '2020-01-01', NULL, '[]', 0, 10, 0, NULL)`,
    [PLANCHE, FERME, uuid(0x109)],
  );
  return base;
}

const etat = (base: BaseMemoire) => ({
  batiments: base.lireDirect('SELECT id, nom, type, longueur_m, largeur_m, centre_x_m, centre_y_m, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, grille_detail FROM batiment WHERE supprime_le IS NULL ORDER BY id', []),
  zones: base.lireDirect('SELECT id, nom, zone_parente_id, chapelle_debut, chapelle_fin, troncon FROM zone WHERE supprime_le IS NULL ORDER BY id', []),
  planches: base.lireDirect('SELECT id, zone_id, placement_x_m, placement_y_m, orientation_deg FROM emplacement WHERE supprime_le IS NULL ORDER BY id', []),
});

describe('T127 : regrouper à l’écran', () => {
  it('un seul bâtiment avec sa grille détaillée, la planche garde sa place, et annuler rend les lignes d’avant', async () => {
    const base = baseDeFerme();
    try {
      const porte = creerPorte(base, { utilisateurId: GERANT, fermeId: FERME, maintenant: () => new Date('2026-12-23T08:00:00.000Z') });
      const avant = etat(base);
      const lue = await lireFermePourRegrouper(porte, FERME);
      const r = regrouperEnModule({ batiments: lue.serres, zones: lue.zones }, lue.serres.map((s) => s.id), { nom: 'Grande serre', batimentId: uuid(0x300), zoneId: uuid(0x301) });
      if (!r.ok) throw new Error(r.refus);
      const annulation: readonly ChangementPlacement[] = await porte.placer(changementsDuModule(lue, r, '2026-12-23T08:00:00.000Z'));
      const apres = etat(base);
      expect(apres.batiments).toHaveLength(1);
      expect(apres.batiments[0]).toMatchObject({ longueur_m: MESURES_GRANDE_SERRE.longueurM, largeur_m: MESURES_GRANDE_SERRE.largeurM, nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8 });
      expect(JSON.parse((apres.batiments[0] as { grille_detail: string }).grille_detail)).toEqual(GRILLE_GRANDE_SERRE);
      expect(apres.zones).toHaveLength(11);
      expect(apres.planches[0]).toMatchObject({ id: PLANCHE, placement_x_m: 28.8, placement_y_m: 95 });
      // Le regroupement relu garde la grille (ni perdue ni aplatie).
      const relue = await lireFermePourRegrouper(porte, FERME);
      expect((relue.serres[0] as unknown as { grilleDetail?: unknown }).grilleDetail).toEqual(GRILLE_GRANDE_SERRE);
      await porte.placer(annulation);
      expect(etat(base)).toEqual(avant);
    } finally {
      base.fermer();
    }
  });
});

describe('T127 : les cases dans l’éditeur', () => {
  it('23 cases, la chapelle 10 nord à 130,80 m, rien de dessiné dans la découpe', () => {
    const serre: Batiment = {
      id: 'b', nom: 'Grande serre', centre: { x: 0, y: 0 }, orientationDeg: 0, longueurM: 300.8, largeurM: 124.8, hauteurM: 6, zoneId: 'racine', nouveau: false,
      type: 'serre_chapelle',
      ligne: { nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail: JSON.stringify(GRILLE_GRANDE_SERRE) },
    };
    const zones: Zone[] = [
      { id: 'racine', nom: 'Grande serre', contour: null, parenteId: null },
      { id: 'nord', nom: 'Kiwis nord', contour: null, parenteId: 'racine', chapelleDebut: 10, chapelleFin: 10, troncon: 2 },
    ];
    const r = decouperSerres(zones, [serre]);
    expect(r.bandes.get('nord')?.case).toMatchObject({ longueurM: 130.8, centre: { x: 28.8, y: 85 } });
    expect(r.vides).toHaveLength(22);
    for (const [nom, x, y] of POINTS_DEHORS) {
      const couvert = [...r.vides.map((v) => v.case), ...[...r.bandes.values()].flatMap((b) => b.case ?? [])].some((c) => Math.abs(x - c.centre.x) < c.largeurM / 2 && Math.abs(y - c.centre.y) < c.longueurM / 2);
      expect(couvert, nom).toBe(false);
    }
  });
});
