// @vitest-environment happy-dom
/** T183c — à l'écran : le nombre de plants au choix, la zone entière annoncée, et la phrase réelle, sans rien retaper. */
import { afterEach, describe, expect, it } from 'vitest';
import { bouton, champ, remplir, texte, toucher } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { dicter, type Mots } from './test/ferme-perennes.ts';
import { bancPlantations, fermePlantations, T } from './test/ferme-plantations.ts';
import { haricotsF1, PHRASE_THEOPHANE } from './test/table-plantations.ts';

const bancs: BancDicter[] = [];
afterEach(() => {
  for (const b of bancs.splice(0)) b.fermer();
});
async function dire(phrase: string, ...modele: readonly Mots[]): Promise<BancDicter> {
  const b = await bancPlantations();
  bancs.push(b);
  await dicter(b, phrase, modele, fermePlantations());
  return b;
}
const salades = (plus: Mots = {}): Mots => ({ type: 'planter', espece: 'salade', zone: 'Jardin', temps: 'passe', ...plus });
const series = (b: BancDicter) => b.b.base.lireDirect<{ espece_id: string; ancre_date: string; parametres: string }>('SELECT espece_id, ancre_date, parametres FROM serie WHERE id <> ? AND supprime_le IS NULL AND cree_le > ?', [T.choux, '2026-01-01']);
const faits = (b: BancDicter) => b.b.base.lireDirect("SELECT id FROM evenement WHERE type = 'realise' AND date >= '2026-09-30'");

describe('seul le nombre de plants diffère', () => {
  it('deux boutons, rien de choisi ; le nombre touché s’écrit', async () => {
    const b = await dire('planté 90 salades au jardin planche 1', salades({ planches: ['1'], plants: 9 }));
    expect(b.bloque()).toBe(true);
    expect(texte(b.ligne())).toContain('Votre phrase dit 90 plants, l’assistant a compris 9 plants.');
    expect(bouton('9 plants', b.ligne()).getAttribute('aria-pressed')).toBe('false');
    await toucher(bouton('90 plants', b.ligne()));
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(series(b).map((s) => (JSON.parse(s.parametres) as { plantsNotes?: { nombre: number } }).plantsNotes?.nombre)).toEqual([90]);
  });
});

describe('une zone sans planche', () => {
  it('toutes ses planches, annoncées avec leurs mètres avant « Valider »', async () => {
    const b = await dire('planté les salades au jardin', salades());
    expect(texte(b.ligne())).toContain('Toute la zone Jardin : 4 planches, 120 m.');
    expect(b.bloque()).toBe(false);
  });
  it('une planche décochée : l’annonce se tait', async () => {
    const b = await dire('planté les salades au jardin', salades());
    await toucher(bouton('Corriger', b.ligne()));
    const caseJ1 = [...b.ligne().querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'Jardin J-01');
    if (caseJ1 === undefined) throw new Error('J-01');
    await toucher(caseJ1);
    expect(texte(b.ligne())).not.toContain('Toute la zone');
  });
});

describe('pas tout compris', () => {
  it('la phrase de Théophane : rien de coché, un bouton propose les haricots au plan ; jamais faits', async () => {
    const b = await dire(PHRASE_THEOPHANE, haricotsF1);
    expect(b.bloque()).toBe(true);
    expect(b.conteneur.querySelectorAll('input[type="checkbox"]:checked').length).toBe(0);
    await toucher(bouton(/^Oui : Haricot, F1-P01, F1-P02, à planter le lun\. 05\/10/, b.ligne()));
    expect(texte(b.ligne())).toContain('Toute la zone F1 : 2 planches, 60 m.');
    // Tailler, arracher, traiter : dits, et sur aucune ligne ; on relit.
    await toucher(bouton('J’ai relu, rien d’autre à noter', b.conteneur));
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(series(b).map((s) => [s.espece_id, s.ancre_date])).toEqual([[T.haricot, '2026-10-05']]);
    expect(faits(b)).toEqual([]);
  });
  it('« environ 40 plants » : le nombre se tape, et la fiche se remplit à la main', async () => {
    const b = await dire('planté environ 40 salades au jardin planche 1', salades({ planches: ['1'], plants: 40 }));
    expect(b.bloque()).toBe(true);
    await remplir(champ(/^Nombre de plants/, b.ligne()), '38');
    const caseJ1 = [...b.ligne().querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'Jardin J-01');
    if (caseJ1 === undefined) throw new Error('la zone dite n’est pas ouverte');
    await toucher(caseJ1);
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(series(b)).toHaveLength(1);
  });
  it('culture comprise, planche absente : elle se choisit, la culture reste', async () => {
    const b = await dire('planté des salades au jardin planche 9', salades({ planches: ['4'] }));
    expect(b.bloque()).toBe(true);
    expect(texte(b.ligne())).toContain('Pas de planche 9 dans Jardin.');
    expect(texte(b.ligne().querySelector('.dicter-titre'))).toBe('Salade');
  });
});

describe('rangs', () => {
  it('« planté des salades au jardin rang 2 » : trois rangs par planche, la planche se demande', async () => {
    const b = await dire('planté des salades au jardin rang 2', salades({ planches: ['2'] }));
    expect(b.bloque()).toBe(true);
    expect(b.ligne().dataset.problemes).toBe('rangs_sans_planche');
  });
  it('« les asperges rangs 1 à 3 en 2019 » : la zone Asperges, sans la redire', async () => {
    const asperges = (rangs: readonly number[]): Mots => ({ type: 'planter', espece: 'asperge', zone: 'Asperges', rangs, annee: 2019, temps: 'passe' });
    expect((await dire('planté les asperges rangs 1 à 3 en 2019', asperges([1, 2, 3]))).bloque()).toBe(false);
    expect((await dire('planté les asperges rangs 1 à 3 en 2019', asperges([1, 2]))).bloque()).toBe(true);
  });
});

describe('sans verbe', () => {
  it('« salades au jardin planche 1 » : la ligne est remplie, « C’est fait ? » se demande', async () => {
    const b = await dire('salades au jardin planche 1', salades({ planches: ['1'] }));
    expect(b.ligne().dataset.problemes).toBe('fait_a_preciser');
    await toucher(bouton('C’est fait', b.ligne()));
    expect(b.bloque()).toBe(false);
  });
});
