// @vitest-environment happy-dom
/**
 * T174 — arrachages et « Jamais plantée » : finitions. Un bloc par point du ticket (1 à 5 ; la vitesse, point 6, est dans
 * apps/web/e2e/cultures-finies-zone.e2e.ts, et l'envoi des deux téléphones au serveur dans
 * apps/api/src/sync/jamais-plantee.integration.test.ts).
 *
 * Contrat d'écran posé ici :
 *   - liste des cultures finies : une culture écartée faute de planche dite sur son arrachage est nommée (culture et
 *     planches) dans un élément `data-testid="finie-ecartee"`, hors du compte « Noter n arrachages » ;
 *   - `arracherEnsemble` rend aussi les cultures écartées, `ecartees: { serieId, libelle }[]` ;
 *   - Planches : une culture retirée (« Jamais plantée ») dont le journal dit qu'elle a été plantée est signalée dans un
 *     élément `data-testid="plantee-retiree"`, qui la nomme et porte le bouton « Rétablir la culture ».
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) sur T2-P01 et T2-P02, et un chou sur T2-P03.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type BaseLocale, type PorteDonnees, type SaisieEvenement } from '@planif/sync';
import { EMPLACEMENT, ESPECE, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc, type Ligne } from '../serie/test/outils.ts';
import { preparerAbandon, verifierJamaisPlantees } from '../serie/ecritures.ts';
import { annulerArrachage } from './arrachage-serie.ts';
import { arracherEnsemble, gesteGarde, type ArrachageDemande } from './arrachages.ts';
import { chargerPlan, type Plan } from './calculs.ts';
import { CulturesFinies, noteDuGeste } from './CulturesFinies.tsx';
import { EcranPlan } from './EcranPlan.tsx';
import { culturesFinies } from './finies.ts';
import { jamaisPlantee, rangerDejaNotees, trierFinies } from './finies-journal.ts';
import { lireRetirees, retablirCulture } from './retirees.ts';

const [P1, P2, P3] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02, EMPLACEMENT.t2p03];
const JOUR = '2027-06-20';
const S2027 = { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' };
const OCC_P1 = '0192f0c1-1212-7000-8000-000000001741';
const CHOU = '0192f0c1-1212-7000-8000-000000001742';
const OCC_CHOU = '0192f0c1-1212-7000-8000-000000001743';
const AUTRE_FERME = '0192f0c1-1212-7000-8000-0000000017ff';
const COLLEGUE = '0192f0c1-1212-7000-8000-0000000017aa';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

const inserer = async (table: string, ligne: Ligne): Promise<void> => {
  await b.base.execute(`INSERT INTO ${table} (${Object.keys(ligne).join(', ')}) VALUES (${Object.keys(ligne).map(() => '?').join(', ')})`, Object.values(ligne));
};
const copier = async (table: string, id: string, change: Ligne): Promise<void> => {
  const [o] = b.base.lireDirect<Ligne>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  await inserer(table, { ...o, ...change });
};
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  b = await creerBanc();
  await copier('occupation', OCCUPATION_LAITUE, { id: OCC_P1, emplacement_id: P1 });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

const porte = (base: BaseLocale = b.base, fermeId: string = FERME): PorteDonnees =>
  creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: fermeId as Id<'Ferme'>, maintenant: () => new Date(`${JOUR}T08:00:00Z`) });
/** Le second téléphone, ou un collègue de la ferme. */
const porteDe = (fermeId: string, utilisateurId: string): PorteDonnees =>
  creerPorte(b.base, { utilisateurId: utilisateurId as Id<'Utilisateur'>, fermeId: fermeId as Id<'Ferme'>, maintenant: () => new Date(`${JOUR}T07:00:00Z`) });
const plan = (): Promise<Plan> => chargerPlan(porte(), FERME, { saison: S2027, aujourdhui: JOUR });
const finies = async () => culturesFinies((await plan()).lignes);
const demandes = async (): Promise<ArrachageDemande[]> => (await finies()).map((c) => ({ serieId: c.serieId, libelle: c.libelle, planches: c.planches, date: c.fin }));
const chou = async (): Promise<void> => {
  await copier('serie', SERIE_LAITUE, { id: CHOU, espece_id: ESPECE.chou, variete_id: VARIETE.filderkraut });
  await copier('occupation', OCCUPATION_LAITUE, { id: OCC_CHOU, serie_id: CHOU, emplacement_id: P3 });
};

type Detail = Pick<SaisieEvenement, 'type' | 'detail'>;
const PLANTATION = { type: 'realise', detail: { etape: 'plantation', quantiteReelle: null } } as Detail;
const ARRACHAGE = { type: 'realise', detail: { etape: 'arrachage', quantiteReelle: null } } as Detail;
const saisie = (quoi: Detail, serieId: string, planches: readonly string[], date = '2027-04-05', remplace: SaisieEvenement['remplaceEvenement'] = null): SaisieEvenement =>
  ({ ...quoi, date, source: 'tap', culture: { sorte: 'serie', serieId }, emplacementIds: planches, note: null, photos: [], remplaceEvenement: remplace }) as unknown as SaisieEvenement;
const noter = (quoi: Detail, serieId: string, planches: readonly string[], date?: string): Promise<string> => porte().saisirEvenement(saisie(quoi, serieId, planches, date));
/** La saisie d'un autre téléphone, arrivée par la synchro : écrite telle quelle, sans rien recalculer ici. */
const arriver = (quoi: Detail, serieId: string, planches: readonly string[], date?: string, fermeId: string = FERME): void => {
  const { ordre } = porteDe(fermeId, COLLEGUE).preparerSaisie(saisie(quoi, serieId, planches, date));
  b.base.recevoir(ordre.sql, ordre.parametres);
};

const attendre = async (vrai: () => boolean, quoi: string): Promise<void> => {
  for (let k = 0; k < 200 && !vrai(); k++) {
    await act(async () => {
      await new Promise((f) => setTimeout(f, 10));
    });
  }
  expect(vrai(), quoi).toBe(true);
};
const rendre = async (element: Parameters<Root['render']>[0]): Promise<void> => {
  await act(async () => {
    racine.render(element);
    await Promise.resolve();
  });
};
const q = (sel: string) => conteneur.querySelector<HTMLElement>(sel);
const tous = (sel: string) => [...conteneur.querySelectorAll<HTMLElement>(sel)];
const bouton = (t: string | RegExp) => [...conteneur.querySelectorAll('button')].find((x) => (typeof t === 'string' ? x.textContent.trim() === t : t.test(x.textContent)));
const toucher = (e: HTMLElement | null | undefined): void => {
  if (e == null) throw new Error('rien à toucher');
  act(() => {
    e.click();
  });
};
const liste = async (p: PorteDonnees = porte()): Promise<void> => {
  await rendre(<CulturesFinies porte={p} fermeId={FERME} aujourdhui={JOUR} finies={await finies()} zoneId={null} surNote={() => undefined} />);
};
const arrachagesDe = (serieId: string): number =>
  b.base.lireDirect<{ n: number }>(`SELECT count(*) AS n FROM evenement WHERE serie_id = ? AND type = 'realise' AND json_extract(detail, '$.etape') = 'arrachage'`, [serieId])[0]?.n ?? 0;

describe('T174 point 1 : un arrachage noté sans dire la planche', () => {
  beforeEach(async () => {
    await chou();
    await noter(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await noter(PLANTATION, CHOU, [P3]);
    await noter(ARRACHAGE, SERIE_LAITUE, [], '2027-06-10');
  });

  it('le geste passe pour les autres, la culture est rendue à part, et « Annuler » défait le reste', async () => {
    const note = await arracherEnsemble(porte(), FERME, JOUR, await demandes());
    expect(note.notes).toBe(1);
    expect([arrachagesDe(CHOU), arrachagesDe(SERIE_LAITUE)], 'le chou seul est noté').toEqual([1, 1]);
    const { ecartees } = note as typeof note & { readonly ecartees?: readonly { serieId: string; libelle: string }[] };
    expect(ecartees?.map((e) => e.serieId)).toEqual([SERIE_LAITUE]);
    await note.annuler();
    expect((await finies()).map((f) => f.serieId).sort()).toEqual([SERIE_LAITUE, CHOU].sort());
  });

  it('dans la liste, elle est nommée avec ses planches ; « Noter » note les autres, sans échec', async () => {
    const batavia = (await finies()).find((f) => f.serieId === SERIE_LAITUE)?.libelle ?? '';
    await liste();
    await attendre(() => q('[data-testid="culture-finie"], [data-testid="finie-ecartee"]') !== null, 'liste');
    const ecartee = q('[data-testid="finie-ecartee"]')?.textContent ?? '';
    expect(ecartee, 'la culture écartée est nommée').toContain(batavia);
    expect(ecartee).toContain('T2-P01');
    expect(tous('[data-testid="culture-finie"]')).toHaveLength(1);
    toucher(bouton('Noter 1 arrachage'));
    await attendre(() => arrachagesDe(CHOU) === 1, 'le chou est noté');
    expect(q('[role="alert"]')).toBeNull();
  }, 30_000);
});

describe('T174 point 2 : « Annuler ce geste » après une modification ailleurs', () => {
  const retirer = async (): Promise<void> => {
    await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    // Un collègue a changé la fin prévue de la série : ses planches ne peuvent plus être rendues telles quelles.
    b.base.recevoir(`UPDATE serie SET prevu_fin_recolte = '2027-06-14' WHERE id = ?`, [SERIE_LAITUE]);
  };
  const statut = () => b.base.lireDirect<{ statut: string }>('SELECT statut FROM serie WHERE id = ?', [SERIE_LAITUE])[0]?.statut;

  it('le message « modifié entre-temps » reste affiché, et le geste reste là', async () => {
    await retirer();
    await liste();
    await attendre(() => bouton('Annuler ce geste') !== undefined, 'geste gardé');
    toucher(bouton('Annuler ce geste'));
    await attendre(() => q('[data-saisie-en-cours]') === null && conteneur.textContent.includes('modifié entre-temps'), 'message affiché');
    await attendre(() => bouton('Annuler ce geste')?.disabled === false, 'le geste reste annulable');
    expect(statut()).toBe('abandonnee');
    expect(conteneur.textContent).toContain('modifié entre-temps');
  }, 30_000);

  it('gardé sur le téléphone, il aboutit une fois le conflit levé, puis disparaît', async () => {
    await retirer();
    const geste = await gesteGarde(porte(), FERME, JOUR);
    expect(await geste?.annuler()).toContain('modifié entre-temps');
    const encore = await gesteGarde(porte(), FERME, JOUR);
    expect(encore, 'le geste n’est pas perdu').not.toBeNull();
    b.base.recevoir(`UPDATE serie SET prevu_fin_recolte = '2027-06-07' WHERE id = ?`, [SERIE_LAITUE]);
    expect(await encore?.annuler()).toBeNull();
    expect(statut()).not.toBe('abandonnee');
    expect(await gesteGarde(porte(), FERME, JOUR)).toBeNull();
  });
});

describe('T174 point 3 : plantée par un collègue, arrivée avec « Jamais plantée »', () => {
  const ANCIENNE = '0192f0c1-1212-7000-8000-000000001744';
  const signal = () => q('[data-testid="plantee-retiree"]');
  const serie = () => b.base.lireDirect<{ statut: string }>('SELECT statut FROM serie WHERE id = ?', [SERIE_LAITUE])[0]?.statut;
  const occupations = () => b.base.lireDirect<{ id: string; supprime: number; reel_du: string | null }>('SELECT id, supprime_le IS NOT NULL AS supprime, reel_du FROM occupation WHERE serie_id = ? ORDER BY id', [SERIE_LAITUE]);
  const plantations = () => b.base.lireDirect<{ id: string }>(`SELECT id FROM evenement WHERE serie_id = ? AND json_extract(detail, '$.etape') = 'plantation' AND remplace_sorte IS NULL`, [SERIE_LAITUE]);
  /** Retirée de T2-P03 des mois plus tôt : « Rétablir » ne la ramène pas. */
  beforeEach(async () => {
    await copier('occupation', OCCUPATION_LAITUE, { id: ANCIENNE, emplacement_id: P3, supprime_le: '2027-03-01T08:00:00.000Z' });
  });
  const ecran = async (): Promise<void> => {
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="ligne-plan"]') !== null, 'plan');
  };
  const retablir = async (): Promise<void> => {
    await attendre(() => signal() !== null, 'la culture plantée et retirée est signalée');
    expect(signal()?.textContent).toContain('Grenobloise');
    toucher(bouton('Rétablir la culture'));
    await attendre(() => signal() === null, 'plus rien à signaler');
    expect(serie()).not.toBe('abandonnee');
    expect(occupations().map((o) => [o.id, o.supprime, o.reel_du])).toEqual(
      [
        [OCCUPATION_LAITUE, 0, '2027-04-05'],
        [OCC_P1, 0, '2027-04-05'],
        [ANCIENNE, 1, null],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    );
    expect(plantations(), 'la plantation du collègue est intacte').toHaveLength(1);
  };

  it('« Jamais plantée » d’abord, la plantation ensuite : signalée ; « Rétablir la culture » rend la place', async () => {
    await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2]);
    localStorage.clear();
    expect([serie(), occupations().map((o) => o.supprime)]).toEqual(['abandonnee', [1, 1, 1]]);
    await ecran();
    await retablir();
  }, 30_000);

  it('la plantation d’abord, « Jamais plantée » de l’autre téléphone ensuite : de même, écran déjà ouvert', async () => {
    const abandon = await preparerAbandon({ porte: porte(), fermeId: FERME, maintenant: () => new Date(`${JOUR}T06:00:00Z`) }, SERIE_LAITUE);
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await ecran();
    expect(signal()).toBeNull();
    act(() => {
      for (const o of abandon?.ordres ?? []) b.base.recevoir(o.sql, o.parametres);
    });
    await retablir();
  }, 30_000);

  it('rien à signaler : jamais notée, plantation annulée, ou notée par une autre ferme ; aucune lecture de tout le journal', async () => {
    await chou();
    await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    const id = await noter(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await porte().saisirEvenement(saisie(PLANTATION, SERIE_LAITUE, [P1, P2], '2027-04-05', { sorte: 'annulation', evenementId: id as Id<'Evenement'> }));
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2], '2027-04-06', AUTRE_FERME);
    // Une série retirée et plantée dans la ferme voisine : elle ne se voit pas d'ici.
    await copier('serie', SERIE_LAITUE, { id: '0192f0c1-1212-7000-8000-000000001745', ferme_id: AUTRE_FERME });
    arriver(PLANTATION, '0192f0c1-1212-7000-8000-000000001745', [P1], '2027-04-06', AUTRE_FERME);
    const lues: string[] = [];
    const espionne: BaseLocale = {
      getAll: (sql, p) => {
        lues.push(sql);
        return b.base.getAll(sql, p);
      },
      execute: (sql, p) => b.base.execute(sql, p),
      writeTransaction: (fn) => b.base.writeTransaction(fn),
      onChange: (g, o) => b.base.onChange(g, o),
    };
    await rendre(<EcranPlan porte={porte(espionne)} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="cultures-finies"]') !== null, 'plan complet');
    await act(async () => {
      await new Promise((f) => setTimeout(f, 200));
    });
    expect(signal()).toBeNull();
    const journal = lues.filter((s) => /\b(FROM|JOIN)\s+evenement\b/i.test(s));
    expect(journal.filter((s) => !/\bserie_id\b|\bid\s*(=|IN\b)|remplace_evenement_id/i.test(s))).toEqual([]);
  }, 30_000);
});

const TRAITEMENT = { type: 'traitement', detail: { produitPhytoId: '0192f0c1-1212-7000-8000-0000000017b1', dose: { valeur: 1, unite: 'L' }, surfaceTraiteeM2: 30, cible: 'pucerons', operateur: 'Camille', recolteAutoriseeLe: '2027-05-10' } } as unknown as Detail;
const IRRIGATION = { type: 'irrigation', detail: { secteurIrrigationId: '0192f0c1-1212-7000-8000-0000000017b2', dureeMinutes: 30 } } as unknown as Detail;
const intervention = (categorie: string, plus: object): Detail => ({ type: 'intervention', detail: { type: 'Travail', categorie, outil: null, occurrenceVisee: null, ...plus } }) as unknown as Detail;
const ENGRAIS = intervention('fertilisation', { produit: 'Orgamine', quantite: { valeur: 2, unite: 'kg' } });

/**
 * Point 4, règle revue à la relecture du 26 décembre : un traitement, une irrigation ou un engrais se notent aussi avant de
 * planter (pépinière, préparation). C'est un indice, dit sur la ligne, jamais une preuve : les tests d'avant les comptaient
 * comme preuves, et l'appli écrivait de fausses dates de plantation et d'arrachage.
 */
describe('T174 point 4 : un traitement, une irrigation ou un engrais sont un indice, pas une preuve', () => {
  const tri = async () => {
    const t = await trierFinies(porte(), FERME, JOUR, await finies());
    return { plantees: t.plantees.map((f) => f.serieId), jamais: t.jamais.map((f) => [f.serieId, f.indice?.phrase ?? null]) };
  };
  const indices = [
    ['traitement', TRAITEMENT, 'Un traitement est noté le 3 mai'],
    ['irrigation', IRRIGATION, 'Une irrigation est notée le 3 mai'],
    ['engrais', ENGRAIS, 'Un engrais est noté le 3 mai'],
  ] as const;

  it.each(indices)('%s noté sur la culture : jamais cochée d’avance, dit sur sa ligne, le plus récent', async (_, quoi, phrase) => {
    await noter(quoi, SERIE_LAITUE, [P1], '2027-03-20');
    await noter(quoi, SERIE_LAITUE, [P2], '2027-05-03');
    expect(await tri()).toEqual({ plantees: [], jamais: [[SERIE_LAITUE, phrase]] });
    expect(await jamaisPlantee(porte(), FERME, SERIE_LAITUE, P1), 'la question se pose encore').toBe(true);
  });

  it.each(indices)('%s annulé : plus rien à en dire', async (_, quoi) => {
    const id = await noter(quoi, SERIE_LAITUE, [P1, P2], '2027-05-03');
    await porte().saisirEvenement(saisie(quoi, SERIE_LAITUE, [P1, P2], '2027-05-03', { sorte: 'annulation', evenementId: id as Id<'Evenement'> }));
    expect(await tri()).toEqual({ plantees: [], jamais: [[SERIE_LAITUE, null]] });
  });

  it('ni celui d’une autre culture sur la même planche, ni celui d’une autre ferme, ni un travail du sol ou un amendement', async () => {
    await chou();
    await noter(TRAITEMENT, CHOU, [P1, P2, P3], '2027-05-03');
    arriver(IRRIGATION, SERIE_LAITUE, [P1, P2], '2027-05-03', AUTRE_FERME);
    await noter(intervention('travail_sol', {}), SERIE_LAITUE, [P1, P2], '2027-03-20');
    await noter(intervention('amendement', { produit: 'Compost', quantite: { valeur: 100, unite: 'kg' } }), SERIE_LAITUE, [P1, P2], '2027-03-20');
    expect(Object.fromEntries((await tri()).jamais)).toEqual({ [SERIE_LAITUE]: null, [CHOU]: 'Un traitement est noté le 3 mai' });
  });

  it('une plantation notée, elle, prouve : cochée ; et arrivée entre la question et la réponse, rien n’est retiré', async () => {
    await noter(TRAITEMENT, SERIE_LAITUE, [P1, P2], '2027-05-03');
    await porte().ecrireEnsemble([], verifierJamaisPlantees(FERME, [SERIE_LAITUE]));
    await noter(PLANTATION, SERIE_LAITUE, [P1, P2]);
    expect((await tri()).plantees).toEqual([SERIE_LAITUE]);
    await expect(porte().ecrireEnsemble([], verifierJamaisPlantees(FERME, [SERIE_LAITUE]))).rejects.toThrow();
  });

  it('dans la liste : la phrase, les deux réponses ; « Jamais plantée » retire la culture, garde le traitement, et rien ne propose de la rétablir', async () => {
    await noter(TRAITEMENT, SERIE_LAITUE, [P1, P2], '2027-05-03');
    await liste();
    await attendre(() => q('[data-testid="jamais-plantee"]') !== null, 'liste');
    const ligne = q('[data-testid="jamais-plantee"]');
    expect(ligne?.textContent).toContain('Un traitement est noté le 3 mai');
    expect(ligne?.textContent).not.toContain('Rien ne dit');
    expect(ligne?.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    expect(bouton('Plantée, arrachée depuis')).toBeDefined();
    toucher(bouton('Jamais plantée'));
    toucher(bouton('Retirer 1 culture'));
    await attendre(() => b.base.lireDirect<{ statut: string }>('SELECT statut FROM serie WHERE id = ?', [SERIE_LAITUE])[0]?.statut === 'abandonnee', 'retirée');
    expect(b.base.lireDirect('SELECT remplace_sorte FROM evenement WHERE serie_id = ?', [SERIE_LAITUE])).toEqual([{ remplace_sorte: null }]);
    expect(await lireRetirees(porte(), FERME, JOUR)).toEqual([]);
  }, 30_000);
});

describe('T174 point 5 : jamais plus de 500 écritures dans un envoi', () => {
  const nombreux = (k: number) => `0192f0c1-1212-7000-9000-${String(k).padStart(12, '0')}`;
  /** `series` séries de `planches` planches, chacune arrachée au journal sans que le plan le sache (saisie d'avant T157). */
  const semer = async (series: number, planches: number) => {
    const [s] = b.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
    const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
    const notes: { serieId: string; evenement: string }[] = [];
    for (let k = 0; k < series; k++) {
      const serieId = nombreux(k);
      await inserer('serie', { ...s, id: serieId });
      const ids: string[] = [];
      for (let p = 0; p < planches; p++) {
        const emplacement = nombreux(1_000_000 + k * 1000 + p);
        ids.push(emplacement);
        await inserer('occupation', { ...o, id: nombreux(2_000_000 + k * 1000 + p), serie_id: serieId, emplacement_id: emplacement });
      }
      const { id, ordre } = porte().preparerSaisie(saisie(ARRACHAGE, serieId, ids, '2027-06-07'));
      b.base.recevoir(ordre.sql, ordre.parametres);
      notes.push({ serieId, evenement: id });
    }
    return notes;
  };
  /** La base, et le nombre de lignes écrites par chaque transaction : ce qu'un envoi porte au serveur. */
  const compteur = () => {
    const envois: number[] = [];
    const image = () => new Map(b.base.lireDirect<{ id: string; etat: string }>(`SELECT id, json_array(reel_du, reel_au, supprime_le) AS etat FROM occupation UNION ALL SELECT id, statut FROM serie UNION ALL SELECT id, '' FROM evenement`).map((l) => [l.id, l.etat]));
    const base: BaseLocale = {
      getAll: (sql, p) => b.base.getAll(sql, p),
      execute: (sql, p) => b.base.execute(sql, p),
      writeTransaction: async (fn) => {
        const avant = image();
        const r = await b.base.writeTransaction(fn);
        envois.push([...image()].filter(([id, etat]) => avant.get(id) !== etat).length);
        return r;
      },
      onChange: (g, o) => b.base.onChange(g, o),
    };
    return { base, envois };
  };
  const rangees = () => b.base.lireDirect<{ n: number }>('SELECT count(*) AS n FROM occupation WHERE reel_au IS NOT NULL')[0]?.n;

  it.each([
    [40, 20],
    [1, 600],
  ])('« Libérer » %i série(s) de %i planches : envois de 500 au plus, tout est libéré, et chaque arrachage s’annule encore', async (series, planches) => {
    const notes = await semer(series, planches);
    const { base, envois } = compteur();
    expect(await rangerDejaNotees(porte(base), FERME, notes.map((n) => n.serieId))).toBe(true);
    expect(Math.max(...envois)).toBeLessThanOrEqual(500);
    expect(rangees()).toBe(series * planches);
    envois.length = 0;
    // Le geste reste défaisable en entier : annuler les arrachages reprend les planches.
    if (planches < 500) {
      for (const n of notes) await annulerArrachage(porte(base), FERME, JOUR, n.evenement);
      expect(Math.max(...envois)).toBeLessThanOrEqual(500);
      expect(rangees()).toBe(0);
    }
  }, 60_000);

  it('noter puis annuler 40 séries de 20 planches : envois de 500 au plus, et tout revient', async () => {
    const liste: ArrachageDemande[] = [];
    const [s] = b.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
    const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
    for (let k = 0; k < 40; k++) {
      await inserer('serie', { ...s, id: nombreux(k) });
      const planches = Array.from({ length: 20 }, (_, p) => ({ id: nombreux(1_000_000 + k * 1000 + p), code: `P${String(p)}` }));
      for (const [p, e] of planches.entries()) await inserer('occupation', { ...o, id: nombreux(2_000_000 + k * 1000 + p), serie_id: nombreux(k), emplacement_id: e.id });
      liste.push({ serieId: nombreux(k), libelle: 'Batavia', planches, date: '2027-06-07' });
    }
    const { base, envois } = compteur();
    const note = await arracherEnsemble(porte(base), FERME, JOUR, liste);
    expect([note.notes, rangees()]).toEqual([40, 800]);
    await note.annuler();
    expect(rangees()).toBe(0);
    expect(Math.max(...envois)).toBeLessThanOrEqual(500);
  }, 60_000);
});

describe('T174, relecture : déjà retirée ailleurs, annulation incomplète', () => {
  const statut = (id: string) => b.base.lireDirect<{ statut: string }>('SELECT statut FROM serie WHERE id = ?', [id])[0]?.statut;
  const enTerre = (id: string) => b.base.lireDirect<{ emplacement_id: string }>('SELECT emplacement_id FROM occupation WHERE serie_id = ? AND supprime_le IS NULL ORDER BY emplacement_id', [id]).map((o) => o.emplacement_id);

  it('« Jamais plantée » sur une culture déjà retirée par l’autre téléphone : dit, et le geste d’avant s’annule encore', async () => {
    await chou();
    await arracherEnsemble(porte(), FERME, JOUR, [], [CHOU]);
    const abandon = await preparerAbandon({ porte: porte(), fermeId: FERME, maintenant: () => new Date(`${JOUR}T06:00:00Z`) }, SERIE_LAITUE);
    for (const o of abandon?.ordres ?? []) b.base.recevoir(o.sql, o.parametres);
    const fait = await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    expect([fait.retirees, fait.dejaRetirees]).toEqual([0, 1]);
    expect(noteDuGeste(fait)?.titre).toBe('Déjà retirée du plan');
    expect(await fait.annuler()).toBeNull();
    expect(statut(SERIE_LAITUE), 'le retrait de l’autre téléphone reste').toBe('abandonnee');
    const garde = await gesteGarde(porte(), FERME, JOUR);
    expect(garde?.retirees).toBe(1);
    expect(await garde?.annuler()).toBeNull();
    expect([statut(CHOU), statut(SERIE_LAITUE)]).toEqual(['prevue', 'abandonnee']);
  });

  it('un geste qui échoue sans rien écrire ne fait pas oublier le précédent', async () => {
    await chou();
    await arracherEnsemble(porte(), FERME, JOUR, [], [CHOU]);
    const muette: BaseLocale = { getAll: (sql, p) => b.base.getAll(sql, p), execute: (sql, p) => b.base.execute(sql, p), writeTransaction: () => Promise.reject(new Error('disque plein')), onChange: (g, o) => b.base.onChange(g, o) };
    await expect(arracherEnsemble(porte(muette), FERME, JOUR, [], [SERIE_LAITUE])).rejects.toThrow('disque plein');
    expect((await gesteGarde(porte(), FERME, JOUR))?.retirees).toBe(1);
  });

  it('annulation partielle : une planche changée ailleurs ne revient pas ; plus de bouton, donc plus de promesse', async () => {
    await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    b.base.recevoir(`UPDATE occupation SET supprime_le = '2027-06-20T09:30:00.000Z' WHERE id = ?`, [OCC_P1]);
    await liste();
    await attendre(() => bouton('Annuler ce geste') !== undefined, 'geste gardé');
    toucher(bouton('Annuler ce geste'));
    await attendre(() => conteneur.textContent.includes('modifié entre-temps') && bouton('Annuler ce geste') === undefined, 'dit, sans bouton');
    expect(conteneur.textContent).not.toContain('annulable ici');
    expect(enTerre(SERIE_LAITUE)).toEqual([P2]);
  }, 30_000);
});

describe('T174, relecture : « Rétablir la culture »', () => {
  const retirer = () => arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
  const lue = async () => {
    const r = (await lireRetirees(porte(), FERME, JOUR))[0];
    if (r === undefined) throw new Error('rien de signalé');
    return r;
  };
  const enTerre = () => b.base.lireDirect<{ emplacement_id: string }>('SELECT emplacement_id FROM occupation WHERE serie_id = ? AND supprime_le IS NULL ORDER BY emplacement_id', [SERIE_LAITUE]).map((o) => o.emplacement_id);

  it('les planches de la plantation notée reviennent, quelle que soit l’heure du retrait des autres', async () => {
    await retirer();
    // Un collègue retire T2-P02 hors ligne, après l'abandon ; la série porte son heure.
    b.base.recevoir(`UPDATE occupation SET supprime_le = '2027-06-20T10:00:00.000Z' WHERE id = ?`, [OCCUPATION_LAITUE]);
    b.base.recevoir(`UPDATE serie SET modifie_le = '2027-06-20T10:00:00.000Z' WHERE id = ?`, [SERIE_LAITUE]);
    arriver(PLANTATION, SERIE_LAITUE, [P1]);
    const r = await lue();
    expect([r.reviennent, r.restent]).toEqual([['T2-P01'], ['T2-P02']]);
    await retablirCulture(porte(), FERME, r);
    expect(enTerre()).toEqual([P1]);
  });

  it('planche reprise par une autre culture : dit avant le tap, sans l’interdire', async () => {
    await retirer();
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await chou();
    b.base.recevoir(`UPDATE occupation SET supprime_le = NULL, emplacement_id = ?, prevu_du = '2027-06-15', prevu_au = '2027-09-30' WHERE id = ?`, [P1, OCC_CHOU]);
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="plantee-retiree"]') !== null, 'signalée');
    expect(q('[data-testid="plantee-retiree"]')?.textContent).toMatch(/T2-P01 porte maintenant.*Filderkraut/);
    expect(q('[data-testid="plantee-retiree"]')?.textContent).not.toContain('T2-P02 porte');
    toucher(bouton('Rétablir la culture'));
    await attendre(() => enTerre().length === 2, 'rétablie');
  }, 30_000);

  it('une plantation notée sans planche vaut pour toute la série, même à côté d’une autre qui nomme T2-P01', async () => {
    await retirer();
    arriver(PLANTATION, SERIE_LAITUE, [P1]);
    arriver(PLANTATION, SERIE_LAITUE, [], '2027-04-08');
    const r = await lue();
    expect([r.reviennent, r.restent]).toEqual([['T2-P01', 'T2-P02'], []]);
    await retablirCulture(porte(), FERME, r);
    expect(enTerre()).toEqual([P1, P2].sort());
  });

  it('planche attendue par une culture plus tard : prévue, pas « maintenant » ; et pourquoi une planche ne revient pas', async () => {
    await retirer();
    arriver(PLANTATION, SERIE_LAITUE, [P1]);
    // La série finit après le début du chou : les deux se gêneront.
    b.base.recevoir(`UPDATE serie SET prevu_fin_recolte = '2027-07-31' WHERE id = ?`, [SERIE_LAITUE]);
    await chou();
    b.base.recevoir(`UPDATE occupation SET supprime_le = NULL, emplacement_id = ?, prevu_du = '2027-07-01', prevu_au = '2027-09-30' WHERE id = ?`, [P1, OCC_CHOU]);
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="plantee-retiree"]') !== null, 'signalée');
    const dit = q('[data-testid="plantee-retiree"] p')?.textContent ?? '';
    expect(dit).toMatch(/T2-P01 est prévue pour : .*Filderkraut à partir du 1er juillet/);
    expect(dit).not.toContain('porte maintenant');
    expect(dit).toContain('pas sur T2-P02, pas notée plantée');
  }, 30_000);

  it('raison d’une planche retirée avant, ou qui n’est plus dans la ferme', async () => {
    b.base.recevoir(`UPDATE occupation SET supprime_le = '2026-03-01T08:00:00.000Z' WHERE id = ?`, [OCC_P1]);
    await retirer();
    arriver(PLANTATION, SERIE_LAITUE, []);
    expect((await lue()).raisons).toEqual([{ codes: ['T2-P01'], raison: 'retirée avant' }]);
    b.base.recevoir(`UPDATE emplacement SET supprime_le = '2027-06-20T09:00:00.000Z' WHERE id = ?`, [P2]);
    expect((await lue()).raisons).toEqual([
      { codes: ['T2-P01'], raison: 'retirée avant' },
      { codes: ['T2-P02'], raison: 'plus dans la ferme' },
    ]);
  });

  it('texte court : la saisie en cause et sa date, sans jargon', async () => {
    await retirer();
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2], '2027-04-10');
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="plantee-retiree"]') !== null, 'signalée');
    const dit = q('[data-testid="plantee-retiree"] p')?.textContent ?? '';
    expect(dit).toContain('Plantation notée le 10 avril');
    expect(dit).not.toMatch(/journal|supprimée|« /);
    expect(dit.length).toBeLessThan(120);
  }, 30_000);
});

describe('T174 : rien de ce qui arrive après coup ne pousse un bouton', () => {
  it('arrachée ailleurs, feuille ouverte : « Arraché ? » n’a plus de sens et s’efface, sa place reste', async () => {
    await noter(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q(`[data-occupation="${OCC_P1}"]`) !== null && q('[data-testid="cultures-finies"]') !== null, 'plan');
    toucher(q(`[data-occupation="${OCC_P1}"]`));
    const places = () => tous('.plan-detail .plan-modifier').map((x) => [x.textContent, x.getAttribute('aria-hidden')]);
    expect(places()).toEqual([
      ['Arraché ?', null],
      ['Modifier la série', null],
    ]);
    b.base.recevoir(`UPDATE occupation SET reel_au = '2027-06-10' WHERE id = ?`, [OCC_P1]);
    await attendre(() => tous('.plan-detail .plan-modifier').length === 3, 'arrachage lu');
    expect(places()).toEqual([
      ['Arraché ?', 'true'],
      ['Modifier la série', null],
      ['Annuler l’arrachage', null],
    ]);
  }, 30_000);

  it('« Rétablir la culture » arrive sous le plan, jamais au-dessus des boutons de la page', async () => {
    await arracherEnsemble(porte(), FERME, JOUR, [], [SERIE_LAITUE]);
    arriver(PLANTATION, SERIE_LAITUE, [P1, P2]);
    await rendre(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await attendre(() => q('[data-testid="plantee-retiree"]') !== null, 'signalée');
    const apres = (sel: string) => q('[data-testid="plantee-retiree"]')?.compareDocumentPosition(q(sel) as Node);
    expect(apres('.plan-outils')).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(apres('[data-testid="plan-defilement"]')).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  }, 30_000);
});
