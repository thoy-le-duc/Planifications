// @vitest-environment happy-dom
/** T168 — la récolte attendue se lit pendant la saisie d'une série, et change avec elle. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormulaireSerie } from './FormulaireSerie.tsx';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, PARAMETRES } from './test/ferme-serie.ts';
import { aChamp, attendre, AUJOURDHUI, champ, creerBanc, dialogueOuEchec, MAINTENANT, remplir, texte, toucher, type Banc } from './test/outils.ts';

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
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

/** Les itinéraires de la batavia portent ce rendement, à la ferme ou de la bibliothèque. */
async function regler(rendementAttendu: unknown, deLaFerme = true): Promise<void> {
  for (const cle of ['bataviaPrintemps', 'bataviaEte'] as const) {
    await b.base.execute('UPDATE itineraire SET parametres = ?, ferme_id = ? WHERE id = ?', [JSON.stringify({ ...PARAMETRES[cle], rendementAttendu }), deLaFerme ? FERME : null, ITINERAIRE[cle]]);
  }
}

const formulaire = (): HTMLElement => dialogueOuEchec('Nouvelle série');
const ligne = (): string => texte(formulaire().querySelector('[data-testid="recolte-attendue"]'));

async function ouvrirBatavia(): Promise<void> {
  await act(async () => {
    racine.render(<FormulaireSerie porte={b.porte} fermeId={FERME} depart={{ sorte: 'creation', emplacementId: EMPLACEMENT.t2p01, semaine: '2027-W14' }} surFermer={() => undefined} aujourdhui={() => AUJOURDHUI} maintenant={() => MAINTENANT} />);
    await Promise.resolve();
  });
  await attendre(() => document.querySelector('[role="dialog"]') !== null && aChamp('Culture', formulaire()), 'formulaire prêt');
  await remplir(champ('Culture', formulaire()), 'bat');
  const choix = () => [...formulaire().querySelectorAll<HTMLElement>('[data-testid="choix-culture"]')].find((c) => c.dataset.espece === ESPECE.batavia);
  await attendre(() => choix() !== undefined, 'batavia proposée');
  const c = choix();
  if (c !== undefined) await toucher(c);
}

const attendreLigne = async (motif: RegExp): Promise<void> => {
  await attendre(() => motif.test(ligne()), `ligne ${String(motif)} (lue : ${ligne()})`);
};

describe('T168 : récolte attendue dans le formulaire de série', () => {
  it('3 kg/m sur 30 m : environ 90 kg ; 50 m : environ 150 kg', async () => {
    await regler({ par: 'metre', quantite: 3, unite: 'kg' });
    await ouvrirBatavia();
    await attendreLigne(/Récolte attendue : environ 90 kg/);
    await remplir(champ('Longueur T2-P01', formulaire()), '50');
    await attendreLigne(/Récolte attendue : environ 150 kg/);
    expect(ligne()).not.toContain('à ajuster chez toi');
  });

  it('par plant : 0,6 kg × 300 plants (30 m, 3 rangs, 30 cm) : environ 180 kg', async () => {
    await regler({ par: 'plant', quantite: 0.6, unite: 'kg' });
    await ouvrirBatavia();
    await attendreLigne(/environ 180 kg/);
  });

  it('rendement inconnu : « rendement à renseigner », jamais zéro', async () => {
    await ouvrirBatavia();
    await attendreLigne(/rendement à renseigner/);
    expect(ligne()).not.toMatch(/\d/);
  });

  it('itinéraire de la bibliothèque : ordre de grandeur, à ajuster chez toi', async () => {
    await regler({ par: 'metre', quantite: 3, unite: 'kg' }, false);
    await ouvrirBatavia();
    await attendreLigne(/environ 90 kg.*à ajuster chez toi/);
  });
});

describe('T168 : par plant, sans planche choisie', () => {
  it('le rendement par plant se lit, puis le total dès que les plants sont dits', async () => {
    await regler({ par: 'plant', quantite: 0.6, unite: 'kg' });
    await ouvrirBatavia();
    const retirer = formulaire().querySelector<HTMLElement>('[aria-label="Retirer T2-P01"]');
    if (retirer !== null) await toucher(retirer);
    await attendreLigne(/environ 0,6 kg par plant/);
    await remplir(champ('Nombre de plants', formulaire()), '60');
    await attendreLigne(/environ 36 kg/);
  });
});
