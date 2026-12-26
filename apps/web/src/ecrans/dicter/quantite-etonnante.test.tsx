// @vitest-environment happy-dom
/**
 * Tests d'acceptation T162 à la voix : même règle, même question que le pavé, dans la fiche de
 * confirmation. La question s'ajoute ; la quantité dictée ne change pas.
 * Contrat : problème de ligne 'quantite_etonnante', data-testid="quantite-etonnante", bouton
 * « Oui, c’est ça » ; « Corriger » (celui de la ligne) ouvre la quantité.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, champ, remplir, texte, toucher } from '../serie/test/outils.ts';
import { action, JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSaisies, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const id = (n: number) => `0192f0c1-6262-7000-8000-${n.toString(16).padStart(12, '0')}`;
const P12 = [D.planches[0], D.planches[1]];

/** 12 kg de tomates déjà notés sur la série. */
async function douzeKilos(): Promise<void> {
  await b.b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'recolte', '2026-09-20', '2026-09-20T07:00:00.000Z', ?, 'tap', ?, ?, '[]', ?, '2026-09-20T07:00:00.000Z')`,
    [id(1), FERME, UTILISATEUR, S.sTomate, JSON.stringify(P12), JSON.stringify({ quantite: 12, unite: 'kg', categorie: null })],
  );
  b.b.remiseAZero();
}
const recolter = (quantite: number) => action({ type: 'recolter', emplacementIds: P12, quantite, unite: 'kg' });
/** Une vraie phrase : la récolte d'une série se relit dans la phrase (T183b). */
const PHRASE = (quantite: number): string => `récolté ${String(quantite)} kilos de cœur de pigeon en E1 planches 1 et 2`;
async function proposer(quantite: number): Promise<void> {
  b.reponse = { ok: true, actions: [recolter(quantite)] };
  await b.monter();
  await b.dicter(PHRASE(quantite));
  await attendre(() => b.lignes().length === 1, 'proposition affichée');
}
const notees = () => b.evenements().filter((e) => e.date === JOUR && e.type === 'recolte').map((e) => (JSON.parse(String(e.detail)) as { quantite: number }).quantite);
const question = () => b.ligne().querySelector('[data-testid="quantite-etonnante"]');
const posee = () => attendre(() => question() !== null, 'question posée');

describe('à la voix', () => {
  it('121 kg quand 12 kg au plus : question, puis « Oui, c’est ça » écrit la quantité dictée', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    expect(texte(question())).toContain('121 kg de tomate');
    expect(texte(question())).toContain('c’est bien ça ?');
    expect(problemes(b)).toEqual(['quantite_etonnante']);
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    expect(question()).toBeNull();
    await b.noter();
    expect(notees()).toEqual([121]);
  });
  it('120 kg : aucune question', async () => {
    await douzeKilos();
    await proposer(120);
    await new Promise((r) => setTimeout(r, 50));
    expect(question()).toBeNull();
    await b.noter();
    expect(notees()).toEqual([120]);
  });
  it('corrigée après « Oui » : la question revient pour la nouvelle quantité', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Quantité', b.ligne()), '1210');
    await posee();
    expect(b.bloque()).toBe(true);
  });
  it('« Corriger » pour changer le jour ne vaut pas réponse : la question reste posée', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    await toucher(bouton('Corriger', b.ligne()));
    expect(question()).not.toBeNull();
    await remplir(champ('Jour', b.ligne()), '2026-09-29');
    expect(question()).not.toBeNull();
    expect(problemes(b)).toContain('quantite_etonnante');
    expect(b.bloque()).toBe(true);
  });
  it('« Oui » vaut pour ce jour-là : le jour changé, la question revient', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    await toucher(bouton('Corriger', b.ligne()));
    expect(question()).toBeNull();
    await remplir(champ('Jour', b.ligne()), '2026-09-29');
    await posee();
  });
  it('quantité changée après « Oui » puis remise : pas de seconde question', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Quantité', b.ligne()), '1210');
    await posee();
    await remplir(champ('Quantité', b.ligne()), '121');
    expect(question()).toBeNull();
    await b.noter();
    expect(notees()).toEqual([121]);
  });
  it('la même phrase envoyée de nouveau relit la référence : la question se repose', async () => {
    await douzeKilos();
    await proposer(121);
    await posee();
    await b.ecrire(`${PHRASE(121)}, corrigée`);
    await attendre(() => b.lignes().length === 0, 'proposition retirée');
    await b.dicter(PHRASE(121));
    await posee();
  });
  it('rendement de la série : 3 kg/m sur 2 × 30 m, 541 kg', async () => {
    await b.b.base.execute('UPDATE serie SET parametres = ?, longueur_m = 60 WHERE id = ?', [JSON.stringify({ mode: 'plant_achete', rendementAttendu: { par: 'metre', quantite: 3, unite: 'kg' } }), S.sTomate]);
    await proposer(541);
    await posee();
    expect(texte(question())).toContain('541 kg de tomate sur 60 m');
  });
  it('délai avant récolte : répondre à la quantité ne le passe pas', async () => {
    await douzeKilos();
    await b.b.base.execute(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'traitement', '2026-09-29', '2026-09-29T07:00:00.000Z', ?, 'tap', ?, ?, '[]', ?, '2026-09-29T07:00:00.000Z')`,
      [id(2), FERME, UTILISATEUR, S.sTomate, JSON.stringify(P12), JSON.stringify({ produitPhytoId: S.bordelaise, dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 48, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-10-20' })],
    );
    b.b.remiseAZero();
    await proposer(121);
    await posee();
    expect(problemes(b)).toEqual(['quantite_etonnante', 'recolte_interdite']);
    const t = texte(b.ligne());
    expect(t.indexOf('Récoltée quand même')).toBeLessThan(t.indexOf('c’est bien ça ?'));
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    expect(problemes(b)).toEqual(['recolte_interdite']);
    expect(b.bloque()).toBe(true);
  });
});
