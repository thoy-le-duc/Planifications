// @vitest-environment happy-dom
/**
 * T168 — le rendement attendu se règle dans l'itinéraire (par mètre ou par plant ; kg, botte, pièce,
 * barquette). La bibliothèque : ordres de grandeur, « à ajuster chez toi ». Les séries gardent le leur.
 */
import { describe, expect, it } from 'vitest';
import { parametresDe, saisieDepuis } from './calculs.ts';
import { ITINERAIRE, NOMS_ITINERAIRES, PARAMETRES } from './test/ferme-itineraires.ts';
import { formulaire, harnais, ouvrirFormulaire } from './test/harnais.ts';
import { attendre, bouton, champ, liste, remplir, texte, toucher } from './test/outils.ts';

const base = PARAMETRES.bataviaFerme;
const saisie = (p: Readonly<Record<string, unknown>> = base) => saisieDepuis(p, 'Batavia', 'x');
const ecrit = (s: ReturnType<typeof saisie>, p: Readonly<Record<string, unknown>> = base) => {
  const r = parametresDe(p, s);
  if (!r.ok) throw new Error(r.message);
  return r.valeur;
};

describe('T168 : saisie du rendement', () => {
  it('3,5 kg par mètre ; vide : aucun rendement', () => {
    expect(ecrit({ ...saisie(), rendement: '3,5' }).rendementAttendu).toEqual({ par: 'metre', quantite: 3.5, unite: 'kg' });
    expect(ecrit(saisie()).rendementAttendu).toBeNull();
  });
  it('par plant, en bottes, relu tel quel', () => {
    const p = { ...base, rendementAttendu: { par: 'plant', quantite: 2, unite: 'botte' } };
    expect(saisie(p)).toMatchObject({ rendement: '2', rendementPar: 'plant', rendementUnite: 'botte' });
    expect(ecrit(saisie(p), p).rendementAttendu).toEqual(p.rendementAttendu);
  });
  it('illisible : refusé, jamais zéro', () => {
    for (const rendement of ['0', 'abc', '-2']) expect(parametresDe(base, { ...saisie(), rendement }).ok, rendement).toBe(false);
  });
  it('pérenne : le rendement par plant et par an se règle dans ses paramètres de pérenne', () => {
    const perenne = { anneesAvantPremiereRecolte: 2, periodeRecolteAnnuelle: { semaineDebut: 15, semaineFin: 25 }, rendementParPlantParAn: { par: 'plant', quantite: 1.5, unite: 'kg' } };
    const p = { ...base, perenne };
    expect(saisie(p)).toMatchObject({ rendement: '1,5', rendementPar: 'plant' });
    const e = ecrit({ ...saisie(p), rendement: '2' }, p);
    expect(e.perenne).toEqual({ ...perenne, rendementParPlantParAn: { par: 'plant', quantite: 2, unite: 'kg' } });
    expect(e.rendementAttendu).toBeNull();
  });
});

const h = harnais();

describe('T168 : écran des itinéraires', () => {
  it('régler le rendement d’un itinéraire de la ferme ; les séries gardent le leur avec « Itinéraire seul »', async () => {
    await h.ouvrir();
    await ouvrirFormulaire(ITINERAIRE.bataviaFerme, `Modifier ${NOMS_ITINERAIRES.bataviaFerme}`);
    const avant = h.banc().base.lireDirect<{ parametres: string }>('SELECT parametres FROM serie ORDER BY id');
    await remplir(champ('Rendement attendu', formulaire()), '3');
    await remplir(liste('Unité de récolte', formulaire()), 'botte');
    await toucher(bouton('Enregistrer', formulaire()));
    await attendre(() => document.querySelector('[data-testid="confirmation-series"]') !== null, 'question sur les séries à venir');
    await toucher(bouton('Itinéraire seul'));
    const lu = () => h.banc().base.lireDirect<{ parametres: string }>('SELECT parametres FROM itineraire WHERE id = ?', [ITINERAIRE.bataviaFerme])[0]?.parametres ?? '';
    await attendre(() => lu().includes('"botte"'), 'rendement écrit');
    expect((JSON.parse(lu()) as { rendementAttendu: unknown }).rendementAttendu).toEqual({ par: 'metre', quantite: 3, unite: 'botte' });
    expect(h.banc().base.lireDirect('SELECT parametres FROM serie ORDER BY id')).toEqual(avant);
  });

  it('bibliothèque : lecture seule, et l’écran dit « à ajuster chez toi »', async () => {
    h.banc().base.recevoir('UPDATE itineraire SET parametres = ? WHERE id = ?', [JSON.stringify({ ...PARAMETRES.batavia, rendementAttendu: { par: 'metre', quantite: 3, unite: 'kg' } }), ITINERAIRE.batavia]);
    await h.ouvrir();
    await ouvrirFormulaire(ITINERAIRE.batavia, `Voir ${NOMS_ITINERAIRES.batavia}`);
    expect(champ('Rendement attendu', formulaire()).value).toBe('3');
    expect(champ('Rendement attendu', formulaire()).disabled).toBe(true);
    expect(texte(formulaire().querySelector('[data-testid="aide-rendement"]'))).toMatch(/ordre de grandeur.*à ajuster chez toi/i);
  });
});
