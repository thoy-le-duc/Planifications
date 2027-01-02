/**
 * T195 : des produits phyto, des années de traitements et un stock, ajoutés à une ferme d'essai
 * (`/diagnostic/amorcer.html?…&phyto=1`). Ferme fictive, produits inventés. Sans `suivi`, aucun mouvement.
 * `amm` : les produits prennent de vrais N° AMM (base e-phy publique), ceux qui ont le plus d'usages, tous en stock.
 */
import { ajouterJours, type DateCalendaire } from '@planif/core';
import type { BaseLocale } from '@planif/sync';

export interface OptionsStock {
  readonly fermeId: string;
  readonly utilisateurId: string;
  /** 'AAAA-MM-JJ' : aujourd'hui. */
  readonly date: string;
  readonly traitements: number;
  readonly suivi: boolean;
  readonly amm?: boolean;
}

const NOMS = ['Bouillie d’essai', 'Savon noir d’essai', 'Soufre d’essai', 'Huile d’essai'];
export const PRODUITS_DU_JEU = 24;
const AMM = ['2090168', '9800336', '2130083', '2160492', '2190191', '2010023', '2210543', '2140183', '2140147', '2190538', '9700332', '2180631', '9500302', '2189993', '9900257', '2250161', '9400496', '2160841', '2090127', '2210304', '2250814', '2250789', '2060084', '2260035'];
const id = (n: number): string => `0192f0c1-1959-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const produitDuJeu = (n: number): string => id(0x1000 + n);

export async function ajouterStock(base: BaseLocale, o: OptionsStock): Promise<void> {
  const jour = (n: number): string => ajouterJours(o.date as DateCalendaire, n);
  await base.writeTransaction(async (tx) => {
    for (let n = 0; n < PRODUITS_DU_JEU; n++) {
      const h = `${jour(-700)}T08:00:00.000Z`;
      await tx.execute(
        `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, '', 3, 1, NULL, ?, ?, NULL)`,
        [produitDuJeu(n), o.fermeId, NOMS[n] ?? `Produit d’essai ${String(n + 1).padStart(2, '0')}`, o.amm === true ? (AMM[n] ?? '') : '', h, h],
      );
    }
    for (let n = 0; n < o.traitements; n++) {
      // Un traitement sur dix a été corrigé ; le quatrième produit se dose par volume de bouillie.
      const corrige = n % 10 === 9;
      const produit = n % PRODUITS_DU_JEU;
      const date = jour(-1 - (n % 600));
      await tx.execute(
        `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, emplacement_ids, photos, remplace_sorte, remplace_evenement_id, origine_id, detail, cree_le) VALUES (?, ?, 'traitement', ?, ?, ?, 'tap', '[]', '[]', ?, ?, ?, ?, ?)`,
        [
          id(0x100000 + n),
          o.fermeId,
          date,
          `${date}T${corrige ? '18' : '07'}:00:00.000Z`,
          o.utilisateurId,
          corrige ? 'correction' : null,
          corrige ? id(0x100000 + n - 1) : null,
          corrige ? id(0x100000 + n - 1) : null,
          JSON.stringify({ produitPhytoId: produitDuJeu(produit), dose: { valeur: 2, unite: produit === 3 ? 'L/hL' : 'L/ha' }, surfaceTraiteeM2: 240, cible: 'essai', operateur: '', recolteAutoriseeLe: jour(3) }),
          `${date}T18:00:00.000Z`,
        ],
      );
    }
    if (!o.suivi) return;
    for (let n = 0; n < PRODUITS_DU_JEU; n += n < 4 || o.amm === true ? 1 : 2) {
      const date = jour(n < 4 ? -40 : -500);
      await tx.execute(
        `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, mouvement_annule_id, numero_lot, note, cree_le) VALUES (?, ?, ?, ?, 5, 'L', 'achat', NULL, 'ESSAI-1', NULL, ?)`,
        [id(0x2000 + n), o.fermeId, produitDuJeu(n), date, `${date}T06:00:00.000Z`],
      );
    }
  });
}
