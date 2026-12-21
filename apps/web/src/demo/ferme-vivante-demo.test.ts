import { describe, expect, it } from 'vitest';
import { ajouterFermeVivante } from './ferme-vivante-demo.ts';
import { lignesDeLaDemo } from './remplir.ts';

const MAINTENANT = new Date('2026-12-21T09:00:00.000Z');

describe('T103 : la démo vit', () => {
  const tables = lignesDeLaDemo('2026-12-21', MAINTENANT);
  const evenements = tables.get('evenement') ?? [];
  const detail = (l: { readonly detail?: unknown }): Record<string, unknown> => JSON.parse(String(l.detail)) as Record<string, unknown>;

  it('chauffage en marche dans la serre à chapelles et voile tiré dans le tunnel 1', () => {
    const zones = new Map((tables.get('zone') ?? []).map((z) => [String(z.nom), String(z.id)]));
    const etats = evenements.filter((e) => e.type === 'etat_abri').map(detail);
    expect(etats).toContainEqual({ zoneId: zones.get('Serre M1'), equipement: 'chauffage', actif: true });
    expect(etats).toContainEqual({ zoneId: zones.get('Tunnel 1'), equipement: 'voile', actif: true });
  });

  it('V1 arrose la serre des fraises depuis 20 min pour 60 min ; V2 n’a aucun apport', () => {
    const vannes = new Map((tables.get('secteur_irrigation') ?? []).map((v) => [String(v.nom), String(v.id)]));
    expect([...vannes.keys()].sort()).toEqual(['V1', 'V2']);
    const apports = evenements.filter((e) => e.type === 'irrigation').map((e) => ({ ...detail(e), horodatage: e.horodatage }));
    expect(apports).toEqual([{ secteurIrrigationId: vannes.get('V1'), dureeMinutes: 60, horodatage: '2026-12-21T08:40:00.000Z' }]);
    expect((tables.get('secteur_emplacement') ?? []).filter((l) => l.secteur_irrigation_id === vannes.get('V1'))).toHaveLength(1);
  });

  it('sans zone ni planche attendues, rien n’est ajouté', () => {
    const r = ajouterFermeVivante(new Map(), '2026-12-21', MAINTENANT);
    expect([...r.values()].every((l) => l.length === 0)).toBe(true);
  });
});
