// @vitest-environment happy-dom
/** T168 — le détail d'une culture, dans Planches, montre le récolté sur le prévu ; la liste de la saison aussi. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EcranRecoltes } from '../ferme/recoltes/EcranRecoltes.tsx';
import { FERME, PARAMETRES, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import { attendre, creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { EcranPlan } from './EcranPlan.tsx';
import RecolteSerie from './RecolteSerie.tsx';

const JOUR = '2027-06-20';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await b.base.execute('UPDATE serie SET parametres = ? WHERE id = ?', [JSON.stringify({ ...PARAMETRES.bataviaPrintemps, rendementAttendu: { par: 'metre', quantite: 3, unite: 'kg' } }), SERIE_LAITUE]);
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

describe('T168 : à l’écran', () => {
  it('détail d’une série : récolte attendue', async () => {
    await act(async () => {
      racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} />);
      await Promise.resolve();
    });
    const barre = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="barre"]')].find((x) => texte(x).includes('Batavia'));
    await attendre(() => barre() !== undefined, 'barre de la batavia');
    act(() => {
      barre()?.click();
    });
    await attendre(() => texte(conteneur.querySelector('[data-testid="recolte-serie"]')).includes('rien de noté sur environ 90 kg'), 'récolté sur prévu dans le détail');
  });

  it('liste de la saison : par culture', async () => {
    await act(async () => {
      racine.render(<EcranRecoltes porte={b.porte} fermeId={FERME} aujourdhui={JOUR} surFermer={() => undefined} />);
      await Promise.resolve();
    });
    await attendre(() => texte(conteneur).includes('rien de noté sur environ 90 kg'), 'liste de la saison 2027');
    expect(texte(conteneur)).toContain('Batavia');
  });
});

describe('T168 : la proposition à l’écran', () => {
  const preparer = async () => {
    await b.base.execute(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, source, serie_id, emplacement_ids, detail) VALUES ('0192f0c1-1680-7000-8000-000000000001', ?, 'recolte', '2027-06-01', '2027-06-01T08:00:00.000Z', 'tactile', ?, '[]', '{"quantite":117,"unite":"kg"}')`,
      [FERME, SERIE_LAITUE],
    );
    await b.base.execute('UPDATE itineraire SET parametres = (SELECT parametres FROM serie WHERE id = ?) WHERE id = (SELECT itineraire_id FROM serie WHERE id = ?)', [SERIE_LAITUE, SERIE_LAITUE]);
  };
  const lu = () => b.base.lireDirect<{ parametres: string }>('SELECT parametres FROM itineraire WHERE id = (SELECT itineraire_id FROM serie WHERE id = ?)', [SERIE_LAITUE])[0]?.parametres ?? '';
  const bouton = (t: string) => [...conteneur.querySelectorAll('button')].find((x) => x.textContent.trim() === t);
  const toucher = (e: HTMLElement | undefined) => {
    if (e === undefined) throw new Error('rien à toucher');
    act(() => {
      e.click();
    });
  };

  it('« Garder » n’écrit qu’après le tap ; « Annuler » reste offert après la fermeture de la fiche', async () => {
    await preparer();
    await act(async () => {
      racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => '2027-07-01'} />);
      await Promise.resolve();
    });
    const barre = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="barre"]')].find((x) => texte(x).includes('Batavia'));
    await attendre(() => barre() !== undefined, 'barre');
    toucher(barre());
    await attendre(() => texte(conteneur).includes('Garder 3,9 kg/m pour l’an prochain ?'), 'proposition');
    expect(lu()).toContain('"quantite":3,');
    toucher(bouton('Garder'));
    await attendre(() => lu().includes('"quantite":3.9'), 'écrit après accord');
    const bandeau = () => conteneur.querySelector<HTMLElement>('[data-testid="saisie-annulable"]');
    await attendre(() => bandeau() !== null, 'bandeau');
    expect(conteneur.querySelector('[role="dialog"]'), 'la fiche est fermée').toBeNull();
    toucher(bouton('Annuler'));
    await attendre(() => lu().includes('"quantite":3,'), 'annulé');
  });

  it('série plus au plan (ou lecture seule) : pas de « Garder »', async () => {
    await preparer();
    await act(async () => {
      racine.render(<RecolteSerie porte={b.porte} fermeId={FERME} serieId={SERIE_LAITUE} aujourdhui="2027-07-01" surGarde={null} />);
      await Promise.resolve();
    });
    await attendre(() => texte(conteneur).includes('117 kg'), 'récolte lue');
    await new Promise((f) => setTimeout(f, 50));
    expect(bouton('Garder')).toBeUndefined();
  });
});
