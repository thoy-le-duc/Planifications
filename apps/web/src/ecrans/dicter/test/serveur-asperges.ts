/** T142 — la ferme de ./ferme-asperges.ts telle que le serveur la lit pour la dictée : de quoi appeler le vrai `verifierProposition`. */
import type { FermeDictee } from '@planif/core/dictee';
import { A, codeRang } from './ferme-asperges.ts';

export const fermeDicteeAsperges = (): FermeDictee => ({
  zones: [{ id: A.zone, nom: 'Asperges' }],
  emplacements: A.rangs.map((id, i) => ({ id, zoneId: A.zone, code: codeRang(i), rang: true, surPlan: { x: 85.75 + 1.5 * i, y: 100, capDeg: 0 }, occupee: false })),
  especes: [{ id: A.asperge, nom: 'Asperge', perenne: true }],
  varietes: [],
  itineraires: [],
});
