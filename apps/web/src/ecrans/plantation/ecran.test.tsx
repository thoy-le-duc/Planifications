// @vitest-environment happy-dom
/**
 * T142 — saisir une plantation pérenne sans la voix (règles 1, 2, 4 et 5) : mêmes lignes que la dictée
 * (`preparerPlantation`), rien d'écrit avant « Enregistrer », annulable. Ferme : ../dicter/test/ferme-asperges.ts.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges, codeRang, codeSud } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranPlantation } from './EcranPlantation.tsx';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;
let ferme = 0;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  b.remiseAZero();
  ferme = 0;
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

async function ouvrir(emplacementId?: string): Promise<void> {
  await act(async () => {
    racine.render(<EcranPlantation porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} emplacementId={emplacementId} surFermer={() => (ferme += 1)} />);
    await Promise.resolve();
  });
  await attendre(() => champ('Culture') !== null, 'formulaire lu');
}
function champ(nom: string): HTMLInputElement | HTMLSelectElement | null {
  const e = [...conteneur.querySelectorAll('label')].find((l) => texte(l) === nom);
  return e === undefined ? null : (conteneur.querySelector<HTMLInputElement | HTMLSelectElement>(`[id="${e.htmlFor}"]`) ?? e.querySelector('input'));
}
async function remplir(nom: string, valeur: string): Promise<void> {
  const c = champ(nom);
  if (c === null) throw new Error(`pas de champ « ${nom} »`);
  const proto = c instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(c, valeur);
    c.dispatchEvent(new Event(c instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
const retenues = () => [...new Set(texte(conteneur.querySelector('[data-testid="planches-retenues"]')).match(/[AS]-\d\d/g) ?? [])].sort();
const rangs = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => codeRang(de - 1 + i));
const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? ORDER BY date_plantation', [A.asperge]);
const occupations = (p: Ligne | undefined) => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE plantation_id = ?', [p?.id ?? '']);
const planches = (p: Ligne | undefined) => occupations(p).map((o) => String(o.emplacement_id)).sort();

async function treizeADroite(): Promise<void> {
  await remplir('Culture', A.asperge);
  await remplir('Année de plantation', '2019');
  await remplir('Zone', A.zone);
  await toucher(bouton('À droite', conteneur));
  await remplir('Combien de planches', '13');
}

describe('T142 : saisir une plantation à l’écran', () => {
  it('les 13 à droite en 2019 : noms en clair, rien d’écrit avant « Enregistrer » ; puis les lignes de la dictée, et « Annuler »', async () => {
    await ouvrir();
    await treizeADroite();
    expect(retenues()).toEqual(rangs(8, 20));
    expect(texte(conteneur)).toContain('plantée en 2019');
    expect(b.transactions()).toBe(0);
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'plantation écrite');
    expect(b.transactions()).toBe(1);
    const [p] = plantations();
    expect([p?.ferme_id, p?.date_plantation, p?.precision_date, p?.nombre_plants, p?.variete_id]).toEqual([FERME, '2019-01-01', 'annee', null, null]);
    expect(planches(p)).toEqual([...A.rangs.slice(7)].sort());
    for (const o of occupations(p)) expect([o.serie_id, o.longueur_m, o.prevu_du, o.prevu_au, o.reel_du, o.reel_au]).toEqual([null, 30, '2019-01-01', '9999-12-31', '2019-01-01', null]);
    expect(texte(conteneur)).not.toMatch(/01\/01|1er janvier/);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => plantations().every((x) => x.supprime_le !== null), 'annulée');
    expect(occupations(p).every((o) => o.supprime_le !== null)).toBe(true);
  });

  it('puis « Le reste » en 2022, avec un nombre de plants : 1 à 7', async () => {
    await ouvrir();
    await treizeADroite();
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'première plantation');
    await toucher(bouton('Planter autre chose', conteneur));
    await remplir('Culture', A.asperge);
    await remplir('Année de plantation', '2022');
    await remplir('Zone', A.zone);
    await toucher(bouton('Le reste', conteneur));
    await remplir('Nombre de plants (facultatif)', '700');
    expect(retenues()).toEqual(rangs(1, 7));
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 2, 'seconde plantation');
    expect(plantations()[1]?.nombre_plants).toBe(700);
    expect(planches(plantations()[1])).toEqual([...A.rangs.slice(0, 7)].sort());
  });

  it('« Inverser droite et gauche » : 1 à 13', async () => {
    await ouvrir();
    await treizeADroite();
    await toucher(bouton('Inverser droite et gauche', conteneur));
    expect(retenues()).toEqual(rangs(1, 13));
  });

  it('rangs est-ouest : la question d’abord, « Enregistrer » bloqué', async () => {
    await ouvrir();
    await remplir('Culture', A.asperge);
    await remplir('Année de plantation', '2019');
    await remplir('Zone', A.sud);
    await toucher(bouton('À droite', conteneur));
    await remplir('Combien de planches', '1');
    expect(retenues()).toEqual([]);
    expect(desactive(bouton('Enregistrer', conteneur))).toBe(true);
    await toucher(bouton('Droite = nord', conteneur));
    expect(retenues()).toEqual([codeSud(3)]);
    expect(desactive(bouton('Enregistrer', conteneur))).toBe(false);
  });

  it('depuis la fiche d’une planche : elle seule est cochée ; un jour exact reste un jour', async () => {
    await ouvrir(A.rangs[4]);
    expect(retenues()).toEqual([codeRang(4)]);
    await remplir('Culture', A.asperge);
    await remplir('Ou le jour exact, si vous le savez', '2020-03-15');
    expect(texte(conteneur)).toContain('plantée le 15/03/2020');
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'écrite');
    expect([plantations()[0]?.date_plantation, plantations()[0]?.precision_date]).toEqual(['2020-03-15', 'jour']);
    expect(planches(plantations()[0])).toEqual([A.rangs[4]]);
  });

  it('planche déjà plantée : le conflit est dit avant d’enregistrer ; trop peu de planches et année à venir : bloqué', async () => {
    await ouvrir();
    await treizeADroite();
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'première');
    await toucher(bouton('Planter autre chose', conteneur));
    await treizeADroite();
    expect(texte(conteneur.querySelector('[data-testid="conflits-plantation"]'))).toMatch(/A-20.*Asperge/);
    await remplir('Combien de planches', '21');
    expect(desactive(bouton('Enregistrer', conteneur))).toBe(true);
    await remplir('Combien de planches', '2');
    expect(desactive(bouton('Enregistrer', conteneur))).toBe(false);
    await remplir('Année de plantation', '2027');
    expect(desactive(bouton('Enregistrer', conteneur))).toBe(true);
  });

  it('l’asperge de la bibliothèque commune ne double pas celle de la ferme ; les annuelles ne sont pas proposées', async () => {
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte, cree_le, modifie_le) VALUES (?, NULL, ?, ?, ?, 1, ?, ?, ?)', ['0192f0c1-0142-7000-8000-0000000000ff', FAMILLE.valerianacees, 'asperge', 'legume', 'kg', CREE_LE, CREE_LE]);
    });
    await ouvrir();
    const noms = [...(champ('Culture')?.querySelectorAll('option') ?? [])].map((o) => texte(o));
    expect(noms.filter((n) => /asperge/i.test(n))).toEqual(['Asperge']);
    expect(noms.join(' ')).not.toMatch(/Batavia|Mâche/);
  });

  it('année seule : une série finie dans l’année ne fait pas de conflit ; au jour près, si', async () => {
    await b.base.writeTransaction(async (tx) => {
      const [serie] = await tx.getAll<{ id: string }>('SELECT id FROM serie WHERE ferme_id = ? LIMIT 1', [FERME]);
      await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)', ['0192f0c1-0142-7000-8000-0000000000fe', FERME, A.rangs[4] ?? '', serie?.id ?? '', '2021-10-01', '2022-03-10', CREE_LE, CREE_LE]);
    });
    await ouvrir(A.rangs[4]);
    await remplir('Culture', A.asperge);
    await remplir('Année de plantation', '2022');
    expect(conteneur.querySelector('[data-testid="conflits-plantation"]')).toBeNull();
    await remplir('Ou le jour exact, si vous le savez', '2022-03-01');
    expect(texte(conteneur.querySelector('[data-testid="conflits-plantation"]'))).toContain('A-05');
  });

  it('« Fermer » ferme sans rien écrire', async () => {
    await ouvrir();
    await toucher(bouton('Fermer', conteneur));
    expect(ferme).toBe(1);
    expect(b.transactions()).toBe(0);
  });
});
