/**
 * T152 — les ordres qui remettent des cultures dans l'unité de leur emplacement (./convertir.ts). Une
 * série change aussi de densité : seulement si « plants par pain » (ou la densité au sol d'avant) est
 * connue ; sinon rien, et la phrase dit quoi faire.
 */
import { preparerDeclarationHorsSol, preparerRetourEnPlanche } from '@planif/core/hors-sol';
import type { OrdreEcriture, PorteDonnees, UniteImpossible } from '@planif/sync';
import { versEmplacement, versOccupation, type LigneLocale } from '../plan/calculs.ts';
import { modeDe, objetJson } from '../serie/calculs.ts';
import { grainesDe, plantsDe, serieEnPains, valeurConnue, type Ecriture } from './calculs.ts';
import { ConversionRefusee } from './convertir.ts';
import { densiteAuSol, densiteEnPains, lireAnciennes, lireHorsSol, type OccupationLue } from './donnees.ts';
import { ordre } from './ecritures.ts';
import { metresConnus, serieAuSol } from './retour.ts';

export async function convertirCultures(porte: PorteDonnees, { cultures, series, jour }: UniteImpossible): Promise<{ readonly ordres: readonly OrdreEcriture[]; readonly texte: string }> {
  const lire = <T>(sql: string, p?: readonly unknown[]): Promise<T[]> => porte.lire<T>(sql, p);
  const fermeId = String(cultures[0]?.ferme_id);
  const d = await lireHorsSol(lire, fermeId, jour);
  const anciennes = await lireAnciennes(lire, fermeId);
  const iso = new Date().toISOString();
  const ordres: OrdreEcriture[] = [];
  const places = new Map<string, LigneLocale>();
  const dits: string[] = [];

  for (const id of new Set(cultures.map((c) => c.emplacement_id))) {
    const siennes = cultures.filter((c) => c.emplacement_id === id);
    const [premiere] = siennes;
    if (premiere === undefined) continue;
    const emplacement = versEmplacement({ id, ferme_id: fermeId, zone_id: '', code: premiere.code, sorte: premiere.sorte, longueur_m: premiere.capacite_m ?? null, nombre_pains: premiere.nombre_pains ?? null });
    const occupations = siennes.map((c) => ({
      ...versOccupation(c, emplacement),
      place: typeof c.longueur_m === 'number' ? ({ unite: 'longueur', longueurM: c.longueur_m } as const) : ({ unite: 'places', nombrePlaces: Number(c.nombre_places) } as const),
    }));
    if (emplacement.sorte === 'gouttiere') {
      const r = preparerDeclarationHorsSol({ emplacements: [emplacement], pains: { [id]: emplacement.nombrePains }, occupations, aujourdhui: jour });
      if (!r.ok) throw new ConversionRefusee(r.message);
      for (const o of r.occupations) places.set(o.id, { longueur_m: null, nombre_places: o.nombrePlaces, position_m: null });
      dits.push(`${premiere.code} : ${r.occupations.map((o) => `${String(o.nombrePlaces)} pains`).join(', ')}`);
    } else {
      const connus = metresConnus(anciennes, siennes.map((c) => ({ id: c.id, pains: Number(c.nombre_places) })));
      const r = preparerRetourEnPlanche({ emplacements: [emplacement], metresConnus: connus, occupations, aujourdhui: jour });
      if (!r.ok) throw new ConversionRefusee(r.message);
      for (const o of r.occupations) places.set(o.id, { longueur_m: o.longueurM, nombre_places: null, position_m: o.positionM });
      dits.push(`${premiere.code} : ${r.occupations.map((o) => `${String(o.longueurM).replace('.', ',')} m`).join(', ')}`);
    }
  }

  for (const serieId of new Set(cultures.flatMap((c) => (typeof c.serie_id === 'string' ? [c.serie_id] : [])))) {
    const siennes = cultures.filter((c) => c.serie_id === serieId);
    // Telle qu'elle sera, une fois les ordres passés.
    const serie = series.find((x) => x.id === serieId);
    const parametres = objetJson(typeof serie?.parametres === 'string' ? serie.parametres : null);
    if (serie === undefined || parametres === null) throw new ConversionRefusee('Une de ces séries est illisible sur ce téléphone : rien n’a été écrit.');
    const [noms] = await lire<LigneLocale>('SELECT e.nom AS nom_espece, v.nom AS nom_variete FROM espece e LEFT JOIN variete v ON v.id = ? WHERE e.id = ?', [serie.variete_id ?? null, serie.espece_id]);
    const libelle = [noms?.nom_espece, noms?.nom_variete].filter((x) => typeof x === 'string').join(' ');
    const ailleurs = d.occupations.filter((o) => o.occupation.occupant.sorte === 'serie' && o.occupation.occupant.serieId === serieId && !siennes.some((c) => c.id === o.occupation.id));
    const enPains = siennes[0]?.sorte === 'gouttiere';
    if (siennes.some((c) => (c.sorte === 'gouttiere') !== enPains) || ailleurs.some((o) => (o.occupation.place.unite === 'places') !== enPains)) {
      throw new ConversionRefusee(`${libelle} occupe à la fois des gouttières et des planches : rien n’a été écrit. Mettez-les toutes en gouttière, ou toutes en planche, dans « Ma ferme », puis recommencez.`);
    }
    const colonne = enPains ? 'nombre_places' : 'longueur_m';
    const total = siennes.reduce((t, c) => t + Number(places.get(c.id)?.[colonne] ?? 0), 0) + ailleurs.reduce((t, o) => t + Number(o.avant[colonne] ?? 0), 0);
    let e: Ecriture | string;
    if (enPains) {
      const culture = { occupation: { occupant: { sorte: 'serie', serieId } }, libelle, especeId: String(serie.espece_id), nomEspece: String(noms?.nom_espece), varieteId: typeof serie.variete_id === 'string' ? serie.variete_id : null, avant: {} } as unknown as OccupationLue;
      const sienne = densiteEnPains(parametres);
      const plants = sienne === null ? valeurConnue(d, culture, plantsDe) : plantsDe(sienne);
      const graines = modeDe(parametres) === 'semis_direct' ? (sienne === null ? valeurConnue(d, culture, grainesDe) : grainesDe(sienne)) : null;
      if (plants === null) throw new ConversionRefusee(`${siennes[0]?.code ?? ''} est maintenant une gouttière et les plants par pain de ${libelle} ne sont pas connus : rien n’a été écrit. Ajoutez un itinéraire « en contenants » à cette culture, puis recommencez.`);
      e = serieEnPains(serie, libelle, total, { plants, graines });
    } else {
      const densite = densiteAuSol(parametres) ?? anciennes.densites.get(serieId) ?? densiteDeLItineraire(d, serie.itineraire_id);
      if (densite === null) throw new ConversionRefusee(`${siennes[0]?.code ?? ''} est maintenant une planche et ${libelle} n’a jamais été comptée au sol : rien n’a été écrit. Repassez-la d’abord en gouttière dans « Ma ferme ».`);
      e = serieAuSol(serie, parametres, libelle, densite, Math.round(total * 100) / 100);
    }
    if (typeof e === 'string') throw new ConversionRefusee(`${e} Rien n’a été écrit.`);
    ordres.push(ordre(e, e.apres, iso));
  }
  for (const [id, valeurs] of places) ordres.push(ordre({ table: 'occupation', id }, valeurs, iso));
  return { ordres, texte: `${dits.join(' ; ')} (l’emplacement a changé depuis : gouttière en pains, planche en mètres)` };
}

function densiteDeLItineraire(d: Awaited<ReturnType<typeof lireHorsSol>>, itineraireId: unknown) {
  const i = d.itineraires.find((x) => x.id === itineraireId);
  return i === undefined ? null : densiteAuSol({ densite: i.densite });
}
