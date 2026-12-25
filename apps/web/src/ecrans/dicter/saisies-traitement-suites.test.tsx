// @vitest-environment happy-dom
/** T143b — dicter un traitement, les cas de côté : fiche d'un produit inconnu, planches sans la culture, autre jour, récolte de la même phrase, annulation partielle. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerteRecolte, lireTraitements } from '../aujourdhui/dar.ts';
import { lireRegistre, SQL_TRAITEMENTS } from '../ferme/phyto/donnees.ts';
import { annulerTraitement } from '../aujourdhui/traitement/donnees.ts';
import { EMPLACEMENT, ESPECE, FERME } from '../serie/test/ferme-serie.ts';
import { aBouton, attendre, bouton, champ, liste, remplir, texte, toucher, unTour } from '../serie/test/outils.ts';
import { action, JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSaisies, dicter, ecrits, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const COMPLET = { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' };
const detail = (i = 0) => ecrits(b)[i]?.detail as Record<string, unknown> | undefined;

describe('T143b : produit inconnu', () => {
  it('sa fiche s’ouvre avec le nom dit, la phrase et la ligne restent ; enregistrée, elle est prise', async () => {
    const phrase = 'traité les tomates de E1 au Karaté Zeon, 2 kilos hectare, mildiou';
    await dicter(b, phrase, { ...COMPLET, produit: 'Karaté Zeon' });
    expect(problemes(b)).toEqual(['produit_inconnu']);
    expect(texte(b.ligne())).toContain('« Karaté Zeon » inconnu dans vos fiches');
    await toucher(bouton('Créer la fiche du produit', b.ligne()));
    const dialogue = () => document.querySelector<HTMLElement>('.parc-saisie');
    await attendre(() => dialogue() !== null, 'fiche ouverte');
    const d = dialogue() ?? b.conteneur;
    expect(champ('Nom commercial', d).value).toBe('Karaté Zeon');
    await remplir(champ('Délai avant récolte (jours)', d), '7');
    await toucher(bouton('Enregistrer', d));
    await attendre(() => dialogue() === null && problemes(b).length === 0, 'fiche fermée, produit pris');
    expect(b.phrase()).toBe(phrase);
    await b.noter();
    expect(detail()).toMatchObject({ dose: { valeur: 2, unite: 'kg/ha' }, recolteAutoriseeLe: '2026-10-07' });
  });

  it('fiche refermée sans rien créer : tout est encore là, bloqué', async () => {
    await dicter(b, 'Karaté Zeon', { ...COMPLET, produit: 'Karaté Zeon' });
    await remplir(champ('Cible', b.ligne()), 'pucerons');
    await toucher(bouton('Créer la fiche du produit', b.ligne()));
    await attendre(() => document.querySelector('.parc-saisie') !== null, 'fiche ouverte');
    await toucher(bouton('Fermer', document.querySelector<HTMLElement>('.parc-saisie') ?? b.conteneur));
    await unTour();
    expect(champ('Cible', b.ligne()).value).toBe('pucerons');
    expect([problemes(b), b.bloque()]).toEqual([['produit_inconnu'], true]);
  });
});

describe('T143b : la culture et ses planches', () => {
  it('« planches 1 à 4 » alors que la culture n’est que sur deux : les autres sont dites non comptées', async () => {
    await dicter(b, 'tomates de E1 planches 1 à 4, bouillie bordelaise, 2 kilos hectare, mildiou', { ...COMPLET, planches: ['1', '2', '3', '4'] });
    expect(texte(b.ligne())).toMatch(/Rien de cette culture sur P3, P4/);
    expect(champ('Surface traitée (m²)', b.ligne()).value).toBe('48');
    await b.noter();
    expect(ecrits(b)[0]?.emplacement_ids).toEqual([D.planches[0], D.planches[1]]);
  });

  it('une culture ajoutée à la main partage la quantité dite', async () => {
    await dicter(b, '2 kilos de bouillie bordelaise sur E1, mildiou', { ...COMPLET, espece: null, doseUnite: 'kg' });
    expect(b.un('partage-quantite')).toBeNull();
    await toucher(bouton('Corriger', b.ligne()));
    await toucher(bouton('Ajouter une culture traitée', b.ligne()));
    expect(problemes(b, 1)).toContain('culture_manquante');
    await remplir(liste('Culture traitée', b.ligne(1)), S.sFraise);
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['repartition_a_choisir'], ['repartition_a_choisir']]);
    await toucher(bouton('Au total', b.un('partage-quantite') ?? b.conteneur));
    await b.noter();
    expect(ecrits(b).map((e) => [e.serie_id, (e.detail as { dose: { valeur: number } }).dose.valeur])).toEqual([[S.sTomate, 1.333], [S.sFraise, 0.667]]);
  });

  it('une surface dite pour deux cultures n’est attribuée à aucune', async () => {
    const commun = { ...COMPLET, espece: null, zone: null, surface: 500 };
    await dicter(b, '500 m² sur E1 et fraises, bouillie bordelaise, 2 kilos hectare, mildiou', { ...commun, zone: 'E1' }, { ...commun, espece: 'fraises' });
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['surface_manquante'], ['surface_manquante']]);
    expect(texte(b.ligne())).toContain('500 m² pour plusieurs cultures');
  });

  it('zone inconnue : la culture se choisit parmi celles en place, rien n’est retenu seul', async () => {
    await dicter(b, 'tomates en E9, bouillie bordelaise, 2 kilos hectare, mildiou', { ...COMPLET, zone: 'E9' });
    expect(problemes(b)).toEqual(['zone_inconnue']);
    await remplir(liste('Culture traitée', b.ligne()), S.sTomate);
    expect([problemes(b), champ('Surface traitée (m²)', b.ligne()).value]).toEqual([[], '48']);
  });

  it('un autre jour : les cultures de ce jour-là, relues ; avant la plantation, il n’y en a pas', async () => {
    await dicter(b, 'tomates de E1, bouillie bordelaise, 2 kilos hectare, mildiou', COMPLET);
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Jour', b.ligne()), '2026-09-28');
    await attendre(() => problemes(b).length === 0, 'cultures du 28 lues');
    await remplir(champ('Jour', b.ligne()), '2026-07-01');
    await attendre(() => problemes(b).includes('culture_introuvable'), 'rien en place le 1er juillet');
    await remplir(champ('Jour', b.ligne()), '2026-09-28');
    await attendre(() => problemes(b).length === 0, 'retour au 28');
    await b.noter();
    expect([ecrits(b)[0]?.date, detail()?.recolteAutoriseeLe]).toEqual(['2026-09-28', '2026-10-19']);
  });
});

describe('T143b : une plantation pérenne sans campagne', () => {
  it('traitée sur ses planches : le registre nomme la culture, la récolte de ses planches est arrêtée', async () => {
    b.reponse = { ok: true, actions: [action({ type: 'traiter', especeId: ESPECE.fraise, varieteId: null, emplacementIds: [EMPLACEMENT.t2p03], mots: { produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', surface: null, cible: 'oïdium', operateur: null } })] };
    await b.monter();
    await b.dicter('bouillie bordelaise sur les fraises T2-P03, 2 kilos hectare, oïdium');
    await attendre(() => b.lignes().length === 1, 'proposition');
    expect(problemes(b)).toEqual([]);
    await b.noter();
    expect(ecrits(b)[0]).toMatchObject({ serie_id: null, campagne_id: null, emplacement_ids: [EMPLACEMENT.t2p03] });
    const registre = await lireRegistre(b.b.porte, FERME, await b.b.porte.lire(SQL_TRAITEMENTS, [FERME]));
    expect(registre.map((l) => [l.culture, l.emplacements])).toEqual([['Fraise', 'T2-P03']]);
    expect(await lireTraitements(b.b.porte, FERME, JOUR).then((t) => alerteRecolte(t, [{ id: EMPLACEMENT.t2p03, code: 'T2-P03' }], JOUR))).toMatch(/interdite/);
  });

  it('« les fraises », sans lieu : la série suivie, et la vieille plantation dite, à ajouter', async () => {
    await dicter(b, 'traité les fraises, bouillie bordelaise, 2 kilos hectare, mildiou', { ...COMPLET, zone: null, espece: 'fraises' });
    expect(b.lignes()).toHaveLength(1);
    expect(texte(b.ligne())).toMatch(/Aussi en place, pas compté : Fraise \(T2-P03\)/);
    await toucher(bouton('Ajouter une culture traitée', b.ligne()));
    const [ligne] = b.lignes().slice(1);
    const choix = [...liste('Culture traitée', ligne).options].find((o) => o.text.includes('T2-P03'))?.value ?? '';
    await remplir(liste('Culture traitée', ligne), choix);
    expect(texte(b.ligne(0))).not.toContain('Aussi en place');
    await b.noter();
    expect(ecrits(b).map((e) => e.emplacement_ids)).toEqual([[EMPLACEMENT.t2p01], [EMPLACEMENT.t2p03]]);
  });
});

describe('T143b : le délai avant récolte et la phrase entière', () => {
  it('une récolte dictée avec le traitement est arrêtée par son délai', async () => {
    await dicter(b, 'traité les tomates de E1 planche 1, bouillie bordelaise, 2 kilos hectare, mildiou, puis récolté 5 kg', COMPLET, { type: 'recolter', espece: 'tomate', zone: 'E1', planches: ['1'], quantite: 5, unite: 'kg', decalageJours: 0, temps: 'passe' });
    expect(problemes(b, 1)).toEqual(['recolte_interdite']);
    expect(b.bloque()).toBe(true);
  });

  it('sans délai, le doute sur la récolte prévue est dit ; à zéro jour aussi', async () => {
    await dicter(b, 'tomates de E1, bouillie bordelaise, 2 kilos hectare, mildiou', COMPLET);
    await remplir(champ('Délai avant récolte (jours)', b.ligne()), '');
    expect(problemes(b)).toEqual(['dar_manquant']);
    expect(texte(b.ligne())).toContain('impossible de dire si elle reste permise');
    await remplir(champ('Délai avant récolte (jours)', b.ligne()), '0');
    expect(texte(b.ligne())).toContain('Aucun délai avant récolte (0 jour)');
    expect(problemes(b)).toEqual([]);
  });

  it('ce que les lignes ne reprennent pas est dit : eau de la bouillie, délai', async () => {
    await dicter(b, 'traité E1 bouillie bordelaise 2 kilos hectare dans 300 litres, mildiou, délai 3 jours', COMPLET);
    expect(texte(b.un('pas-note'))).toMatch(/300 litres/);
    expect(texte(b.un('dit-non-repris'))).toMatch(/délai 3 jours/);
    expect(b.bloque(), 'un délai dit se relit').toBe(true);
  });

  it('« Paul a traité » : l’opérateur se note ; un produit dit pour un désherbage est signalé', async () => {
    await dicter(b, 'Paul a traité les tomates de E1, bouillie bordelaise, 2 kilos hectare, mildiou, et désherbé au vinaigre', { ...COMPLET, operateur: 'Paul' }, { type: 'fait', zone: 'E1', tache: 'désherbage', produit: 'vinaigre', temps: 'passe' });
    expect(champ('Opérateur', b.ligne()).value).toBe('Paul');
    expect(texte(b.ligne(1))).toContain('pas noté avec ce geste : vinaigre');
    await toucher(bouton('Retirer', b.ligne(1)));
    await b.noter();
    expect(detail()?.operateur).toBe('Paul');
  });
});

describe('T143b : annuler', () => {
  it('un des deux traitements a été annulé au registre entre-temps : seul l’autre l’est', async () => {
    const kilos = { ...COMPLET, espece: null };
    await dicter(b, 'E1 et fraises, bouillie bordelaise, 2 kilos hectare, mildiou', kilos, { ...kilos, zone: null, espece: 'fraises' });
    await b.noter();
    const [premier] = b.evenements();
    await act(async () => {
      await annulerTraitement(b.b.porte, FERME, String(premier?.id), JOUR);
    });
    await toucher(bouton('Annuler', b.un('bandeau-dictee') ?? b.conteneur));
    await attendre(() => b.evenements().length === 4, 'une annulation chacun, pas deux');
    await unTour();
    expect(ecrits(b).filter((e) => e.remplace_sorte === 'annulation').map((e) => e.serie_id).sort()).toEqual([S.sTomate, S.sFraise].sort());
    expect(aBouton('Annuler', b.conteneur)).toBe(false);
    expect(ecrits(b)[1]?.emplacement_ids).toEqual([EMPLACEMENT.t2p01]);
  });
});
