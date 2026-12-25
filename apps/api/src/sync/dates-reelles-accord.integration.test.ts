/**
 * T157 (critique) — le téléphone et le serveur trouvent la même chose. Des suites de saisies tirées au hasard (graine
 * fixe) : plantations, semis, arrachages, récoltes, corrections, annulations, sur une série de deux planches. Chaque
 * saisie s'écrit par la porte du téléphone (base mémoire, hors ligne), puis part au serveur SANS les `reel_*` du
 * téléphone. Après chaque saisie, `reel_du` / `reel_au` sont égaux des deux côtés. Exécution : DATABASE_URL.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Id } from '../../../../packages/core/src/index.ts';
import { creerPorte } from '../../../../packages/sync/src/porte.ts';
import { SCHEMA_LOCAL, TABLES_LOCALES } from '../../../../packages/sync/src/schema.ts';
import { creerBaseMemoire } from '../../../../packages/sync/src/test/base-memoire.ts';
import { decrireAvecBase } from './test/base-jetable.ts';
import { creerBanc, type Banc, type Ecriture } from './test/banc-dates-reelles.ts';

const SCENARIOS = 25;
const SAISIES = 8;
const DATES = ['2027-04-02', '2027-04-09', '2027-04-12', '2027-04-20', '2027-05-10', '2027-05-18', '2027-06-01', '2027-06-20'];

/** Suite pseudo-aléatoire (mulberry32). */
function hasard(graine: number): () => number {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

decrireAvecBase('T157')('T157 : téléphone et serveur, même résultat', { timeout: 180_000 }, () => {
  let b: Banc;
  beforeAll(async () => {
    b = await creerBanc('t157_accord');
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });

  it(`${String(SCENARIOS)} suites de ${String(SAISIES)} saisies`, async () => {
    const [P1, P2] = b.r.planches;
    let arrachees = 0;
    let plantees = 0;
    let videes = 0;
    for (let graine = 1; graine <= SCENARIOS; graine++) {
      const h = hasard(graine);
      const un = <T>(l: readonly T[]): T => {
        const x = l[Math.floor(h() * l.length)];
        if (x === undefined) throw new Error('liste vide');
        return x;
      };
      const { s, occ } = await b.creerSerie();
      const tel = creerBaseMemoire(SCHEMA_LOCAL);
      for (const [table, ids] of [['emplacement', b.r.planches], ['serie', [s.id]], ['occupation', occ.map((o) => o.id)]] as const) {
        const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table])];
        for (const id of ids) {
          const l = (await b.ligne(table, id)) ?? {};
          const valeurs = colonnes.map((c) => {
            const v = l[c] ?? null;
            return v !== null && typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v;
          });
          await tel.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, valeurs);
        }
      }
      let instant = Date.parse('2027-06-21T06:00:00Z');
      const porte = creerPorte(tel, { utilisateurId: b.gerant as Id<'Utilisateur'>, fermeId: b.r.ferme as Id<'Ferme'>, maintenant: () => new Date((instant += 1000)) });
      /** Saisies en vigueur, corrigeables. */
      const vivantes: { readonly id: string; readonly type: 'realise' | 'recolte'; readonly etape: string | null; date: string; planches: readonly string[] }[] = [];
      const trace: string[] = [];

      for (let i = 0; i < SAISIES; i++) {
        const planches = un([[P1], [P2], [P1, P2], [P1, P2], []]);
        const date = un(DATES);
        const sorte = vivantes.length > 0 && h() < 0.3 ? un(['correction', 'annulation'] as const) : null;
        const vise = sorte === null ? null : un(vivantes);
        const type = vise?.type ?? (h() < 0.2 ? 'recolte' : 'realise');
        const etape = vise === null ? (type === 'recolte' ? null : un(['plantation', 'semis_direct', 'arrachage', 'arrachage'] as const)) : vise.etape;
        const e = porte.preparerSaisie({
          type,
          date: (sorte === 'annulation' ? vise?.date : date) as never,
          source: 'tap',
          culture: { sorte: 'serie', serieId: s.id as Id<'Serie'> },
          emplacementIds: (sorte === 'annulation' ? (vise?.planches ?? []) : planches) as never,
          note: null,
          photos: [],
          remplaceEvenement: vise === null || sorte === null ? null : { sorte, evenementId: vise.id as Id<'Evenement'> },
          detail: (type === 'recolte' ? { quantite: 5, unite: 'piece', categorie: null } : { etape, quantiteReelle: null }) as never,
        });
        // Sans la vérification « déjà fait » : deux téléphones hors ligne notent parfois deux fois la même chose.
        try {
          await porte.ecrireEnsemble([e.ordre], e.verification);
        } catch (erreur) {
          if ((erreur as Error).name === 'DejaFait' || (erreur as Error).message.includes('déjà fait')) continue;
          throw erreur;
        }
        const envoi: Ecriture = { op: 'PUT', table: 'evenement', id: e.id, donnees: Object.fromEntries(Object.entries(e.ligne).filter(([c]) => c !== 'id')) };
        await b.accepter(b.gerant, [envoi]);
        if (vise !== null) vivantes.splice(vivantes.indexOf(vise), 1);
        if (sorte !== 'annulation') vivantes.push({ id: e.id, type, etape, date, planches });
        trace.push(`${sorte ?? 'note'} ${etape ?? 'récolte'} ${date} ${planches.map((p) => (p === P1 ? 'P1' : 'P2')).join('+') || '(sans planche)'}`);

        const duTelephone = tel.lireDirect<{ reel_du: string | null; reel_au: string | null }>('SELECT reel_du, reel_au FROM occupation ORDER BY emplacement_id').map((l) => [l.reel_du, l.reel_au]);
        const duServeur = (await b.q<{ du: string | null; au: string | null }>('SELECT reel_du::text AS du, reel_au::text AS au FROM occupation WHERE serie_id = $1 ORDER BY emplacement_id::text', [s.id])).rows.map((l) => [l.du, l.au]);
        expect(duTelephone, `graine ${String(graine)} : ${trace.join(' ; ')}`).toEqual(duServeur);
        for (const [du, au] of duServeur) {
          if (au !== null) arrachees++;
          else if (du !== null) plantees++;
          else videes++;
        }
      }
      tel.fermer();
    }
    // Le tirage couvre bien les trois cas : un « rien partout » des deux côtés ne prouverait rien.
    expect(arrachees).toBeGreaterThan(30);
    expect(plantees).toBeGreaterThan(30);
    expect(videes).toBeGreaterThan(5);
  });
});
