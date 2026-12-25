// @vitest-environment happy-dom
/** Tests d'acceptation T143b (coupe C) — les propositions de l'agent dans l'appli. Contrat : packages/core/src/outils/test/contrat-saisies.ts. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROPOSITION_VALIDE_JOURS } from '../../../../../packages/core/src/outils/test/contrat-saisies.ts';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, texte, toucher } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { ajouterLigne, bancSaisies, ecrits, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const PID = '0192f0c1-1430-7000-8000-0000000009c1';
const eau = { type: 'irriguer', vanne: '12', duree: 20 };
async function proposer(p: Record<string, string | null> = {}): Promise<void> {
  await ajouterLigne(b, 'proposition', { id: PID, ferme_id: FERME, source: 'agent', auteur_id: UTILISATEUR, statut: 'en_attente', decide_le: null, changements: JSON.stringify([eau]), cree_le: '2026-09-30T07:00:00.000Z', ...p });
  b.b.remiseAZero();
  await b.monter();
}
const statut = () => b.b.base.lireDirect<{ statut: string; decide_le: string | null }>('SELECT statut, decide_le FROM proposition WHERE id = ?', [PID])[0];
const relire = async () => {
  await attendre(() => b.un('proposition-agent') !== null, 'proposition de l’agent affichée');
  await toucher(bouton('Relire', b.un('proposition-agent') ?? b.conteneur));
  await attendre(() => b.lignes().length === 1, `lignes (${texte(b.un('message-dictee'))})`);
};

describe('T143b : propositions de l’agent', () => {
  it('montrée sur le même écran, rien d’écrit avant « Valider » ; validée une seule fois', async () => {
    await proposer();
    await relire();
    expect(b.ligne().dataset.type).toBe('irriguer');
    expect([b.evenements(), statut()?.statut, b.demandes]).toEqual([[], 'en_attente', []]);
    await b.noter();
    expect(ecrits(b).map((e) => [e.type, e.detail])).toEqual([['irrigation', { secteurIrrigationId: S.v12, dureeMinutes: 20 }]]);
    expect(statut()?.statut).toBe('validee');
    expect(statut()?.decide_le).not.toBeNull();
    expect(b.b.transactions(), 'écriture et décision ensemble').toBe(1);
    await b.monter();
    expect(b.un('proposition-agent')).toBeNull();
  });

  it('« Rejeter » : rien d’écrit, statut rejeté', async () => {
    await proposer();
    await attendre(() => b.un('proposition-agent') !== null, 'proposition');
    await toucher(bouton('Rejeter', b.un('proposition-agent') ?? b.conteneur));
    await attendre(() => statut()?.statut === 'rejetee', 'rejet');
    expect(b.evenements()).toEqual([]);
  });

  it(`plus de ${String(PROPOSITION_VALIDE_JOURS)} jours : expirée, pas de « Relire »`, async () => {
    await proposer({ cree_le: '2026-09-20T07:00:00.000Z' });
    await attendre(() => b.un('proposition-expiree') !== null, 'proposition expirée');
    expect(b.conteneur.textContent).not.toContain('Relire');
  });

  it('déjà traitée (ailleurs) entre l’affichage et « Valider » : rien d’écrit', async () => {
    await proposer();
    await relire();
    await b.b.base.execute(`UPDATE proposition SET statut = 'validee', decide_le = '2026-09-30T07:30:00.000Z' WHERE id = ?`, [PID]);
    await toucher(b.valider());
    await attendre(() => b.un('message-dictee') !== null, 'message');
    expect(b.evenements()).toEqual([]);
  });

  it('déjà traitée ou d’une autre ferme : jamais montrée', async () => {
    await proposer({ statut: 'validee', decide_le: '2026-09-30T07:30:00.000Z' });
    await ajouterLigne(b, 'proposition', { id: '0192f0c1-1430-7000-8000-0000000009c2', ferme_id: S.autreFerme, source: 'agent', auteur_id: UTILISATEUR, statut: 'en_attente', changements: JSON.stringify([eau]) });
    await ajouterLigne(b, 'proposition', { id: '0192f0c1-1430-7000-8000-0000000009c3', ferme_id: FERME, source: 'agent', auteur_id: UTILISATEUR, statut: 'en_attente', changements: JSON.stringify([eau]), cree_le: '2026-09-30T07:00:00.000Z' });
    await b.monter();
    await attendre(() => b.un('proposition-agent') !== null, 'la seule en attente');
    expect(b.conteneur.querySelectorAll('[data-testid="proposition-agent"]')).toHaveLength(1);
  });

  it('changements illisibles : dit, rien de validable, l’écran tient', async () => {
    await proposer({ changements: JSON.stringify([{ type: 'vider', fermeId: S.autreFerme }]) });
    await attendre(() => b.un('proposition-agent') !== null, 'proposition');
    await toucher(bouton('Relire', b.un('proposition-agent') ?? b.conteneur));
    await attendre(() => b.un('message-dictee') !== null, 'message');
    expect(b.lignes()).toHaveLength(0);
  });
});
