// @vitest-environment happy-dom
/**
 * T157 (critique) — les écrans ne lisent que l'occupation.
 *
 * Contrat : `occupation.reel_du` / `reel_au`, telles qu'elles descendent de la synchro ou que la porte les range,
 * suffisent à Planches, à la 3D, à la voix et au formulaire. Le décalage d'une plantation se calcule à la lecture
 * (`reel_au` vide : fin = fin prévue + (`reel_du` − prévu), jamais plus tôt que prévue) ; `reel_au` rempli = arraché ;
 * une culture suivante notée en place (`reel_du`) fait partir sans alerte celle dont la fin prévue est passée.
 * Et aucun écran ne lit le journal pour ses dates : Planches et le formulaire ne lisent pas `evenement`, la 3D n'y lit
 * que ses récoltes, Dicter pas plus que ses lectures d'Aujourd'hui.
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) sur T2-P02. Sans réseau.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { lireJournee } from '../aujourdhui/calculs.ts';
import { lireTraitements } from '../aujourdhui/dar.ts';
import { marquerFait } from '../aujourdhui/ecritures.ts';
import { lireDonnees } from '../dicter/lecture.ts';
import { repondre } from '../dicter/repondre.ts';
import { lireCultures } from '../plan3d/donnees-plants.ts';
import { contenuFiche } from '../plan3d/fiche-planche.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { EMPLACEMENT, ESPECE, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { attendre, creerBanc, patienter, type Banc, type Ligne } from '../serie/test/outils.ts';
import { chargerPlan, type BarrePlan, type Plan } from './calculs.ts';
import { EcranPlan } from './EcranPlan.tsx';

const P2 = EMPLACEMENT.t2p02;
const S2027 = { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' };
let b: Banc;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  b = await creerBanc();
});
afterEach(() => {
  b.base.fermer();
});
const porteAu = (jour: string): PorteDonnees => creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${jour}T08:00:00Z`) });
/** Les dates réelles telles qu'elles arrivent d'un autre téléphone, par la synchro. */
const recues = (du: string | null, au: string | null, id = OCCUPATION_LAITUE) => {
  b.base.recevoir('UPDATE occupation SET reel_du = ?, reel_au = ? WHERE id = ?', [du, au, id]);
};
const barre = async (jour: string, id = OCCUPATION_LAITUE): Promise<BarrePlan & { readonly aVerifier?: boolean }> => {
  const p: Plan = await chargerPlan(porteAu(jour), FERME, { saison: S2027, aujourdhui: jour });
  const s = p.lignes.flatMap((l) => (l.sorte === 'emplacement' ? l.barres : [])).find((x) => x.occupationId === id);
  if (s === undefined) throw new Error('barre absente');
  return s;
};
const voix = async (jour: string) => {
  const r = await repondre(porteAu(jour), FERME, { outil: 'place_libre', args: { zone: 'Tunnel 2' } }, { aujourdhui: jour, synchro: { aJour: true, le: null } });
  return [r.phrase, ...r.detail].join(' | ').replace(/\s+/g, ' ');
};

describe('T157 : lire les colonnes suffit', () => {
  it('planté 5 jours plus tard : libre 5 jours plus tard, dans Planches et la 3D', async () => {
    recues('2027-04-10', null);
    expect(await barre('2027-04-12')).toMatchObject({ du: '2027-04-10', au: '2027-06-12', etat: 'reel' });
    const p = await chargerPlan(porteAu('2027-06-09'), FERME, { saison: S2027, aujourdhui: '2027-06-09' });
    expect(contenuFiche(p, P2, p.semaines.findIndex((x) => x.lundi === '2027-06-07'), null)?.actuelle, 'la fiche 3D la montre encore la semaine du 07/06').not.toBeNull();
    expect(await voix('2027-06-09'), 'le 09/06, T2-P02 est encore prise : 30 m sur les 60 du tunnel').not.toMatch(/\b60 m\b/);
    // Planté plus tôt : la fin prévue reste.
    recues('2027-03-31', null);
    expect(await barre('2027-04-12')).toMatchObject({ du: '2027-03-31', au: '2027-06-07' });
  });

  it('arraché (reel_au) : libre ce jour-là, sans réserve, dit « arraché »', async () => {
    recues('2027-04-05', '2027-05-18');
    const s = await barre('2027-05-20');
    expect(s).toMatchObject({ au: '2027-05-18', arracheeLe: '2027-05-18' });
    expect(s.aVerifier).not.toBe(true);
    expect(await voix('2027-05-20')).toMatch(/\b60 m\b/);
  });

  it('fin prévue passée : à vérifier, jusqu’à ce qu’une culture suivante soit notée en place', async () => {
    const copier = async (table: string, id: string, change: Ligne) => {
      const [o] = b.base.lireDirect<Ligne>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
      const c = { ...o, ...change };
      await b.base.execute(`INSERT INTO ${table} (${Object.keys(c).join(', ')}) VALUES (${Object.keys(c).map(() => '?').join(', ')})`, Object.values(c));
    };
    await copier('serie', SERIE_LAITUE, { id: 'suite' });
    await copier('occupation', OCCUPATION_LAITUE, { id: 'occ-suite', serie_id: 'suite', prevu_du: '2027-06-08', prevu_au: '2027-08-10' });
    expect((await barre('2027-06-20')).aVerifier).toBe(true);
    recues('2027-04-10', null);
    expect((await barre('2027-06-10')).au, 'plantée tard : en place jusqu’au 12/06').toBe('2027-06-12');
    recues(null, null);
    recues('2027-06-09', null, 'occ-suite');
    expect((await barre('2027-06-20')).aVerifier).not.toBe(true);
  });
});

describe('T157 : aucun écran ne lit le journal pour ses dates', () => {
  /** Note les requêtes qui lisent `evenement`. */
  const espion = () => {
    const lues: string[] = [];
    const porte = porteAu('2027-05-20');
    const noter = (sql: string) => {
      if (/\bevenement\b/.test(sql)) lues.push(sql);
    };
    return {
      lues,
      porte: {
        ...porte,
        lire: <T,>(sql: string, p?: readonly unknown[]) => {
          noter(sql);
          return porte.lire<T>(sql, p);
        },
        surveiller: (requete: Parameters<PorteDonnees['surveiller']>[0], rappel: (l: unknown[]) => void) => {
          noter(requete.sql);
          return porte.surveiller(requete, rappel);
        },
      } as PorteDonnees,
    };
  };
  /**
   * T143d : Dicter lit aussi l'état des serres, sans rapport avec les dates. Admis : une seule table, un seul `type`,
   * exactement 'etat_abri', et rien qui l'élargisse (OR, UNION, NOT, sous-requête).
   */
  const estEtatDesSerres = (sql: string): boolean =>
    /\bWHERE\b.*\btype = 'etat_abri'(?= AND |\s*$)/s.test(sql) && (sql.match(/\btype\b/g) ?? []).length === 1 && (sql.match(/\bSELECT\b/gi) ?? []).length === 1 && !/\b(OR|UNION|NOT|JOIN)\b/i.test(sql);
  /** Une ferme qui a un journal : mise en place et arrachage notés, et reçus. */
  beforeEach(async () => {
    await marquerFait({ porte: porteAu('2027-05-18'), fermeId: FERME, aujourdhui: '2027-05-18' }, { cible: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> }, cibleId: SERIE_LAITUE, especeId: ESPECE.batavia, varieteId: VARIETE.grenobloise, espece: 'Batavia', variete: 'Grenobloise', unite: 'piece', famille: null, emplacements: [{ id: P2 as Id<'Emplacement'>, code: 'T2-P02', zone: 'Tunnel 2' }] }, 'arrachage');
    recues('2027-04-05', '2027-05-18');
  });

  it('Planches : ni au calcul du plan, ni à l’ouverture de l’écran', async () => {
    const { porte, lues } = espion();
    await chargerPlan(porte, FERME, { saison: S2027, aujourdhui: '2027-05-20' });
    const conteneur = document.createElement('div');
    document.body.append(conteneur);
    const racine = createRoot(conteneur);
    await act(async () => {
      racine.render(<EcranPlan porte={porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => '2027-05-20'} />);
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector(`[data-occupation="${OCCUPATION_LAITUE}"]`) !== null, 'plan affiché');
    await patienter(400);
    act(() => {
      racine.unmount();
    });
    conteneur.remove();
    expect(lues).toEqual([]);
  });

  it('la 3D n’y lit que ses récoltes, le formulaire rien', async () => {
    const trois = espion();
    const cultures = await lireCultures(trois.porte, FERME);
    expect(cultures.parOccupation.get(OCCUPATION_LAITUE)?.annuelle?.arrachage.reelle).toBe('2027-05-18');
    expect(trois.lues.filter((sql) => !sql.includes("type = 'recolte'"))).toEqual([]);
    expect(trois.lues.length).toBeLessThanOrEqual(1);
    const formulaire = espion();
    await lireBibliotheque(formulaire.porte, FERME, '2027-05-20');
    expect(formulaire.lues).toEqual([]);
  });

  it('Dicter ne lit du journal que ce que lisent la journée et les traitements', async () => {
    const attendu = espion();
    await lireJournee(attendu.porte, FERME, '2027-05-20', new Date());
    await lireTraitements(attendu.porte, FERME, '2027-05-20');
    const dicter = espion();
    await lireDonnees(dicter.porte, FERME, '2027-05-20');
    expect(dicter.lues.filter((sql) => !attendu.lues.includes(sql) && !estEtatDesSerres(sql))).toEqual([]);
  });

  it('… et l’état des serres seul : une lecture du journal non filtrée, ou filtrée autrement, reste refusée', () => {
    expect(estEtatDesSerres(`SELECT id FROM evenement WHERE ferme_id = ? AND type = 'etat_abri' AND json_valid(detail)`)).toBe(true);
    for (const sql of [
      'SELECT id, date FROM evenement',
      'SELECT id, date FROM evenement WHERE ferme_id = ?',
      `SELECT id FROM evenement WHERE ferme_id = ? AND type = 'realise'`,
      `SELECT id FROM evenement WHERE ferme_id = ? AND type IN ('etat_abri', 'realise')`,
      `SELECT id FROM evenement WHERE ferme_id = ? AND type <> 'etat_abri'`,
      `SELECT id FROM evenement WHERE type = 'etat_abri' OR ferme_id = ?`,
      `SELECT id, type = 'etat_abri' AS abri FROM evenement WHERE ferme_id = ?`,
      `SELECT id FROM evenement WHERE type = 'etat_abri' UNION SELECT id FROM evenement`,
    ])
      expect(estEtatDesSerres(sql), sql).toBe(false);
  });

  it('import de 200 séries, dont une occupation d’une série déjà notée : quelques lectures, pas une par série', async () => {
    let lectures = 0;
    const base = {
      getAll: <T,>(sql: string, p?: readonly unknown[]) => b.base.getAll<T>(sql, p),
      execute: (sql: string, p?: readonly unknown[]) => b.base.execute(sql, p),
      onChange: (g: Parameters<typeof b.base.onChange>[0], o?: Parameters<typeof b.base.onChange>[1]) => b.base.onChange(g, o),
      writeTransaction: <R,>(fn: Parameters<typeof b.base.writeTransaction<R>>[0]) =>
        b.base.writeTransaction((tx) =>
          fn({
            execute: (sql, p) => tx.execute(sql, p),
            getAll: <T,>(sql: string, p?: readonly unknown[]) => {
              if (/\bevenement\b/.test(sql)) lectures++;
              return tx.getAll<T>(sql, p);
            },
          }),
        ),
    };
    const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    const [s] = b.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
    const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
    const insertion = (table: string, l: Ligne) => ({ sql: `INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, parametres: Object.values(l) });
    b.base.recevoir(`UPDATE occupation SET reel_du = NULL, reel_au = NULL`);
    await porte.ecrireEnsemble([
      ...Array.from({ length: 200 }, (_, k) => [insertion('serie', { ...s, id: `import-${String(k)}` }), insertion('occupation', { ...o, id: `import-occ-${String(k)}`, serie_id: `import-${String(k)}`, reel_du: null, reel_au: null })]).flat(),
      insertion('occupation', { ...o, id: 'ajoutee', emplacement_id: P2, reel_du: null, reel_au: null }),
    ]);
    const [a] = b.base.lireDirect<Ligne>(`SELECT reel_au FROM occupation WHERE id = 'ajoutee'`);
    expect(a?.reel_au, 'la série déjà notée est recalculée').toBe('2027-05-18');
    expect(lectures).toBeLessThanOrEqual(3);
  });
});
