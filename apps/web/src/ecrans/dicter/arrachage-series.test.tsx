// @vitest-environment happy-dom
/**
 * T183 — les arrachages de séries à l'écran : « on a tout arraché en E1 » se montre culture par culture avant
 * « Valider » ; ce qui s'écrit, et « Annuler » ; « Dicter ici » ; ce qui bloque a une issue. Données fictives.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { attendre, bouton, texte, toucher, type Ligne } from '../serie/test/outils.ts';
import { verifierProposition } from '@planif/core/dictee';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { A } from './test/ferme-asperges.ts';
import { D } from './test/ferme-dictee.ts';
import { dicter, fermerTout, type Mots } from './test/ferme-perennes.ts';
import { bancArrachage, fermeArrachage, H } from './test/table-arrachage.ts';

let b: BancDicter;
afterEach(() => {
  fermerTout();
});
const F = (plus: Mots): Mots => ({ type: 'fait', tache: 'arrachage', temps: 'passe', ...plus });
const ouvrir = async (phrase: string, modele: readonly Mots[]): Promise<void> => {
  b = await bancArrachage();
  await dicter(b, phrase, modele, fermeArrachage());
};
/** Les arrachages notés : série et planches. */
const notes = () =>
  b.b.base
    .lireDirect<Ligne>("SELECT serie_id, emplacement_ids, date FROM evenement WHERE type = 'realise' AND json_extract(detail, '$.etape') = 'arrachage' ORDER BY serie_id")
    .map((e) => [e.serie_id, JSON.parse(String(e.emplacement_ids)) as unknown, e.date]);

describe('T183 : « on a tout arraché en E1 »', () => {
  it('une ligne par culture en place, avec son compte ; une transaction ; « Annuler » rend tout', async () => {
    await ouvrir('on a tout arraché en E1', [F({ zone: 'E1' })]);
    expect(b.lignes().map((l) => (/Tomate|Radis/.exec(texte(l)))?.[0])).toEqual(['Tomate', 'Radis']);
    expect(texte(b.ligne(0))).toMatch(/Toute la culture : 2 planches/);
    expect(texte(b.ligne(1))).toMatch(/Toute la culture : 1 planche(?!s)/);
    expect(b.b.transactions()).toBe(0);
    await b.noter();
    expect(b.b.transactions()).toBe(1);
    expect(notes()).toEqual([[H.series.tomates, D.planches.slice(0, 2), JOUR], [H.series.radis, D.planches.slice(2, 3), JOUR]]);
    await toucher(bouton('Annuler', b.conteneur));
    await attendre(() => texte(b.un('message-dictee')).includes('Annulé : tout est comme avant'), 'annulé');
    // Les travaux sont de nouveau à faire.
    await b.dicter('on a tout arraché en E1');
    await attendre(() => b.lignes().length === 2, 'proposés de nouveau');
  });

  it('une ligne retirée : ce qui reste en place se relit avant « Valider »', async () => {
    await ouvrir('on a tout arraché en E1', [F({ zone: 'E1' })]);
    await toucher(bouton('Retirer', b.ligne(1)));
    expect(b.bloque()).toBe(true);
    expect(texte(b.conteneur)).toMatch(/la phrase dit P1, P2, P3, la ligne arrache P1, P2/);
  });

  it('une culture encore en récolte : elle est montrée, bloque, et l’écran dit où la noter', async () => {
    await ouvrir('on a tout arraché au jardin', [F({ zone: 'Jardin' })]);
    expect(b.lignes()).toHaveLength(2);
    expect(texte(b.ligne(0))).toMatch(/Arrachage : Carotte.*notez-le dans Planches/);
    expect(b.bloque()).toBe(true);
  });
});

describe('T183 : le lieu que l’assistant n’a pas rendu', () => {
  it('« arraché les radis » : une seule culture possible, prise et montrée', async () => {
    await ouvrir('arraché les radis', [F({ espece: 'radis' })]);
    expect(texte(b.ligne())).toMatch(/P3/);
    expect(b.bloque()).toBe(false);
  });
  it('une série rendue comme une pérenne : son travail prévu, sur ses planches', async () => {
    await ouvrir('arraché les tomates en E1', [{ type: 'arracher', espece: 'tomates', zone: 'E1', temps: 'passe' }]);
    expect(b.bloque(), texte(b.conteneur)).toBe(false);
    await b.noter();
    expect(notes()).toEqual([[H.series.tomates, D.planches.slice(0, 2), JOUR]]);
  });
});

it('T183 : « Dicter ici », depuis le rang 3 : ce rang, pas la plantation', async () => {
  b = await bancArrachage();
  const ici = { id: A.rangs[2] ?? '', nom: 'A-03' };
  const r = verifierProposition({ actions: [{ type: 'arracher', espece: 'asperges', temps: 'passe' }] }, fermeArrachage(), { aujourdhui: JOUR, ici: ici.id });
  expect(r.ok).toBe(true);
  b.reponse = r.ok ? { ok: true, actions: r.actions } : { ok: true, actions: [] };
  await b.monter(ici);
  await b.dicter('arraché les asperges');
  await attendre(() => b.lignes().length > 0, 'proposition');
  expect(texte(b.ligne())).toMatch(/A-03 ; 7 autres restent/);
  expect(b.bloque(), texte(b.conteneur)).toBe(false);
});

it('T183 : « enlevé les kiwis » : l’écran demande si c’est un arrachage ; relu d’un tap, il s’écrit', async () => {
  await ouvrir('enlevé les kiwis', [{ type: 'arracher', espece: 'kiwis', temps: 'passe' }]);
  expect(b.bloque()).toBe(true);
  expect(texte(b.conteneur)).toMatch(/est-ce bien un arrachage/);
  const relu = [...b.conteneur.querySelectorAll('button')].find((x) => texte(x).includes('J’ai relu'));
  await toucher(relu ?? b.conteneur);
  expect(b.bloque(), texte(b.conteneur)).toBe(false);
});
