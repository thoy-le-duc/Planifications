// @vitest-environment happy-dom
/**
 * T157 — « Arraché ? » sur le téléphone : ce qui s'écrit, la date corrigée, l'annulation ; la tâche
 * « Arracher » d'Aujourd'hui, planche par planche ; et le plan gardé, qui suit l’occupation sans lire le journal.
 * Ferme : ../serie/test/ferme-serie.ts, la batavia posée sur T2-P01 et T2-P02.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { calculerEtat, calculerJournee, lireCultures, lireJournee, recalculerCultures } from '../aujourdhui/calculs.ts';
import { marquerFait, noterRecolte } from '../aujourdhui/ecritures.ts';
import { calculer, type Saisie } from '../serie/calculs.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc, type Ligne } from '../serie/test/outils.ts';
import { annulerArrachage, arracherPlanche, autresPlanches, daterArrachage } from './arrachage-serie.ts';
import { obtenirPlan, planEnCache, surChangement } from './cache.ts';
import { chargerPlan, type BarrePlan } from './calculs.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
const S2027 = { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' };
let b: Banc;
beforeEach(async () => {
  b = await creerBanc();
  const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
  const copie = { ...o, id: '0192f0c1-1212-7000-8000-000000001571', emplacement_id: P1 };
  await b.base.execute(`INSERT INTO occupation (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
});
afterEach(() => {
  b.base.fermer();
});
const porteAu = (jour: string): PorteDonnees => creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${jour}T08:00:00Z`) });
const barres = async (jour: string): Promise<ReadonlyMap<string, BarrePlan>> => {
  const p = await chargerPlan(porteAu(jour), FERME, { saison: S2027, aujourdhui: jour });
  return new Map(p.lignes.flatMap((l) => (l.sorte === 'emplacement' ? l.barres.filter((x) => x.serieId === SERIE_LAITUE).map((x) => [l.id, x] as const) : [])));
};
const p = (plancheId: string, code: string) => ({ serieId: SERIE_LAITUE, plancheId, code, libelle: 'Batavia' });
/** La dernière saisie d'arrachage écrite (l'original, puis ses corrections). */
const derniereSaisie = (): string => b.base.lireDirect<{ id: string }>(`SELECT id FROM evenement WHERE json_extract(detail, '$.etape') = 'arrachage' ORDER BY rowid DESC LIMIT 1`)[0]?.id ?? '';
const journee = async (jour: string) => calculerJournee(await lireJournee(porteAu(jour), FERME, jour, new Date(`${jour}T08:00:00Z`)), jour);
/** Une seule étape en retard se montre par série (T06b) : plantée et récoltée, reste l'arrachage. */
const planter = async () => {
  const jour = '2027-04-05';
  const tache = (await journee(jour)).taches.find((t) => t.cle === `${SERIE_LAITUE}:plantation`);
  if (tache === undefined) throw new Error('plantation absente');
  await marquerFait({ porte: porteAu(jour), fermeId: FERME, aujourdhui: jour }, tache.culture, 'plantation');
  await noterRecolte({ porte: porteAu('2027-05-25'), fermeId: FERME, aujourdhui: '2027-05-25' }, tache.culture, 100, 'piece');
};
const arrachage = async (jour: string) => (await journee(jour)).taches.find((t) => t.cle === `${SERIE_LAITUE}:arrachage`);

describe('T157 : « Arraché ? » en un tap', () => {
  it('une planche, datée du jour ; le prévu reste dit ; déjà noté : rien ne s’écrit ; annuler rend tout', async () => {
    const jour = '2027-05-18';
    const note = await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'));
    expect(note?.texte).toContain('T2-P02');
    expect((await barres(jour)).get(P2)).toMatchObject({ au: jour, arracheeLe: jour, prevu: { du: '2027-04-05', au: '2027-06-07' } });
    expect((await barres(jour)).get(P1)).toMatchObject({ au: '2027-06-07' });
    expect(await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'))).toBeNull();
    await note?.annuler();
    await note?.annuler();
    expect((await barres(jour)).get(P2)?.arracheeLe).toBeUndefined();
  });

  it('la date se corrige, plusieurs fois, puis l’arrachage s’annule depuis le détail', async () => {
    const jour = '2027-05-18';
    await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'));
    for (const [saisieLe, date] of [['2027-05-19', '2027-05-12'], ['2027-05-20', '2027-05-14']] as const) {
      const id = derniereSaisie();
      expect(await daterArrachage(porteAu(saisieLe), FERME, saisieLe, id, date)).toBe(true);
      expect((await barres(jour)).get(P2)?.au).toBe(date);
      expect(await daterArrachage(porteAu(saisieLe), FERME, saisieLe, id, date), 'saisie dépassée : rien n’est écrit').toBe(false);
    }
    await annulerArrachage(porteAu('2027-05-21'), FERME, '2027-05-21', derniereSaisie());
    expect((await barres(jour)).get(P2)).toMatchObject({ du: '2027-04-05', au: '2027-06-07' });
  });
});

describe('T157 : Aujourd’hui, planche par planche', () => {
  it('une planche arrachée : la tâche reste pour l’autre ; les deux : plus de tâche ; relecture ciblée identique', async () => {
    const jour = '2027-06-08';
    await planter();
    const porte = porteAu(jour);
    const avant = await lireJournee(porte, FERME, jour, new Date(`${jour}T08:00:00Z`));
    expect((await arrachage(jour))?.culture.emplacements.map((e) => e.id).sort()).toEqual([P1, P2].sort());
    await arracherPlanche(porte, FERME, jour, p(P1, 'T2-P01'));
    const reste = await arrachage(jour);
    expect([reste?.culture.emplacements.map((e) => e.id), reste?.tache.emplacements.map((e) => e.id)]).toEqual([[P2], [P2]]);

    // Relecture d'une seule culture après la saisie (T13c) : même chose que tout relire.
    const etat = calculerEtat(avant, jour);
    const lues = await lireCultures(porte, etat.contexte, { series: [SERIE_LAITUE], campagnes: [] }, false, new Date(`${jour}T08:00:00Z`));
    expect(recalculerCultures(etat, lues)?.journee.taches).toEqual((await journee(jour)).taches);

    // « Fait » touché dans Aujourd'hui n'écrit que ce qui reste.
    if (reste === undefined) throw new Error('tâche absente');
    await marquerFait({ porte, fermeId: FERME, aujourdhui: jour }, reste.culture, 'arrachage');
    expect(await arrachage(jour)).toBeUndefined();
    expect((await barres(jour)).get(P2)?.arracheeLe).toBe(jour);
  });

  it('noté ensemble depuis Aujourd’hui : le détail nomme l’autre planche', async () => {
    const jour = '2027-06-08';
    await planter();
    const tache = await arrachage(jour);
    if (tache === undefined) throw new Error('tâche absente');
    const id = await marquerFait({ porte: porteAu(jour), fermeId: FERME, aujourdhui: jour }, tache.culture, 'arrachage');
    expect(await autresPlanches(porteAu(jour), FERME, id, P2)).toEqual(['T2-P01']);
    expect(await autresPlanches(porteAu(jour), '0192f0c1-1212-7000-8000-00000000f057', id, P2), 'autre ferme : rien').toEqual([]);
  });
});

describe('T157 : planter où c’est peut-être encore occupé', () => {
  it('le formulaire le dit planche par planche, sans conflit ; arrachée : plus rien à dire', async () => {
    const jour = '2027-06-10';
    const calculAu = async () => {
      const bib = await lireBibliotheque(porteAu(jour), FERME, jour);
      const it = bib.itineraires.find((i) => i.parametresTexte.includes('plant_achete')) ?? bib.itineraires[0];
      const saisie: Saisie = { culture: null, itineraireId: it?.id ?? null, parametresTexte: it?.parametresTexte ?? null, ancre: 'plantation', semaine: '2027-W24', ancreGardee: null, emplacements: [{ id: P2, longueur: '30' }] } as unknown as Saisie;
      return calculer({ bib, exclure: new Set() }, saisie);
    };
    const c = await calculAu();
    expect(c.conflits).toEqual([]);
    expect(c.aVerifier).toEqual([{ emplacementId: P2, texte: expect.stringMatching(/T2-P02 : .*peut-être encore en place \(fin prévue le 7 juin, arrachage pas noté\)/) as string }]);
    await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'));
    expect((await calculAu()).aVerifier).toEqual([]);
  });
});

describe('T157 : le plan gardé suit l’occupation sans lire le journal', () => {
  const jour = '2027-05-18';
  /** Porte qui note les tables lues. */
  function compter(porte: PorteDonnees) {
    const lues: string[] = [];
    return { lues, porte: { ...porte, lire: <T,>(sql: string, x?: readonly unknown[]) => { lues.push(sql); return porte.lire<T>(sql, x); } } };
  }
  const arracheeDansLePlan = (porte: PorteDonnees) => planEnCache(porte, FERME, S2027, jour)?.plan.lignes.some((l) => l.sorte === 'emplacement' && l.id === P2 && l.barres.some((x) => x.arracheeLe === jour));
  const attendre = async (vrai: () => boolean | undefined) => {
    for (let i = 0; i < 100 && vrai() !== true; i++) await new Promise((r) => setTimeout(r, 20));
    expect(vrai()).toBe(true);
  };

  it('écran ouvert : l’arrachage arrive sans lire le journal ; une récolte ordinaire ne prévient personne', async () => {
    const { lues, porte } = compter(porteAu(jour));
    await obtenirPlan(porte, FERME, S2027, jour);
    let prevenu = 0;
    const arreter = surChangement(porte, FERME, () => {
      prevenu += 1;
    });
    lues.length = 0;
    await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'));
    await attendre(() => arracheeDansLePlan(porte));
    expect(prevenu).toBe(1);
    expect(lues.filter((s) => /\bevenement\b/.test(s))).toEqual([]);

    const plan = planEnCache(porte, FERME, S2027, jour)?.plan;
    lues.length = 0;
    b.base.recevoir(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES (?, ?, ?, '2027-05-10', '2027-05-18T06:00:00.000Z', 'recolte', 'tap', ?, ?, '{"quantite":3,"unite":"piece","categorie":null}', '[]')`, ['0192f0c1-1212-7000-8000-000000001580', FERME, UTILISATEUR, 'autre-serie', '[]']);
    await new Promise((r) => setTimeout(r, 400));
    expect(prevenu).toBe(1);
    expect(lues).toEqual([]);
    expect(planEnCache(porte, FERME, S2027, jour)?.plan, 'le même objet').toBe(plan);
    arreter();
  });

  it('écran fermé : rien n’est relu après la saisie ; à la prochaine ouverture, le plan demandé est à jour', async () => {
    const { lues, porte } = compter(porteAu(jour));
    await obtenirPlan(porte, FERME, S2027, jour);
    lues.length = 0;
    await arracherPlanche(porteAu(jour), FERME, jour, p(P2, 'T2-P02'));
    await new Promise((r) => setTimeout(r, 400));
    expect(lues).toEqual([]);
    expect(planEnCache(porte, FERME, S2027, jour), 'le plan d’avant se montre tout de suite').not.toBeNull();
    await obtenirPlan(porte, FERME, S2027, jour);
    expect(arracheeDansLePlan(porte)).toBe(true);
  });

  it('écran fermé, mais la série elle-même change (itinéraire appliqué) : jamais les dates d’avant', async () => {
    const porte = porteAu(jour);
    await obtenirPlan(porte, FERME, S2027, jour);
    await porteAu(jour).ecrireEnsemble([
      { sql: `UPDATE serie SET prevu_fin_recolte = '2027-06-14' WHERE id = ?`, parametres: [SERIE_LAITUE] },
      { sql: `UPDATE occupation SET prevu_au = '2027-06-14' WHERE serie_id = ?`, parametres: [SERIE_LAITUE] },
    ]);
    await new Promise((r) => setTimeout(r, 400));
    expect(planEnCache(porte, FERME, S2027, jour)).toBeNull();
  });
});

describe('T157 : À faire, à la voix', () => {
  it('une planche déjà arrachée ne se redit pas', async () => {
    const jour = '2027-06-08';
    await planter();
    await arracherPlanche(porteAu(jour), FERME, jour, p(P1, 'T2-P01'));
    const { repondre } = await import('../dicter/repondre.ts');
    const r = await repondre(porteAu(jour), FERME, { outil: 'a_faire', args: {} }, { aujourdhui: jour, synchro: { aJour: true, le: null } });
    const ligne = r.detail.find((d) => d.startsWith('Arracher')) ?? '';
    expect(ligne).toContain('T2-P02');
    expect(ligne).not.toContain('T2-P01');
  });
});

describe('T157 : arrachage dicté', () => {
  it('« arraché la planche 1 » : elle seule est notée, l’autre est dite encore en place', async () => {
    const jour = '2027-06-08';
    await planter();
    const [{ analyserTout, ligneDe }, { lireDonnees }] = await Promise.all([import('../dicter/analyse.ts'), import('../dicter/lecture.ts')]);
    const d = await lireDonnees(porteAu(jour), FERME, jour);
    const action = { type: 'fait' as const, dit: { espece: null, variete: null, zone: null }, especeId: null, varieteId: null, emplacementIds: [P1], date: jour, quantite: null, unite: null, tache: 'arrachage', problemes: [] };
    const [a] = analyserTout({ d, aujourdhui: jour }, [ligneDe(action, 1)]);
    expect(a?.problemes).toEqual([]);
    expect(a?.messages.join(' ')).toContain('Reste en place sur T2-P02');
    const [e] = a?.ecritures ?? [];
    expect(e?.sorte === 'travail' ? e.tache.culture.emplacements.map((x) => x.id) : null).toEqual([P1]);
  });
});
