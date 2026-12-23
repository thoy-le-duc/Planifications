/**
 * Retirer un membre, changer son rôle (T125), par un gérant de la ferme. Contrat :
 * ./test/contrat-membres.ts. Ordre des verrous : ../verrous.ts.
 *
 * Tout se décide sous verrou, rôle de l'appelant compris : le verrou de la ferme met les retraits
 * croisés l'un derrière l'autre (il reste toujours un gérant), et celui des adhésions attend les
 * envois en cours de la personne visée, dont le droit est relu FOR SHARE (sync/upload.ts). Après la
 * réponse, plus rien ne s'écrit avec l'ancien droit.
 */
import type { Id } from '@planif/core';
import { ferme, membre, ROLES_MEMBRE, utilisateur, type RoleMembre } from '@planif/db';
import { lienAcces } from '@planif/db/securite';
import { and, asc, eq, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { Contexte } from '../dependances.ts';
import { lireCorps } from '../http.ts';
import { transactionVerrouillee, type Transaction } from '../verrous.ts';
import { createurDeLaFerme, fixerCreateur, transmettreCreation } from './createur.ts';
import type { VariablesAuthentifiees } from './garde.ts';
import { estUuid } from './jetons.ts';

interface Env {
  Variables: VariablesAuthentifiees;
}

const REFUS = {
  ferme_introuvable: 404,
  reserve_au_gerant: 403,
  requete_invalide: 400,
  membre_introuvable: 404,
  createur_protege: 403,
  dernier_gerant: 409,
  successeur_requis: 409,
  successeur_invalide: 409,
} as const;
type CodeRefus = keyof typeof REFUS;
type Issue = { readonly refus: CodeRefus } | { readonly refus: null };
const FAIT: Issue = { refus: null };

interface Demande {
  readonly fermeId: string;
  readonly membreId: string;
  readonly appelant: Id<'Utilisateur'>;
  /** Nouveau rôle, ou null pour un retrait ; 'invalide' : dit après les contrôles de droit. */
  readonly role: RoleMembre | 'invalide' | null;
  readonly successeur: unknown;
}

const estRole = (v: unknown): v is RoleMembre => ROLES_MEMBRE.some((r) => r === v);

export function ajouterRoutesMembres(routes: Hono<Env>, ctx: Contexte): void {
  const { db } = ctx;

  /** Liens en attente de la ferme à révoquer : ceux qu'il a créés et, s'il part, ceux à son adresse. */
  const liensARevoquer = (fermeId: string, cible: { readonly utilisateurId: string; readonly email: string }, retrait: boolean): SQL | undefined =>
    and(
      eq(lienAcces.fermeId, fermeId),
      retrait ? or(eq(lienAcces.creePar, cible.utilisateurId), eq(lienAcces.email, cible.email)) : eq(lienAcces.creePar, cible.utilisateurId),
      isNull(lienAcces.utiliseLe),
      isNull(lienAcces.revoqueLe),
    );

  async function appliquer(d: Demande): Promise<Issue> {
    if (!estUuid(d.fermeId)) return { refus: 'ferme_introuvable' };
    const fermeId = d.fermeId.toLowerCase() as Id<'Ferme'>;
    const membreId = estUuid(d.membreId) ? d.membreId.toLowerCase() : null;
    const successeurId = estUuid(d.successeur) ? d.successeur.toLowerCase() : null;
    const maintenant = ctx.maintenant();

    return transactionVerrouillee(db, async (tx, verrous) => {
      // Étranger à la ferme : refusé sans en prendre le verrou, qui ferait attendre ses téléphones.
      const [appelantLu] = await tx
        .select({ id: membre.id })
        .from(membre)
        .where(and(eq(membre.fermeId, fermeId), eq(membre.utilisateurId, d.appelant), eq(membre.etat, 'accepte'), isNull(membre.supprimeLe)));
      if (appelantLu === undefined) return { refus: 'ferme_introuvable' };

      await verrous.fermes([fermeId]);
      const [cibleLue] =
        membreId === null
          ? []
          : await tx
              .select({ utilisateurId: membre.utilisateurId, email: utilisateur.email })
              .from(membre)
              .innerJoin(utilisateur, eq(utilisateur.id, membre.utilisateurId))
              .where(and(eq(membre.id, membreId), eq(membre.fermeId, fermeId)));
      const [successeurLu] =
        successeurId === null
          ? []
          : await tx
              .select({ utilisateurId: membre.utilisateurId })
              .from(membre)
              .where(and(eq(membre.id, successeurId), eq(membre.fermeId, fermeId)));
      if (cibleLue !== undefined) {
        // Un lien à son nom en train de servir finit avant, ou relira un membre retiré.
        await verrous.adresse(cibleLue.email);
        await verrous.liens((t) =>
          t.select({ id: lienAcces.id }).from(lienAcces).where(liensARevoquer(fermeId, cibleLue, d.role === null)).orderBy(asc(lienAcces.id)).for('update'),
        );
      }
      const comptes = [d.appelant, cibleLue?.utilisateurId, successeurLu?.utilisateurId].filter((id) => id !== undefined);
      await verrous.comptes(inArray(utilisateur.id, comptes), 'key share');
      // Tous les gérants de la ferme et les personnes en cause : ce qui suit ne bouge plus.
      const adhesions = await verrous.adhesions(and(eq(membre.fermeId, fermeId), or(eq(membre.role, 'gerant'), inArray(membre.utilisateurId, comptes))), 'update');

      const vivants = new Set(
        (
          await tx
            .select({ id: utilisateur.id })
            .from(utilisateur)
            .where(and(inArray(utilisateur.id, adhesions.map((a) => a.utilisateurId)), isNull(utilisateur.supprimeLe)))
        ).map((u) => u.id),
      );
      const [vivante] = await tx.select({ id: ferme.id }).from(ferme).where(and(eq(ferme.id, fermeId), isNull(ferme.supprimeLe)));
      const actifs = adhesions.filter((a) => a.etat === 'accepte' && a.supprimeLe === null);
      const appelant = actifs.find((a) => a.utilisateurId === d.appelant);
      if (vivante === undefined || appelant === undefined || !vivants.has(d.appelant)) return { refus: 'ferme_introuvable' };
      if (appelant.role !== 'gerant') return { refus: 'reserve_au_gerant' };
      if (d.role === 'invalide') return { refus: 'requete_invalide' };

      const cible = adhesions.find((a) => a.id === membreId && a.etat === 'accepte');
      if (cible === undefined || cibleLue === undefined) return { refus: 'membre_introuvable' };
      if (cible.supprimeLe !== null) return d.role === null ? FAIT : { refus: 'membre_introuvable' };
      if (cible.role === d.role) return FAIT;

      const createur = await createurDeLaFerme(tx, fermeId);
      // Protégé tant qu'il est gérant : revenu simple équipier, il se retire comme un autre.
      const cibleCreatrice = cible.role === 'gerant' && cible.utilisateurId === createur;
      if (d.role !== 'gerant') {
        if (cibleCreatrice && cible.utilisateurId !== d.appelant) return { refus: 'createur_protege' };
        const autresGerants = actifs.filter((a) => a.role === 'gerant' && a.id !== cible.id && vivants.has(a.utilisateurId));
        if (cible.role === 'gerant' && autresGerants.length === 0) return { refus: 'dernier_gerant' };
        if (cibleCreatrice) {
          if (d.successeur === undefined) return { refus: 'successeur_requis' };
          const successeur = autresGerants.find((a) => a.id === successeurId);
          if (successeur === undefined) return { refus: 'successeur_invalide' };
          await transmettreCreation(tx, fermeId, successeur.utilisateurId, maintenant);
        }
      }
      await fixerCreateur(tx, fermeId, maintenant);
      await tx
        .update(membre)
        .set({ ...(d.role === null ? { supprimeLe: maintenant } : { role: d.role }), modifieLe: maintenant })
        .where(eq(membre.id, cible.id));
      if (d.role !== 'gerant') await revoquerLiens(tx, liensARevoquer(fermeId, cibleLue, d.role === null), maintenant);
      return FAIT;
    });
  }

  routes.delete('/fermes/:id/membres/:membreId', async (c) => {
    const issue = await appliquer({
      fermeId: c.req.param('id'),
      membreId: c.req.param('membreId'),
      appelant: c.get('utilisateurId'),
      role: null,
      successeur: c.req.query('successeur'),
    });
    return issue.refus === null ? c.body(null, 204) : c.json({ erreur: issue.refus }, REFUS[issue.refus]);
  });

  routes.patch('/fermes/:id/membres/:membreId', async (c) => {
    const corps = await lireCorps(c);
    const role = estRole(corps?.role) ? corps.role : 'invalide';
    const membreId = c.req.param('membreId');
    const issue = await appliquer({ fermeId: c.req.param('id'), membreId, appelant: c.get('utilisateurId'), role, successeur: corps?.successeur });
    return issue.refus === null ? c.json({ membreId: membreId.toLowerCase(), role }) : c.json({ erreur: issue.refus }, REFUS[issue.refus]);
  });
}

/**
 * Révoque les liens en attente qui répondent à `condition`, après les verrous de comptes. Une ligne
 * tenue par une autre transaction est laissée : elle y est en train d'être révoquée ou utilisée, et
 * l'attendre ici, hors de l'ordre des verrous, pourrait interbloquer.
 */
export async function revoquerLiens(tx: Transaction, condition: SQL | undefined, maintenant: Date): Promise<void> {
  const libres = await tx.select({ id: lienAcces.id }).from(lienAcces).where(condition).orderBy(asc(lienAcces.id)).for('update', { skipLocked: true });
  if (libres.length > 0) await tx.update(lienAcces).set({ revoqueLe: maintenant }).where(inArray(lienAcces.id, libres.map((l) => l.id)));
}
