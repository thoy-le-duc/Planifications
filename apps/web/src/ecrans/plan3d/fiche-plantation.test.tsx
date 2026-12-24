// @vitest-environment happy-dom
/** T142 (règle 7) — la fiche de planche de la 3D : « Asperge, plantée en 2019 », et la saisie d'une culture pérenne depuis elle. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, texte, toucher, type Banc } from '../serie/test/outils.ts';
import { FichePlanche } from './FichePlanche.tsx';

let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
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

async function lirePlan(): Promise<Plan> {
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  return chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
}
async function rendre(plan: Plan, plancheId: string): Promise<void> {
  await act(async () => {
    racine.render(<FichePlanche porte={b.porte} plan={plan} plancheId={plancheId} semaine={10} occupationId={null} surFermer={() => undefined} />);
    await Promise.resolve();
  });
}
const planter = async (plantation: { datePlantation: string; precisionDate: 'annee' | 'jour' }, id: string) => {
  const { ordres } = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: null, emplacements: [{ id, longueurM: 30 }], ...(plantation as { datePlantation: never; precisionDate: 'annee' }) });
  await b.porte.ecrireEnsemble(ordres);
};

describe('T142 : la fiche d’une planche plantée', () => {
  it('année seule : « Asperge, plantée en 2019 », jamais un 1er janvier', async () => {
    await planter({ datePlantation: '2019-01-01', precisionDate: 'annee' }, A.rangs[0] ?? '');
    await rendre(await lirePlan(), A.rangs[0] ?? '');
    const culture = texte(conteneur.querySelector('[data-testid="fiche-culture"]'));
    expect(culture).toContain('Asperge, plantée en 2019');
    expect(culture).not.toMatch(/janv|S01|01\/01/);
  });
  it('date complète : « plantée le 15/03/2020 »', async () => {
    await planter({ datePlantation: '2020-03-15', precisionDate: 'jour' }, A.rangs[1] ?? '');
    await rendre(await lirePlan(), A.rangs[1] ?? '');
    expect(texte(conteneur.querySelector('[data-testid="fiche-culture"]'))).toContain('Asperge, plantée le 15/03/2020');
  });
  it('« Culture pérenne » ouvre la saisie sur cette planche', async () => {
    await rendre(await lirePlan(), A.rangs[2] ?? '');
    await toucher(bouton('Culture pérenne', conteneur));
    await attendre(() => document.querySelector('[data-testid="planches-retenues"]') !== null, 'saisie ouverte');
    expect(texte(document.querySelector('[data-testid="planches-retenues"]'))).toContain('A-03');
  });
});
