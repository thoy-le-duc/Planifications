/** T195, relecture — une saisie de stock de produits refusée par le serveur se reconnaît (résumé du serveur, T10k). */
import { describe, expect, it } from 'vitest';
import type { RefusSynchro, ResumeSaisie } from '@planif/sync';
import { refusLisible } from './Refus.tsx';

const MAINTENANT = new Date('2026-10-02T08:00:00Z');
const refus = (saisie: ResumeSaisie | null, motif = 'ecriture_invalide'): RefusSynchro => ({
  id: 'r', nomTable: 'mouvement_produit_phyto', ligneId: 'l', operation: 'PUT', motif, message: 'm', creeLe: '2026-10-01T08:00:00Z',
  ...(saisie === null ? {} : { saisie }),
});
const saisie = (type: string, quantite: number | null): ResumeSaisie => ({ type, culture: 'Soufre mouillable', date: '2026-09-28', quantite, unite: 'L' });

describe('T195 : refus d’un mouvement de produit', () => {
  it.each([
    ['achat', 5, 'Achat de Soufre mouillable', '5 L'],
    ['inventaire', 4.5, 'Comptage de Soufre mouillable', '4,5 L'],
    ['perte', -0.0005, 'Perte de Soufre mouillable', '0,0005 L'],
  ])('%s', (type, quantite, titre, dit) => {
    const r = refusLisible(refus(saisie(type, quantite)), MAINTENANT);
    expect(r.titre).toBe(titre);
    expect(r.culture).toBeUndefined();
    expect(r.details?.replace(/\s/g, ' ')).toBe(`Saisie du 28 sept. · ${dit}`);
    expect(r.action).toContain('Produits phyto');
  });

  it('annulation : sans quantité ; sans résumé (serveur d’avant) : nommé quand même', () => {
    const r = refusLisible(refus(saisie('annulation', 0)), MAINTENANT);
    expect(r.titre).toBe('Annulation au stock de Soufre mouillable');
    expect(r.details).toBe('Saisie du 28 sept.');
    expect(refusLisible(refus(null), MAINTENANT).titre).toBe('Stock de produits phyto');
    expect(refusLisible(refus(null, 'ajout_seul'), MAINTENANT).action).toContain('Historique');
  });
});
