/** T143 — cas de bord des outils : ce qui ne se sait pas se dit, rien n'est deviné. */
import { describe, expect, it } from 'vitest';
import { periodeDite, repondreAvec, type ContexteQuestion, type LecteurOutils, type LigneOutil } from './index.ts';

const JOUR = '2026-06-10';
const planche = (id: string, code: string, p: LigneOutil = {}): LigneOutil => ({ id, zone_id: 'z', code, sorte: 'planche', longueur_m: 30, nombre_pains: null, actif_du: '2020-01-01', actif_au: null, ...p });
const occupation = (emplacementId: string, p: LigneOutil = {}): LigneOutil => ({ id: `o-${emplacementId}`, emplacement_id: emplacementId, serie_id: `s-${emplacementId}`, plantation_id: null, evenement_id: null, longueur_m: 10, nombre_places: null, position_m: 0, prevu_du: '2026-05-01', prevu_au: '2026-09-01', reel_du: null, reel_au: null, espece_id: 'tomate', variete_id: null, precision_date: null, ...p });
const traitement = (p: LigneOutil): LigneOutil => ({ id: 't', date: '2026-06-08', horodatage: '2026-06-08T08:00:00.000Z', remplace_sorte: null, remplace_evenement_id: null, emplacement_ids: '["p1"]', serie_id: null, campagne_id: null, produit: 'x', autorisee: '2026-06-20', nom_produit: 'Cuivre', espece_id: null, variete_id: null, ...p });

function lecteur(o: { emplacements?: LigneOutil[]; zones?: LigneOutil[]; varietes?: LigneOutil[]; especes?: LigneOutil[]; occupations?: LigneOutil[]; campagnes?: LigneOutil[]; traitements?: LigneOutil[]; recoltes?: LigneOutil[]; realises?: LigneOutil[]; ailleurs?: string[] }): LecteurOutils {
  return {
    plan: () => Promise.resolve({ zones: o.zones ?? [{ id: 'z', nom: 'E1', zone_parente_id: null }], emplacements: o.emplacements ?? [planche('p1', 'P1'), planche('p2', 'P2')], especes: o.especes ?? [{ id: 'tomate', nom: 'Tomate' }], varietes: o.varietes ?? [] }),
    occupations: ({ emplacementIds }) => Promise.resolve((o.occupations ?? []).filter((x) => emplacementIds?.includes(String(x.emplacement_id)) ?? true)),
    campagnes: () => Promise.resolve(o.campagnes ?? []),
    realises: (ids) => Promise.resolve((o.realises ?? []).filter((r) => ids.includes(String(r.serie_id)))),
    culturesPlacees: ({ serieIds }) => Promise.resolve((o.ailleurs ?? []).filter((id) => serieIds.includes(id)).map((serie_id) => ({ serie_id, plantation_id: null }))),
    recoltes: () => Promise.resolve(o.recoltes ?? []),
    traitements: () => Promise.resolve(o.traitements ?? []),
    taches: () => Promise.resolve({ series: [], especes: [], varietes: [], campagnes: [], occupations: [], realises: [], interventions: [] }),
  };
}
const demander = async (l: LecteurOutils, outil: string, args: Record<string, string> = {}, ici: string | null = null, plus: Partial<ContexteQuestion> = {}) => {
  const r = await repondreAvec(l, { outil, args }, { aujourdhui: JOUR, synchro: { aJour: true, le: null }, ici, ...plus });
  return { ...r, phrase: r.phrase.replace(/\s/g, ' '), detail: r.detail.map((d) => d.replace(/\s/g, ' ')) };
};

describe('T143, place libre : ce qui n’est pas sûr se dit', () => {
  it('gouttière cultivée en mètres : pas de pain libre, et la raison', async () => {
    const r = await demander(lecteur({ emplacements: [planche('p1', 'G1', { sorte: 'gouttiere', nombre_pains: 20 })], occupations: [occupation('p1')] }), 'place_libre', { zone: 'E1' });
    expect(r.phrase).toMatch(/pas connue/);
    expect(r.detail.join(' ')).toMatch(/G1.*en mètres, pas en pains/);
    expect(r.emplacementIds).toEqual([]);
  });

  it('une planche illisible parmi d’autres : « au moins »', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1', { longueur_m: null })] }), 'place_libre', { zone: 'E1' });
    expect(r.phrase).toMatch(/30 m libres aujourd’hui, au moins/);
  });

  it('dates illisibles : la planche n’est pas dite libre', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1', { prevu_du: '' })] }), 'place_libre', { zone: 'E1', planche: '1' });
    expect(r.phrase).toMatch(/pas connue/);
  });

  it('planche retirée, zone supprimée avec sa parente : hors du compte', async () => {
    const emplacements = [planche('p1', 'P1'), planche('p2', 'P2', { actif_au: '2026-01-01' }), planche('p3', 'P3', { zone_id: 'orpheline' })];
    const zones = [{ id: 'z', nom: 'E1', zone_parente_id: null }, { id: 'orpheline', nom: 'Vieux', zone_parente_id: 'supprimee' }];
    expect((await demander(lecteur({ emplacements, zones }), 'place_libre')).phrase).toMatch(/^Toute la ferme : 30 m/);
    expect((await demander(lecteur({ emplacements, zones }), 'place_libre', { zone: 'Vieux' })).compris).toBe(false);
  });

  it('« Dicter ici » sert quand la phrase ne dit pas où', async () => {
    expect((await demander(lecteur({}), 'place_libre', {}, 'p2')).phrase).toMatch(/^E1 P2 : 30 m/);
    expect((await demander(lecteur({}), 'place_libre', { planche: '1' }, 'p2')).phrase).toMatch(/^E1 P1 : 30 m/);
  });
});

describe('T143, récolte : jamais plus sûr que ce qui est noté', () => {
  it('traitement sans planche ni culture, délai en cours : doute', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1')], traitements: [traitement({ emplacement_ids: '[]' })] }), 'recolte_possible', { culture: 'tomates' });
    expect(r.phrase).toMatch(/^Pas sûr/);
  });

  it('kiwis sans planche notée : le traitement de la campagne compte', async () => {
    const l = lecteur({ campagnes: [{ id: 'c', plantation_id: 'pl', espece_id: 'tomate', variete_id: null }], traitements: [traitement({ emplacement_ids: '[]', campagne_id: 'c', espece_id: 'tomate' })] });
    expect((await demander(l, 'recolte_possible', { culture: 'tomates' })).phrase).toMatch(/^Non, Tomate, toute la ferme, aujourd’hui : pas avant le 20\/06/);
  });

  it('un délai connu corrigé en délai illisible : l’ancien ne revient pas, le doute est dit', async () => {
    const correction = traitement({ id: 't2', horodatage: '2026-06-08T09:00:00.000Z', remplace_sorte: 'correction', remplace_evenement_id: 't', autorisee: null });
    expect((await demander(lecteur({ occupations: [occupation('p1')], traitements: [traitement({}), correction] }), 'recolte_possible', { zone: 'E1' })).phrase).toMatch(/^Pas sûr/);
  });

  it('sur une semaine : le premier jour encore devant nous', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1')], traitements: [traitement({ autorisee: '2026-06-12' })] }), 'recolte_possible', { culture: 'tomates', quand: 'cette semaine' });
    expect([r.date, r.phrase]).toEqual([JOUR, 'Non, Tomate, toute la ferme, aujourd’hui : pas avant le 12/06.']);
  });

  it('ni culture ni lieu : la question est reposée', async () => {
    expect((await demander(lecteur({}), 'recolte_possible')).compris).toBe(false);
  });
});

describe('T143, cultures et récoltes', () => {
  const varietes = [{ id: 'v1', espece_id: 'tomate', nom: 'Cœur de pigeon' }, { id: 'v2', espece_id: 'poivron', nom: 'Corno' }, { id: 'v3', espece_id: 'tomate', nom: 'Corno' }];
  const especes = [{ id: 'tomate', nom: 'Tomate' }, { id: 'poivron', nom: 'Poivron' }];

  it('une variété, seule ou avec son espèce ; la même dans deux espèces : à préciser', async () => {
    const l = lecteur({ varietes, especes, occupations: [occupation('p1', { variete_id: 'v1' }), occupation('p2', { variete_id: 'v3' })] });
    for (const culture of ['cœur de pigeon', 'tomates cœur de pigeon']) expect((await demander(l, 'ce_qu_il_y_a', { culture })).emplacementIds, culture).toEqual(['p1']);
    const deux = await demander(l, 'ce_qu_il_y_a', { culture: 'corno' });
    expect(deux.compris).toBe(false);
    expect(deux.phrase).toMatch(/Poivron Corno ou Tomate Corno/);
  });

  it('arrachage noté : plus « en place », et c’est dit ; bâche : nommée', async () => {
    const realises = [{ id: 'e', serie_id: 's-p1', date: '2026-06-05', horodatage: '2026-06-05T08:00:00.000Z', remplace_sorte: null, remplace_evenement_id: null, etape: 'arrachage' }];
    const r = await demander(lecteur({ occupations: [occupation('p1'), occupation('p2', { serie_id: null, evenement_id: 'b', espece_id: null })], realises }), 'ce_qu_il_y_a', { zone: 'E1' });
    expect(r.phrase).toBe('E1, aujourd’hui : Bâche ou couverture.');
    expect(r.detail.join(' ')).toMatch(/P1 : Tomate, arrachage noté le 05\/06/);
  });

  it('une récolte sans quantité lisible n’entre pas dans le total, et c’est dit ; 0,1 + 0,2 = 0,3', async () => {
    const recolte = (id: string, quantite: number | null): LigneOutil => ({ ...traitement({ id }), date: JOUR, quantite, unite: 'kg', espece_id: 'tomate' });
    const r = await demander(lecteur({ recoltes: [recolte('a', 0.1), recolte('b', 0.2), recolte('c', null)] }), 'total_recolte', { culture: 'tomates' });
    expect(r.phrase).toBe('Tomate, toute la ferme, aujourd’hui : 0,3 kg.');
    expect(r.detail.join(' ')).toMatch(/1 récolte n’a pas de quantité lisible/);
  });
});

describe('T143, périodes : selon le sens de la question', () => {
  it.each<[string, 'passe' | 'futur', string | null, string | null]>([
    ['jeudi', 'passe', '2026-06-04', '2026-06-04'],
    ['jeudi', 'futur', '2026-06-11', '2026-06-11'],
    ['semaine 50', 'passe', '2025-12-08', '2025-12-14'],
    ['cette année', 'passe', '2026-01-01', '2026-12-31'],
    ['l’année dernière', 'passe', '2025-01-01', '2025-12-31'],
    ['en mai', 'passe', '2026-05-01', '2026-05-31'],
    ['ce week-end', 'futur', '2026-06-13', '2026-06-14'],
    ['ce matin', 'passe', '2026-06-10', '2026-06-10'],
    ['mercredi', 'futur', '2026-06-10', '2026-06-10'],
    ['le 1er juin', 'futur', '2027-06-01', '2027-06-01'],
    ['dans deux semaines', 'futur', '2026-06-24', '2026-06-24'],
    ['jeudi 9 avril 2027', 'futur', null, null],
    ['depuis lundi', 'passe', null, null],
    ['fin du mois', 'futur', null, null],
    ['le 31 février', 'futur', null, null],
    ['?', 'futur', null, null],
  ])('« %s » (%s)', (quand, temps, du, au) => {
    expect(periodeDite(quand, JOUR, temps)).toEqual(du === null ? null : { du, au });
  });
});

// ── Relecture de la PR #369 ──────────────────────────────────────────────────────────────────

/** La culture de p2 a fini le 05/06 d'après le plan ; personne n'a noté l'arrachage. */
const finie = occupation('p2', { prevu_au: '2026-06-05' });
const arrachage = { id: 'e', serie_id: 's-p2', date: '2026-06-05', horodatage: '2026-06-05T08:00:00.000Z', remplace_sorte: null, remplace_evenement_id: null, etape: 'arrachage' };

describe('T143, relecture : une culture qui dépasse sa fin prévue', () => {
  const surP2 = traitement({ emplacement_ids: '["p2"]' });

  it.each<[string, Record<string, string>]>([
    ['la culture', { culture: 'tomates' }],
    ['la zone', { zone: 'E1' }],
    ['la planche', { zone: 'E1', planche: '2' }],
    ['la culture et la zone', { culture: 'tomates', zone: 'E1' }],
  ])('traitée : l’interdiction se dit encore, demandée par %s', async (_nom, args) => {
    const r = await demander(lecteur({ occupations: [finie], traitements: [surP2] }), 'recolte_possible', args);
    expect(r.phrase).toMatch(/^Non\b.*20\/06/);
    expect(r.emplacementIds).toEqual(['p2']);
  });

  it('avec une autre planche saine en place : la planche traitée ne se perd pas', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1'), finie], traitements: [surP2] }), 'recolte_possible', { culture: 'tomates' });
    expect(r.phrase).toMatch(/^Non pour E1 P2/);
  });

  it('traitée puis arrachée : elle ne compte plus', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1'), finie], traitements: [{ ...surP2, date: '2026-06-01' }], realises: [arrachage] }), 'recolte_possible', { culture: 'tomates' });
    expect(r.phrase).toMatch(/aucun délai/);
  });

  it('planche traitée où rien n’est noté : l’interdiction se dit', async () => {
    expect((await demander(lecteur({ traitements: [surP2] }), 'recolte_possible', { zone: 'E1' })).phrase).toMatch(/^Non\b/);
    expect((await demander(lecteur({ traitements: [surP2] }), 'recolte_possible', { zone: 'E1', culture: 'tomates' })).phrase).toMatch(/^Non\b/);
  });

  it('traitée après l’arrachage : autre chose y pousse, l’interdiction se dit', async () => {
    const r = await demander(lecteur({ occupations: [finie], traitements: [{ ...surP2, date: '2026-06-08' }], realises: [arrachage] }), 'recolte_possible', { zone: 'E1' });
    expect(r.phrase).toMatch(/^Non\b/);
  });

  it('traitement noté sur une série sans planche : dit même pour une zone, sauf si elle est ailleurs', async () => {
    const t = traitement({ emplacement_ids: '[]', serie_id: 's-x', espece_id: 'tomate' });
    const l = { occupations: [occupation('p1')], traitements: [t] };
    expect((await demander(lecteur(l), 'recolte_possible', { zone: 'E1' })).phrase).toMatch(/^Non pour/);
    expect((await demander(lecteur({ ...l, ailleurs: ['s-x'] }), 'recolte_possible', { zone: 'E1' })).phrase).toMatch(/aucun délai/);
  });

  it('place libre : comptée libre, mais « à vérifier », et nommée ; arrachée ou finie plus tard : non', async () => {
    const r = await demander(lecteur({ occupations: [finie] }), 'place_libre', { zone: 'E1' });
    expect(r.phrase).toMatch(/60 m libres aujourd’hui, à vérifier/);
    expect(r.detail.join(' | ')).toMatch(/P2 : Tomate peut-être encore en place \(fin prévue le 05\/06, arrachage pas noté\)/);
    expect((await demander(lecteur({ occupations: [finie], realises: [arrachage] }), 'place_libre', { zone: 'E1' })).phrase).not.toMatch(/vérifier/);
    // Prévue pour finir d'ici là : rien d'anormal.
    expect((await demander(lecteur({ occupations: [occupation('p2', { prevu_au: '2026-06-12' })] }), 'place_libre', { zone: 'E1', quand: 'la semaine prochaine' })).phrase).not.toMatch(/vérifier/);
  });

  it('ce qu’il y a : « peut-être encore en place », jamais « rien »', async () => {
    const r = await demander(lecteur({ occupations: [finie] }), 'ce_qu_il_y_a', { zone: 'E1', planche: '2' });
    expect(r.phrase).toMatch(/Tomate, peut-être encore en place/);
    expect(r.phrase).not.toMatch(/rien/);
    expect((await demander(lecteur({ occupations: [finie] }), 'ce_qu_il_y_a', { culture: 'tomates' })).phrase).toMatch(/peut-être encore en place/);
  });

  it('plantée plus tôt que prévu : la place est prise dès la mise en place notée', async () => {
    const o = occupation('p2', { prevu_du: '2026-06-20', prevu_au: '2026-09-01', longueur_m: 30 });
    const plantee = { ...arrachage, etape: 'plantation', date: '2026-06-09' };
    expect((await demander(lecteur({ occupations: [o], realises: [plantee] }), 'place_libre', { zone: 'E1', planche: '2' })).phrase).toMatch(/plus de place/);
    expect((await demander(lecteur({ occupations: [o], realises: [plantee] }), 'ce_qu_il_y_a', { zone: 'E1', planche: '2' })).phrase).toMatch(/Tomate/);
  });

  it('pérenne arrachée : la place est libre le jour même, sans doute', async () => {
    const p = occupation('p2', { serie_id: null, plantation_id: 'pl', prevu_au: JOUR, longueur_m: 30 });
    expect((await demander(lecteur({ occupations: [p] }), 'place_libre', { zone: 'E1', planche: '2' })).phrase).toMatch(/30 m libres aujourd’hui\./);
  });
});

describe('T143, relecture : deux cultures qui se superposent', () => {
  it('chacune compte en entier, et la planche est nommée', async () => {
    const l = lecteur({ occupations: [occupation('p2'), occupation('p2', { id: 'o2', serie_id: 's2', position_m: 5 })] });
    const r = await demander(l, 'place_libre', { zone: 'E1' });
    expect(r.phrase).toMatch(/40 m libres/);
    expect(r.detail.join(' | ')).toMatch(/deux cultures se superposent sur P2/i);
  });
});

describe('T143, relecture : dates sans année', () => {
  it.each<[string, string, string]>([
    ['en juillet', '2027-07-01', '2027-07-31'],
    ['en décembre', '2026-12-01', '2026-12-31'],
    ['le 15 juillet', '2027-07-15', '2027-07-15'],
    ['le 25 décembre', '2026-12-25', '2026-12-25'],
    ['semaine 15', '2027-04-12', '2027-04-18'],
    ['juillet 2026', '2026-07-01', '2026-07-31'],
  ])('le 25/12/2026, « %s » pour la suite : du %s au %s', (quand, du, au) => {
    expect(periodeDite(quand, '2026-12-25', 'futur')).toEqual({ du, au });
  });

  it('pour une récolte : la dernière', () => {
    expect(periodeDite('en juillet', '2026-03-01', 'passe')).toEqual({ du: '2025-07-01', au: '2025-07-31' });
    expect(periodeDite('le 15 juillet', '2026-03-01', 'passe')).toEqual({ du: '2025-07-15', au: '2025-07-15' });
  });

  it('l’année se dit quand ce n’est pas celle en cours, interdiction comprise', async () => {
    const noel = { aujourdhui: '2026-12-25' };
    expect((await demander(lecteur({}), 'place_libre', { zone: 'E1', quand: 'en juillet' }, null, noel)).phrase).toMatch(/du 01\/07\/2027 au 31\/07\/2027/);
    const l = lecteur({ occupations: [occupation('p1', { prevu_au: '2027-03-01' })], traitements: [traitement({ date: '2026-12-20', autorisee: '2027-01-10' })] });
    const r = await demander(l, 'recolte_possible', { zone: 'E1' }, null, noel);
    expect(r.phrase).toMatch(/10\/01\/2027/);
    expect(r.detail.join(' ')).toMatch(/jusqu’au 10\/01\/2027/);
  });

  it('phrase gardée : « demain » se lit au jour de la dictée ; sans date, aujourd’hui', async () => {
    const hier = { jourDicte: '2026-06-08' };
    expect((await demander(lecteur({}), 'place_libre', { quand: 'demain' }, null, hier)).date).toBe('2026-06-09');
    expect((await demander(lecteur({}), 'place_libre', {}, null, hier)).date).toBe(JOUR);
  });
});

describe('T143, relecture : rien de tu', () => {
  it('une interdiction connue et un second délai inconnu : les deux se disent', async () => {
    const r = await demander(lecteur({ occupations: [occupation('p1')], traitements: [traitement({}), traitement({ id: 't2', autorisee: null, produit: 'y', nom_produit: 'Soufre' })] }), 'recolte_possible', { zone: 'E1' });
    expect(r.phrase).toMatch(/^Non\b.*20\/06.*autre délai inconnu/);
    expect(r.detail.join(' ')).toMatch(/Cuivre.*délai avant récolte inconnu \(Soufre/);
  });

  it.each(['j’ai traité P1 au cuivre, je peux récolter ?', 'pulvérisé ce matin en E1, je récolte ?', 'passé du Cuivre sur les tomates, récolte possible ?'])('« %s » : jamais « aucun délai noté »', async (phrase) => {
    const ancien = traitement({ id: 'vieux', date: '2026-05-01', autorisee: '2026-05-05' });
    const r = await demander(lecteur({ occupations: [occupation('p1')], traitements: [ancien] }), 'recolte_possible', { zone: 'E1' }, null, { phrase });
    expect(r.phrase).toMatch(/^Pas sûr/);
    expect([r.phrase, ...r.detail].join(' ')).not.toMatch(/aucun délai/i);
    expect(r.detail.join(' ')).toMatch(/traitement.*pas (encore )?noté/i);
  });

  it('la réponse dit toujours sur quoi elle porte', async () => {
    const l = lecteur({ occupations: [occupation('p1')] });
    expect((await demander(l, 'total_recolte', { culture: 'tomates' })).phrase).toMatch(/toute la ferme.*aujourd’hui/i);
    expect((await demander(l, 'recolte_possible', { culture: 'tomates' })).phrase).toMatch(/toute la ferme.*aujourd’hui/i);
    expect((await demander(l, 'ce_qu_il_y_a', { culture: 'tomates' })).phrase).toMatch(/aujourd’hui/);
    expect((await demander(l, 'ce_qu_il_y_a', { zone: 'E1' })).phrase).toMatch(/E1.*aujourd’hui/);
  });

  it('récolté dans une zone : ce qui n’y est pas sûr n’entre pas dans le total, et se dit', async () => {
    const recolte = (id: string, quantite: number, planches: string[]): LigneOutil => ({ ...traitement({ id }), date: JOUR, quantite, unite: 'kg', espece_id: 'tomate', emplacement_ids: JSON.stringify(planches) });
    const zones = [{ id: 'z', nom: 'E1', zone_parente_id: null }, { id: 'y', nom: 'E2', zone_parente_id: null }];
    const l = lecteur({ zones, emplacements: [planche('p1', 'P1'), planche('q1', 'P1', { zone_id: 'y' })], recoltes: [recolte('a', 5, ['p1']), recolte('b', 7, ['q1']), recolte('c', 9, ['p1', 'q1']), recolte('d', 11, [])] });
    const r = await demander(l, 'total_recolte', { culture: 'tomates', zone: 'E1' });
    expect(r.phrase).toMatch(/E1.*\b5 kg/);
    expect(r.detail.join(' ')).toMatch(/9 kg.*en partie ailleurs/);
    expect(r.detail.join(' ')).toMatch(/11 kg.*sans planche/);
  });

  it('ce qu’il y a un autre jour', async () => {
    const l = lecteur({ occupations: [occupation('p1', { prevu_du: '2026-07-01' })] });
    expect((await demander(l, 'ce_qu_il_y_a', { zone: 'E1', quand: 'en juillet' })).phrase).toMatch(/Tomate.*du 01\/07 au 31\/07|du 01\/07 au 31\/07.*Tomate/);
    expect((await demander(l, 'ce_qu_il_y_a', { zone: 'E1' })).phrase).toMatch(/rien/);
  });
});
