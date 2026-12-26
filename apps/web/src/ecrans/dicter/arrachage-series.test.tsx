// @vitest-environment happy-dom
/**
 * T183 — les arrachages de séries à l'écran : « on a tout arraché en E1 » se montre culture par culture avant
 * « Valider » ; ce qui s'écrit, et « Annuler » ; « Dicter ici ». Ce qui se demande s'ouvre vide, se touche et s'écrit. Données fictives.
 */
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { attendre, bouton, texte, toucher, type Ligne } from '../serie/test/outils.ts';
import { verifierProposition } from '@planif/core/dictee';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { A } from './test/ferme-asperges.ts';
import { D } from './test/ferme-dictee.ts';
import { dicter, fermerTout, P, type Mots } from './test/ferme-perennes.ts';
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

  it('une ligne retirée : le reste s’écrit seul', async () => {
    await ouvrir('on a tout arraché en E1', [F({ zone: 'E1' })]);
    await toucher(bouton('Retirer', b.ligne(1)));
    await b.noter();
    expect(notes()).toEqual([[H.series.tomates, D.planches.slice(0, 2), JOUR]]);
  });

  it('une culture encore en récolte : elle est montrée, bloque, et l’écran dit où la noter', async () => {
    await ouvrir('on a tout arraché au jardin', [F({ zone: 'Jardin' })]);
    expect(b.lignes()).toHaveLength(2);
    expect(texte(b.ligne(0))).toMatch(/Carotte : le plan ne prévoit pas encore son arrachage. Notez-le dans Planches/);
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

describe('T183 : demander n’est jamais une impasse', () => {
  const cases = (i = 0) => [...b.ligne(i).querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const cocher = async (code: string, i = 0): Promise<void> => {
    const c = cases(i).find((x) => (x.getAttribute('aria-label') ?? '').endsWith(code));
    if (c === undefined) throw new Error(`case ${code} absente : ${cases(i).map((x) => x.getAttribute('aria-label')).join(', ')}`);
    await toucher(c);
  };
  const choisirZone = async (nom: string): Promise<void> => {
    const liste = [...b.ligne().querySelectorAll('select')].find((x) => [...x.options].some((o) => o.text === nom));
    if (liste === undefined) throw new Error(`zone ${nom} absente`);
    await act(async () => {
      liste.value = [...liste.options].find((o) => o.text === nom)?.value ?? '';
      liste.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
  };
  const arrachees = () => b.b.base.lireDirect<Ligne>('SELECT emplacement_id FROM occupation WHERE plantation_id IS NOT NULL AND supprime_le IS NULL AND reel_au IS NOT NULL ORDER BY emplacement_id').map((o) => o.emplacement_id);
  const vide = (): void => {
    expect(cases().some((c) => c.checked)).toBe(false);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
  };

  it.each<[string, Mots]>([
    ['arraché un rang de kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
    ['arraché les kiwis, il reste un rang', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
    ['arraché des pieds dans les kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
    ['arraché le rang 2 de kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
    ['enlevé les kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
    ['arraché les kiwis sauf le rang 1', { type: 'arracher', espece: 'kiwis', rangs: [2, 3, 4], temps: 'passe' }],
  ])('« %s » : rien de coché, on touche le rang 2, « Valider »', async (phrase, modele) => {
    await ouvrir(phrase, [modele]);
    vide();
    expect(texte(b.ligne())).toMatch(/ouchez/);
    await cocher('K-02');
    await b.noter();
    expect(arrachees()).toEqual([P.rangsKiwi[1]]);
  });

  it('« arraché le rang 4 », sans culture : la zone, le rang, « Valider »', async () => {
    await ouvrir('arraché le rang 4', [{ type: 'arracher', rangs: [4], temps: 'passe' }]);
    vide();
    await choisirZone('Verger');
    await cocher('K-04');
    expect(texte(b.ligne())).toMatch(/Kiwi/);
    await b.noter();
    expect(arrachees()).toEqual([P.rangsKiwi[3]]);
  });

  it('« arraché la planche 2 » : une série se touche aussi, quelle que soit la réponse', async () => {
    for (const modele of [{ type: 'arracher', planches: ['2'], temps: 'passe' }, F({ planches: ['2'] })]) {
      await ouvrir('arraché la planche 2', [modele]);
      vide();
      await choisirZone('E1');
      await cocher('P2');
      await b.noter();
      expect(notes()).toEqual([[H.series.tomates, [D.planches[1]], JOUR]]);
    }
  });

  it('« on a tout arraché » : deux cultures touchées dans la même fiche', async () => {
    await ouvrir('on a tout arraché', [F({})]);
    vide();
    await choisirZone('E1');
    await cocher('P1');
    await cocher('P3');
    await b.noter();
    expect(notes()).toEqual([[H.series.tomates, [D.planches[0]], JOUR], [H.series.radis, [D.planches[2]], JOUR]]);
  });

  it('une culture dite et oubliée par l’assistant : sa fiche s’ouvre, vide', async () => {
    await ouvrir('arraché les kiwis et le rang 1 d’asperges', [{ type: 'arracher', espece: 'kiwis', temps: 'passe' }]);
    expect(b.lignes()).toHaveLength(2);
    expect(cases(1).some((c) => c.checked)).toBe(false);
    await cocher('A-01', 1);
    await b.noter();
    expect(arrachees()).toHaveLength(5);
  });

  it('une culture inventée : sa fiche est vide ; « Retirer » suffit', async () => {
    await ouvrir('arraché le rang 2 de kiwis', [{ type: 'arracher', espece: 'kiwis', rangs: [2], temps: 'passe' }, { type: 'arracher', espece: 'asperges', temps: 'passe' }]);
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Retirer', b.ligne(1)));
    await b.noter();
    expect(arrachees()).toEqual([P.rangsKiwi[1]]);
  });

  it('« Tout » : un tap coche tous les rangs, et l’annonce les compte', async () => {
    await ouvrir('arraché des asperges', [{ type: 'arracher', espece: 'asperges', temps: 'passe' }]);
    vide();
    await toucher(bouton('Tout : 8 rangs', b.ligne()));
    expect(cases().every((c) => c.checked)).toBe(true);
    expect(texte(b.ligne())).toMatch(/Toute la plantation : 8 rangs\./);
    expect([...b.ligne().querySelectorAll('button')].some((x) => texte(x).startsWith('Tout :'))).toBe(false);
    await b.noter();
    expect(arrachees()).toHaveLength(8);
  });

  it('« … et mis du soufre », oublié par l’assistant : un rang touché ne suffit pas, il faut avoir relu', async () => {
    await ouvrir('arraché un rang de kiwis et mis du soufre', [{ type: 'arracher', espece: 'kiwis', temps: 'passe' }]);
    await cocher('K-02');
    expect(b.bloque()).toBe(true);
    expect(texte(b.un('a-verifier'))).toMatch(/soufre/);
    await toucher(bouton('J’ai relu, rien d’autre à noter', b.conteneur));
    expect(b.bloque()).toBe(false);
  });

  it('« on dessouchera les kiwis », rendu au passé : touché, il faut encore dire « C’est fait »', async () => {
    await ouvrir('on dessouchera les kiwis', [{ type: 'arracher', espece: 'kiwis', temps: 'passe' }]);
    vide();
    await cocher('K-01');
    expect(b.bloque()).toBe(true);
    await toucher(bouton('C’est fait', b.ligne()));
    expect(b.bloque(), texte(b.conteneur)).toBe(false);
  });
});
