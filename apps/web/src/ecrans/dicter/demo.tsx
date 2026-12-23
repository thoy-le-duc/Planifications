/**
 * T105 — « Dicter » dans la démo : sans serveur ni réseau, un exemple fictif annoncé comme tel. Les
 * MOTS rendus sont écrits d'avance (comme ceux du modèle) ; le reste est vrai : le cœur les vérifie dans
 * la ferme de démonstration, l'écran les montre, « Valider » écrit sur ce téléphone. Seulement dans le
 * build de démo (./appli.tsx).
 */
import { useEffect, useState } from 'react';
import type { DateCalendaire } from '@planif/core';
import { verifierProposition, type ActionModele, type FermeDictee } from '@planif/core/dictee';
import type { FermeOuverte } from '../../donnees/etat-appli.ts';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { calculer, comparerNoms, itinerairePropose, itinerairesDe, modeDe, objetJson, semaineDe, type Bibliotheque } from '../serie/calculs.ts';
import { EcranDicter, type PlancheAVoir } from './EcranDicter.tsx';
import { lireDonnees } from './lecture.ts';

interface Exemple {
  readonly phrase: string;
  readonly actions: readonly ActionModele[];
  readonly ferme: FermeDictee;
}

function fermeDictee(bib: Bibliotheque): FermeDictee {
  const rangs = (texte: string): number | null => {
    const d = objetJson(texte)?.densite;
    const n = typeof d === 'object' && d !== null ? (d as Readonly<Record<string, unknown>>).rangsParPlanche : null;
    return typeof n === 'number' ? n : null;
  };
  return {
    zones: [...bib.zones].map(([id, nom]) => ({ id, nom })),
    emplacements: bib.planches.filter((p) => p.proposee),
    especes: bib.especes,
    varietes: bib.varietes,
    itineraires: bib.itineraires.map((i) => ({ especeId: i.especeId, varieteId: i.varieteId, rangsParPlanche: rangs(i.parametresTexte) })),
  };
}

/**
 * Une culture plantée aujourd'hui et un semis de la semaine prochaine, sur des planches libres de la
 * ferme de démonstration ; ou, avec « Dicter ici », une plantation sur cette planche (libre ou non :
 * occupée, l'écran montre le conflit et la première semaine libre).
 */
export function construireExemple(bib: Bibliotheque, aujourdhui: string, ici: string | null = null): Exemple | null {
  const libre = (especeId: string, plancheId: string, type: 'planter' | 'semer', conflitAccepte = false): boolean => {
    const espece = bib.especes.find((e) => e.id === especeId);
    const planche = bib.planches.find((p) => p.id === plancheId);
    if (espece === undefined || planche === undefined) return false;
    const culture = { especeId, varieteId: null, nomEspece: espece.nom, nomVariete: null };
    const it = itinerairePropose(itinerairesDe(bib, culture).filter((i) => (modeDe(objetJson(i.parametresTexte)) === 'semis_direct') === (type === 'semer')), semaineDe(aujourdhui));
    if (it === null) return false;
    const c = calculer(
      { bib, exclure: new Set() },
      { culture, itineraireId: it.id, parametresTexte: it.parametresTexte, ancre: type === 'semer' ? 'semis' : 'plantation', semaine: semaineDe(aujourdhui), ancreGardee: aujourdhui as DateCalendaire, emplacements: [{ id: plancheId, longueur: String(planche.longueurM) }] },
    );
    return c.manque === null && c.dates !== null && c.saisonId !== null && (conflitAccepte || (c.conflits.length === 0 && c.alertes.length === 0));
  };
  const especes = [...bib.especes].sort((a, b) => comparerNoms(a.nom, b.nom));
  const planches = bib.planches.filter((p) => p.proposee && p.sorte === 'planche');
  if (ici !== null) {
    const e = especes.find((x) => libre(x.id, ici, 'planter')) ?? especes.find((x) => libre(x.id, ici, 'planter', true));
    return e === undefined ? null : { phrase: `Ici, planté aujourd’hui : ${e.nom.toLowerCase()}.`, actions: [{ type: 'planter', espece: e.nom, decalageJours: 0, temps: 'passe' }], ferme: fermeDictee(bib) };
  }
  for (const [zoneId, nomZone] of bib.zones) {
    const ici = planches.filter((p) => p.zoneId === zoneId);
    const plantee = especes.find((e) => ici.filter((p) => libre(e.id, p.id, 'planter')).length >= 2);
    if (plantee === undefined) continue;
    const [p1, p2] = ici.filter((p) => libre(plantee.id, p.id, 'planter'));
    const semee = especes.find((e) => ici.some((p) => p !== p1 && p !== p2 && libre(e.id, p.id, 'semer')));
    const p3 = semee === undefined ? undefined : ici.find((p) => p !== p1 && p !== p2 && libre(semee.id, p.id, 'semer'));
    if (p1 === undefined || p2 === undefined) continue;
    const actions: ActionModele[] = [{ type: 'planter', espece: plantee.nom, zone: nomZone, planches: [p1.code, p2.code], decalageJours: 0, temps: 'passe' }];
    let phrase = `En ${nomZone}, planté aujourd’hui : ${plantee.nom.toLowerCase()} sur ${p1.code} et ${p2.code}`;
    if (semee !== undefined && p3 !== undefined) {
      actions.push({ type: 'semer', espece: semee.nom, zone: nomZone, planches: [p3.code], quand: 'lundi prochain', temps: 'futur' });
      phrase += `. Lundi prochain, je sème : ${semee.nom.toLowerCase()} sur ${p3.code}`;
    }
    return { phrase: `${phrase}.`, actions, ferme: fermeDictee(bib) };
  }
  return null;
}

export default function DicterDemo({ ferme, utilisateurId, ici, surVoir3d }: { readonly ferme: FermeOuverte; readonly utilisateurId: string; readonly ici: { readonly id: string; readonly nom: string } | null; readonly surVoir3d: (p: PlancheAVoir) => void }) {
  const [exemple, setExemple] = useState<Exemple | 'aucun' | null>(null);
  const { porte, fermeId } = ferme;
  useEffect(() => {
    let actif = true;
    const jour = jourDuTelephone();
    lireDonnees(porte, fermeId, jour).then(
      ({ bib }) => {
        if (actif) setExemple(construireExemple(bib, jour, ici?.id ?? null) ?? 'aucun');
      },
      (erreur: unknown) => {
        console.error('Démo : exemple de dictée impossible', erreur);
        if (actif) setExemple('aucun');
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, ici]);
  if (exemple === null) return null;
  if (exemple === 'aucun') return <p className="attente">Plus aucune planche libre pour l’exemple de dictée : touchez « Réinitialiser la démo ».</p>;
  return (
    <EcranDicter
      porte={porte}
      fermeId={fermeId}
      utilisateurId={utilisateurId}
      exemple={exemple.phrase}
      ici={ici}
      surVoir3d={surVoir3d}
      envoyer={(_, demande) => {
        const r = verifierProposition({ actions: exemple.actions }, exemple.ferme, { aujourdhui: demande.aujourdhui, ici: demande.ici ?? null });
        return Promise.resolve(r.ok ? r : { ok: false, raison: 'illisible' });
      }}
    />
  );
}
