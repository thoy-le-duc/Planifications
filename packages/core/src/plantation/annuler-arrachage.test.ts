/**
 * T154 (relecture critique) — défaire ou dater autrement un arrachage bien après coup, retrouver l'autre partie
 * d'une plantation séparée, et ne jamais planter après une campagne ou une récolte. Pur.
 *   memeOrigine(a, b) : deux parties d'une même saisie, encore identiques (espèce, variété, date, précision). Leurs
 *     occupations gardent l'identifiant reçu avec la plantation d'origine (UUID v7, horodaté) : c'est le lien.
 *   annulerArrachage(partie, origineId | null) ; corrigerDateArrachage(partie, date).
 *   corrigerPlantation({ …, campagnes?, recoltes? }) : 'apres_campagne' (annee), 'apres_recolte' (le).
 */
import { describe, expect, it } from 'vitest';
import { creerGenerateurId } from '../domaine/index.ts';
import { annulerArrachage, arracherPlantation, corrigerDateArrachage, corrigerPlantation, memeOrigine, preparerPlantation } from './index.ts';

const generateur = (instant: number) => {
  const nouvel = creerGenerateurId({ horloge: () => instant, aleatoire: (n) => Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256)) });
  return () => nouvel<'Plantation'>() as string;
};
const T = Date.parse('2026-03-01T08:00:00Z');
type L = Readonly<Record<string, unknown>>;
function planter(instant: number, date = '2019-01-01'): { plantation: L; occupations: readonly L[] } {
  return preparerPlantation({ fermeId: 'f', especeId: 'e', varieteId: null, nombrePlants: null, datePlantation: date, precisionDate: 'annee', emplacements: ['r1', 'r2', 'r3'].map((id) => ({ id, longueurM: 30 })) }, generateur(instant));
}
function separer(p: ReturnType<typeof planter>, instant = T + 86_400_000) {
  const r = arracherPlantation({ ...p, date: '2026-10-15', emplacementIds: ['r1'] }, generateur(instant));
  if (!r.ok || r.nouvelle === null) throw new Error('pas séparée');
  const occ = p.occupations.map((o): L => ({ ...o, ...r.occupations.find((x) => x.id === o.id) }));
  return { origine: { plantation: p.plantation, occupations: occ.slice(1) }, arrachee: { plantation: r.nouvelle as L, occupations: occ.slice(0, 1) } };
}

describe('T154 : l’autre partie d’une plantation', () => {
  it('retrouvée après la séparation, dans les deux sens ; plus si l’une est corrigée', () => {
    const { origine, arrachee } = separer(planter(T));
    expect([memeOrigine(arrachee, origine), memeOrigine(origine, arrachee)]).toEqual([true, true]);
    expect(memeOrigine(arrachee, { ...origine, plantation: { ...origine.plantation, date_plantation: '2020-01-01' } })).toBe(false);
    expect(memeOrigine(arrachee, { ...origine, plantation: { ...origine.plantation, supprime_le: 'x' } })).toBe(false);
  });
  it('une autre plantation identique, saisie un autre jour, ou de l’autre ferme : jamais prise pour elle', () => {
    const { arrachee } = separer(planter(T));
    expect(memeOrigine(arrachee, planter(T + 3_600_000))).toBe(false);
    const { origine } = separer(planter(T));
    expect(memeOrigine(arrachee, { ...origine, plantation: { ...origine.plantation, ferme_id: 'autre' } })).toBe(false);
  });
});

describe('T154 : défaire ou redater un arrachage', () => {
  it('réunie à l’origine, ou rouverte seule', () => {
    const { origine, arrachee } = separer(planter(T));
    const id = arrachee.occupations[0]?.id;
    expect(annulerArrachage(arrachee, String(origine.plantation.id))).toEqual({ ok: true, occupations: [{ id, plantation_id: origine.plantation.id, reel_au: null }] });
    expect(annulerArrachage(arrachee, null)).toEqual({ ok: true, occupations: [{ id, plantation_id: arrachee.plantation.id, reel_au: null }] });
    expect(annulerArrachage(origine, null)).toEqual({ ok: false, erreur: 'pas_arrachee' });
  });
  it('autre date : la plantation et ses planches ; avant la plantation, impossible ou pas arrachée : refusé', () => {
    const { origine, arrachee } = separer(planter(T));
    expect(corrigerDateArrachage(arrachee, '2026-10-20')).toEqual({ ok: true, date_arrachage: '2026-10-20', occupations: [{ id: arrachee.occupations[0]?.id, reel_au: '2026-10-20' }] });
    expect(corrigerDateArrachage(arrachee, '2018-12-31')).toEqual({ ok: false, erreur: 'avant_plantation' });
    expect(corrigerDateArrachage(arrachee, '2026-02-30')).toEqual({ ok: false, erreur: 'date_invalide' });
    expect(corrigerDateArrachage(origine, '2026-10-20')).toEqual({ ok: false, erreur: 'pas_arrachee' });
  });
});

describe('T154 : corriger la date après une campagne ou une récolte', () => {
  const corriger = (date: string, suite: { campagnes?: readonly number[]; recoltes?: readonly string[] }, precisionDate: 'annee' | 'jour' = 'jour') => corrigerPlantation({ ...planter(T), ...suite }, { datePlantation: date, precisionDate });
  it('refusé, avec la raison', () => {
    expect(corriger('2023-01-01', { campagnes: [2024, 2022] }, 'annee')).toEqual({ ok: false, erreur: 'apres_campagne', annee: 2022 });
    expect(corriger('2022-05-02', { recoltes: ['2023-05-01', '2022-05-01'] })).toEqual({ ok: false, erreur: 'apres_recolte', le: '2022-05-01' });
  });
  it('la même année ou le même jour, et ce qui ne touche pas la date : accepté', () => {
    expect(corriger('2022-01-01', { campagnes: [2022] }, 'annee').ok).toBe(true);
    expect(corriger('2022-05-01', { recoltes: ['2022-05-01'] }).ok).toBe(true);
    expect(corrigerPlantation({ ...planter(T), campagnes: [2018] }, { nombrePlants: 5 }).ok).toBe(true);
  });
});
