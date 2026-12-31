/**
 * T143b — chaque mot d'une phrase qui contient un traitement est expliqué : utilisé par une ligne, ou vide de sens
 * (liste courte et fermée). Le reste est montré et bloque. Pur ; dans le doute, un mot est inexpliqué.
 */
import { nombre } from './dates.ts';
import { datesDites } from './date-phrase.ts';
import { motsDe } from './noms.ts';
import { plate, recoltesDites } from './quantites.ts';

/** « fraisiers » → fraise, « tomates » → tomate : un nom de plante, au singulier. */
export const lemme = (mot: string): string => {
  const seul = mot.length > 3 ? mot.replace(/[sx]$/, '') : mot;
  return seul.length > 5 ? seul.replace(/ier$/, 'e') : seul;
};
const cle = (mot: string): string => (/^une?$/.test(mot) ? mot : String(nombre(mot) ?? lemme(mot)));

/**
 * Mots sans contenu, liste fermée : articles, liaisons, « j'ai traité », politesses. Un mot qui change le sens
 * (« sauf », « ou », « environ », « moitié ») n'y a pas sa place.
 */
const VIDES = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux', 'a', 'en', 'dans', 'sur', 'par', 'pour', 'avec', 'contre', 'et', 'puis',
  'mon', 'ma', 'mes', 'nos', 'notre', 'j', 'je', 'ai', 'on', 'nous', 'avons', 'ont', 'il', 'elle', 'ils', 'c', 'est', 'y',
  'traite', 'traites', 'traitee', 'traitees', 'traitement', 'traitements', 'pulverise', 'pulverisation', 'applique', 'passe', 'mis', 'fait', 'dose', 'raison', 'chacun', 'chacune', 'produit',
  'bonjour', 'merci', 'voila',
].map(cle));
/** Liaisons montrées avec le morceau qu'elles introduisent : « et au savon ». */
const LIAISONS = new Set(['et', 'puis', 'au', 'aux', 'a', 'la', 'le', 'les', 'l', 'de', 'du', 'des', 'd', 'un', 'une', 'avec', 'dans', 'sur', 'pour', 'contre', 'en', 'par']);

export type Geste = 'traiter' | 'recolter' | 'planter' | 'semer' | 'arracher' | 'fait' | 'irriguer' | 'fertiliser' | 'abri' | 'observer';
/** `faible` : le mot se dit aussi d'autre chose (« ouvert la vanne ») ; ce que la phrase nomme décide avant lui. */
const VERBES: readonly { readonly geste: Geste; readonly motif: RegExp; readonly faible?: true }[] = [
  { geste: 'traiter', motif: /^(?:trait(?:e|es|ee|ees|er|ement|ements)|pulveris(?:e|es|ee|ees|er|ation)|sulfat(?:e|es|ee|ees|er|age)|applique)$/ },
  { geste: 'recolter', motif: /^(?:recolt|cueill|ramass)/ },
  { geste: 'planter', motif: /^(?:plante|plantee|plantes|plantees|planter|plantation|repique|repiquee|repiquees)$/ },
  { geste: 'semer', motif: /^(?:seme|semee|semees|semes|semer|semis)$/ },
  { geste: 'arracher', motif: /^(?:arrach|dessouch|deracin)/ },
  { geste: 'irriguer', motif: /^(?:arros(?:e|es|ee|ees|er|age|ages)|irrigu(?:e|es|ee|ees|er)|irrigations?|fertirrig\p{L}*|fertigations?)$/u },
  { geste: 'fertiliser', motif: /^(?:epand(?:u|us|ue|ues|re|age)|apport(?:e|es|ee|ees|er|s)?|fertilis\p{L}*|amend\p{L}*)$/u },
  { geste: 'observer', motif: /^(?:vu|vus|vue|vues|observ(?:e|es|ee|ees|er|ation)|constat(?:e|es|ee|er)|remarqu(?:e|ee|er)|reper(?:e|es|ee|ees|er))$/ },
  { geste: 'abri', faible: true, motif: /^(?:ouvert|ouverte|ouverts|ouvertes|ouvrir|entrouvert\p{L}*|(?:re)?ferm(?:e|es|ee|ees|er)|allum(?:e|ee|es|ees|er)|et(?:eint|einte|eints|eindre)|coup(?:e|ee|es|er))$/u },
];

/**
 * « Coupé ce matin 8 kilos », « les kiwis, rentrés hier, 12 kilos » : ces verbes disent une récolte quand la phrase a une
 * quantité récoltée et qu'aucun autre geste ne les en sépare. « Coupé le chauffage » n'en est pas une.
 */
const RECOLTE_SI_QUANTITE = /^(?:coup(?:e|ee|es|ees)|sorti(?:e|s|es)?|rentr(?:e|ee|es|ees)|ramen(?:e|ee|es|ees))$/;
const PAS_UNE_RECOLTE = /^(?:chauffages?|eau|vannes?|irrigation|arrosage|ouvrants?|portes?|voiles?|lumieres?|lampes?|aerations?|toits?|laterale?s?|lateraux|pignons?|courant|electricite)$/;

/** Un travail dont le nom dit un arrachage (« arrachage ») est le geste que dit « arraché », comme pour une pérenne ; le reste est un travail. */
export const gesteDuTravail = (nom: string | null): 'arracher' | 'fait' => (motsDe(nom ?? '').some((m) => VERBES.some((v) => v.geste === 'arracher' && v.motif.test(m))) ? 'arracher' : 'fait');

/** « désherbage » → desherb ; « éclaircissage » → eclairciss, eclairci : le travail se dit aussi par son verbe. */
export const racinesTravail = (nom: string): readonly string[] =>
  motsDe(nom)
    .filter((m) => m.length >= 4 && m !== 'planche')
    .flatMap((m) => {
      const racine = m.replace(/(?:age|ement|ation|ations|ages|e|es|s)$/, '');
      return racine.length < 3 ? [] : racine.endsWith('ciss') ? [racine, racine.slice(0, -2)] : [racine];
    });
const FORMES = /^(?:e|ee|es|ees|er|age|ages|s|t|ement|ation)?$/;

interface Mot {
  readonly mot: string;
  readonly cle: string;
  readonly debut: number;
  readonly fin: number;
  couvert: boolean;
}

/** Une partie de phrase, entre deux virgules ou « et ». */
export interface Clause {
  readonly debut: number;
  readonly fin: number;
}
interface Repere {
  readonly geste: Geste;
  readonly debut: number;
  readonly faible: boolean;
}

interface JourDevant {
  readonly debut: number;
  readonly fin: number;
  /** Le verbe qui le suit, et le geste d'avant. */
  readonly geste: Geste;
  readonly avant: Geste;
  readonly verbe: number;
  readonly doute: boolean;
}
/** Entre un jour et son verbe : « hier j'ai récolté ». */
const AUXILIAIRES = new Set(['j', 'je', 'ai', 'a', 'on', 'nous', 'avons', 'aussi', 'encore', 'et', 'puis']);

/** Un nom de la ferme, là où la phrase le dit. */
export interface NomDit {
  readonly nom: string;
  readonly debut: number;
  readonly fin: number;
}

export interface Morceau {
  /** Les mots de la phrase, avec la liaison qui les précède. */
  readonly texte: string;
  readonly debut: number;
}

/** Une phrase dont on coche les mots expliqués. */
export class Lecture {
  readonly mots: readonly Mot[];
  private readonly phrase: string;
  private readonly taches: string[] = [];
  private readonly ancres: Repere[] = [];
  /** Relus après chaque ancre ou travail ajouté. */
  private connus: readonly Repere[] | null = null;
  private readonly gestes: ReadonlySet<Geste> | null;
  /** Les parties de la phrase, dans l'ordre : « 0,2 » ne coupe rien. */
  readonly clauses: readonly Clause[];
  /** `gestes` : ceux que porte une ligne ; le verbe d'un autre n'est pas vide de sens (T143d). Absent : « traité » l'est. */
  constructor(phrase: string, gestes?: ReadonlySet<Geste>) {
    this.phrase = phrase;
    this.gestes = gestes ?? null;
    const coupes = [...plate(phrase).matchAll(/(?<!\d)[,.;:!?]|[,.;:!?](?!\d)|(?<!\p{L})(?:et|puis|ensuite)(?!\p{L})/gu)].map((m) => m.index);
    this.clauses = [0, ...coupes].map((debut, i) => ({ debut, fin: coupes[i] ?? phrase.length }));
    this.mots = [...plate(phrase).matchAll(/[\p{L}\p{N}%²]+/gu)].map((m) => ({ mot: m[0].replace(/œ/g, 'oe').replace(/æ/g, 'ae'), cle: cle(m[0].replace(/œ/g, 'oe').replace(/æ/g, 'ae')), debut: m.index, fin: m.index + m[0].length, couvert: VIDES.has(cle(m[0])) && (gestes === undefined || !VERBES.some((v) => !gestes.has(v.geste) && v.motif.test(m[0]))) }));
  }

  /** Coche tout ce que la phrase dit entre deux positions. */
  etendue(debut: number, fin: number): void {
    for (const m of this.mots) if (m.debut >= debut && m.fin <= fin) m.couvert = true;
  }

  /** Coche un nom dit en entier, partout où `ici` l'accepte (« E 1 » vaut « E1 », « tunnel deux » vaut « Tunnel 2 »). Rend ses positions. */
  nom(nom: string, ici: (debut: number) => boolean = () => true): readonly number[] {
    const voulu = motsDe(nom).map(cle).join('');
    const ou: number[] = [];
    for (let i = 0; voulu !== '' && i < this.mots.length; i++) {
      let suite = '';
      for (let j = i; j < this.mots.length && suite.length < voulu.length; j++) {
        suite += this.mots[j]?.cle ?? '';
        const debut = this.mots[i]?.debut ?? 0;
        if (suite !== voulu || !ici(debut)) continue;
        for (const m of this.mots.slice(i, j + 1)) m.couvert = true;
        ou.push(debut);
        // « pieds de tomate », « plants de fraisiers ».
        if (this.mots[i - 1]?.mot === 'de' && /^(?:pieds?|plants?|rangs?)$/.test(this.mots[i - 2]?.mot ?? '')) for (const m of this.mots.slice(i - 2, i)) m.couvert = true;
      }
    }
    return ou;
  }

  /** Où ces noms sont dits en entier, sans rien cocher ; le plus long d'abord, et à égalité le premier de la liste : chaque mot n'est qu'à un nom. */
  nomsDits(noms: readonly string[]): readonly NomDit[] {
    const pris = this.mots.map(() => false);
    const dits: NomDit[] = [];
    for (const { nom, voulu } of noms.map((x) => ({ nom: x, voulu: motsDe(x).map(cle).join('') })).filter((x) => x.voulu.length >= 2).sort((a, b) => b.voulu.length - a.voulu.length)) {
      for (let i = 0; i < this.mots.length; i++) {
        let suite = '';
        for (let j = i; j < this.mots.length && pris[j] === false && suite.length < voulu.length; j++) {
          suite += this.mots[j]?.cle ?? '';
          if (suite !== voulu) continue;
          pris.fill(true, i, j + 1);
          dits.push({ nom, debut: this.mots[i]?.debut ?? 0, fin: this.mots[j]?.fin ?? 0 });
        }
      }
    }
    return dits.sort((a, b) => a.debut - b.debut);
  }

  /** Coche la plus longue suite de mots de ce nom, dite une fois (« bouillie bordelaise » pour « Bouillie bordelaise RSR »). Rend sa position, ou null. */
  meilleure(nom: string, proches: (a: string, b: string) => boolean = (a, b) => a === b): number | null {
    const siens = motsDe(nom).map(cle);
    let meilleure: readonly number[] = [];
    let courante: number[] = [];
    for (let i = 0; i <= this.mots.length; i++) {
      const m = this.mots[i];
      if (m !== undefined && siens.some((x) => proches(m.cle, x))) courante.push(i);
      else if (m === undefined || !VIDES.has(m.cle) || m.mot === 'et' || m.mot === 'puis') {
        if (courante.length > meilleure.length) meilleure = courante;
        courante = [];
      }
    }
    for (const i of meilleure) {
      const m = this.mots[i];
      if (m !== undefined) m.couvert = true;
    }
    return this.mots[meilleure[0] ?? -1]?.debut ?? null;
  }

  /** Ce que la phrase nomme et qui dit le geste (T143d) : « compost » un apport, « vanne » une irrigation ; `sur` : même à côté d'un verbe faible. */
  ancrer(geste: Geste, debut: number, sur = false): void {
    this.connus = null;
    if (!this.ancres.some((a) => a.geste === geste && a.debut === debut)) this.ancres.push({ geste, debut, faible: !sur });
  }

  /** Les gestes dits dans chaque partie : un verbe l'emporte sur un mot faible, un geste qu'une ligne porte sur un autre. */
  private reperes(): readonly Repere[] {
    this.connus ??= this.lireReperes();
    return this.connus;
  }
  private memoJours: { readonly reperes: readonly Repere[]; readonly jours: readonly JourDevant[] } | null = null;
  /**
   * « Vendredi arrosé la 12 ce matin traité… » : un jour dit juste avant un verbe est le sien, quand le geste d'avant a
   * déjà son jour. Sinon (« arrosé la 12 hier traité… »), on ne sait pas duquel : `doute`.
   */
  private joursDevant(): readonly JourDevant[] {
    const reperes = this.reperes();
    if (this.memoJours?.reperes === reperes) return this.memoJours.jours;
    const dates = datesDites(this.phrase);
    const devant = dates.map((x) => {
      const suivant = this.mots.find((m) => m.debut >= x.fin && !AUXILIAIRES.has(m.mot));
      const verbe = reperes.find((r) => r.debut === suivant?.debut);
      return verbe !== undefined && !/[.;!?]/.test(this.phrase.slice(x.fin, verbe.debut)) ? verbe : null;
    });
    const enTete = this.finEnTete();
    const jours = dates.flatMap((x, i): readonly JourDevant[] => {
      const verbe = devant[i];
      const avant = reperes.findLast((r) => r.debut < x.debut);
      if (verbe == null || avant === undefined || /[.;!?](?!\d)/.test(this.phrase.slice(avant.debut, x.debut))) return [];
      // « arrosé la 12 hier, traité », « …, hier traité » : la virgule sépare déjà ; « …, hier, traité » ne dit rien de sûr.
      if (this.clauseA(avant.debut) === this.clauseA(x.debut) && /[,:]/.test(this.phrase.slice(x.fin, verbe.debut))) return [];
      if (this.clauseA(x.debut) === this.clauseA(verbe.debut) && this.clauseA(avant.debut) !== this.clauseA(x.debut)) return [];
      const date = dates.some((y, j) => j !== i && y.fin <= x.debut && (devant[j] === avant || y.debut >= avant.debut || y.fin <= enTete));
      return [{ debut: x.debut, fin: x.fin, geste: verbe.geste, avant: avant.geste, verbe: verbe.debut, doute: !date }];
    });
    this.memoJours = { reperes, jours };
    return jours;
  }
  /** Un jour entre deux gestes, dont on ne sait pas duquel il est : à demander pour les deux. */
  jourDouteux(geste: Geste): boolean {
    return this.joursDevant().some((x) => x.doute && x.geste !== x.avant && (x.geste === geste || x.avant === geste));
  }
  /** Où commence chaque fois que ce geste est dit : au jour dit devant lui, sinon à sa partie de phrase. */
  debutsDe(debuts: readonly number[]): readonly number[] {
    const jours = this.joursDevant();
    return [...new Set(debuts.map((v) => jours.find((x) => x.verbe === v)?.debut ?? this.clauseA(v)?.debut ?? 0))].sort((a, b) => a - b);
  }

  private lireReperes(): readonly Repere[] {
    const dits = [
      ...this.ancres,
      ...this.mots.flatMap((m): readonly Repere[] => {
        const travail = this.taches.some((t) => m.mot.startsWith(t) && (t.length >= 6 || FORMES.test(m.mot.slice(t.length))));
        const verbe = VERBES.find((v) => v.motif.test(m.mot));
        if (this.recolteDite(m)) return [{ geste: 'recolter', debut: m.debut, faible: false }];
        if (verbe !== undefined) return [{ geste: verbe.geste, debut: m.debut, faible: verbe.faible === true }];
        return travail ? [{ geste: 'fait', debut: m.debut, faible: false }] : [];
      }),
    ].sort((a, b) => a.debut - b.debut);
    const portes = dits.filter((r) => this.gestes === null || this.gestes.has(r.geste) || !dits.some((x) => this.gestes?.has(x.geste) === true && this.clauseA(x.debut) === this.clauseA(r.debut)));
    return portes.filter((r) => !r.faible || !portes.some((x) => !x.faible && this.clauseA(x.debut) === this.clauseA(r.debut)));
  }
  /** La seule règle qui dit si « coupé », « sorti », « rentré » ou « ramené » est ici une récolte. */
  private recolteDite(m: Mot): boolean {
    if (!RECOLTE_SI_QUANTITE.test(m.mot) || this.gestes?.has('recolter') !== true) return false;
    const verbe = (x: Mot): boolean => VERBES.some((v) => v.motif.test(x.mot));
    // « … et coupé hier soir le chauffage » : ce qu'il touche, jusqu'au verbe suivant ou au point.
    const suite = this.mots.slice(this.mots.indexOf(m) + 1);
    const fin = suite.findIndex((x) => verbe(x) || /[.;!?](?!\d)/.test(this.phrase.slice(m.fin, x.debut)));
    if ((fin < 0 ? suite : suite.slice(0, fin)).some((x) => PAS_UNE_RECOLTE.test(x.mot))) return false;
    return recoltesDites(this.phrase).some((q) => {
      const [debut, fin] = q.debut > m.fin ? [m.fin, q.debut] : [q.fin, m.debut];
      const entre = this.mots.filter((x) => x.debut >= debut && x.fin <= fin);
      // « Récolté 5 kilos… et rentré le tracteur » : la quantité a déjà son verbe.
      if (q.fin <= m.debut && VERBES.some((v) => v.geste === 'recolter' && this.mots.some((x) => x.debut < q.debut && v.motif.test(x.mot) && !this.mots.some((y) => y.debut > x.debut && y.debut < q.debut && verbe(y))))) return false;
      return q.unite !== null && !/[.;!?](?!\d)/.test(this.phrase.slice(debut, fin)) && !entre.some((x) => PAS_UNE_RECOLTE.test(x.mot) || VERBES.some((v) => v.motif.test(x.mot)));
    });
  }
  private clauseA(position: number): Clause | undefined {
    return this.clauses.findLast((c) => c.debut <= position);
  }

  /** Le premier geste de la même phrase, quand cette partie la commence (après un point) sans en dire un elle-même. */
  private debutDePhrase(debut: number): Repere | null {
    const point = [...this.phrase.slice(0, debut + 1).matchAll(/[.;!?](?!\d)/g)].at(-1)?.index;
    if (point === undefined) return null;
    const fin = /[.;!?](?!\d)/.exec(this.phrase.slice(point + 1));
    const dits = this.reperes().filter((r) => r.debut > point && r.debut < (fin === null ? this.phrase.length : point + 1 + fin.index));
    return dits.some((r) => r.debut < debut) ? null : (dits[0] ?? null);
  }

  /** Le geste dont parle la phrase à cet endroit : le dernier verbe de sa partie, sinon celui des parties d'avant, sinon le premier après (sauf `apres` faux). */
  gesteA(position: number, apres = true): Geste | null {
    const dits = this.reperes();
    const clause = this.clauseA(position);
    const ici = dits.filter((r) => this.clauseA(r.debut) === clause);
    const devant = apres ? this.joursDevant().find((x) => position >= x.debut && position < x.fin) : undefined;
    if (devant !== undefined) return devant.geste;
    // « … sur P2. Lundi prochain, je sème » : une phrase qui commence parle de ce qui la suit.
    if (ici.length === 0 && clause !== undefined && apres) {
      const suivant = this.debutDePhrase(clause.debut);
      if (suivant !== null) return suivant.geste;
    }
    return (ici.findLast((v) => v.debut <= position) ?? ici[0] ?? dits.findLast((v) => v.debut <= position) ?? (apres ? dits[0] : undefined))?.geste ?? null;
  }

  /**
   * L'en-tête : ce qui est dit avant le premier geste, et vaut pour tous (« hier en E1, j'ai… et… »). Il finit à la
   * virgule, ou à « j'ai » ; un jour en tête de phrase en est un (« hier récolté… »). 0 : aucun.
   */
  finEnTete(): number {
    const [premier] = this.reperes();
    const clause = premier === undefined ? undefined : this.clauseA(premier.debut);
    if (premier === undefined || clause === undefined) return 0;
    if (clause.debut > 0) return clause.debut;
    const dite = plate(this.phrase);
    const sujet = /(?<!\p{L})(?:j'ai|j'|je |on |nous )/u.exec(dite.slice(0, premier.debut));
    if (sujet !== null) return sujet.index;
    const [jour] = datesDites(this.phrase);
    return jour !== undefined && jour.fin <= premier.debut && dite.slice(0, jour.debut).trim() === '' ? jour.fin : 0;
  }

  /** Le premier point, après le premier geste ; la longueur de la phrase s'il n'y en a pas. L'en-tête ne va pas plus loin. */
  finDePhrase(): number {
    const depuis = this.reperes()[0]?.debut ?? 0;
    const point = /[.;!?](?!\d)/.exec(this.phrase.slice(depuis));
    return point === null ? this.phrase.length : depuis + point.index;
  }

  /**
   * La phrase réduite à ce qui parle de `geste`, lettre pour lettre : chaque mot appartient à un seul geste, le reste est
   * masqué. L'en-tête s'y ajoute, sauf `enTete` faux. Une observation garde aussi ce dont aucune ligne ne parle ; `avecTus` :
   * les autres gestes aussi.
   */
  partieDe(geste: Geste, presents: ReadonlySet<Geste>, enTete = true, avecTus = geste === 'observer'): string {
    const reperes = this.reperes();
    if (!reperes.some((r) => r.geste !== geste && (!avecTus || presents.has(r.geste)))) return this.phrase;
    const fin = this.finEnTete();
    // L'en-tête s'arrête avec sa phrase : « Vendredi j'ai récolté… . J'ai traité… » ne date pas le traitement.
    const partage = enTete && reperes.some((r) => r.geste === geste && r.debut < this.finDePhrase());
    let texte = this.phrase;
    for (const m of this.mots) {
      const g = this.gesteA(m.debut);
      const sien = m.debut < fin ? partage : g === null || g === geste || (avecTus && !presents.has(g));
      if (!sien) texte = texte.slice(0, m.debut) + 'ø'.repeat(m.fin - m.debut) + texte.slice(m.fin);
    }
    return texte;
  }
  /** Où ce geste est dit pour la première fois. */
  ou(geste: Geste): number | null {
    return this.reperes().find((r) => r.geste === geste)?.debut ?? null;
  }
  /** Combien de gestes différents la phrase dit. */
  nombreDeGestes(): number {
    return new Set(this.reperes().map((r) => r.geste)).size;
  }

  /** Un autre travail (« désherbage ») : son mot et ses formes (« désherbé ») sont dits, et ouvrent leur partie de phrase. */
  tache(nom: string): void {
    this.connus = null;
    for (const mot of motsDe(nom).filter((m) => m.length >= 4)) {
      const racine = mot.slice(0, 6);
      this.taches.push(racine);
      for (const m of this.mots) if (m.mot.startsWith(racine)) m.couvert = true;
    }
    for (const racine of racinesTravail(nom)) {
      this.taches.push(racine);
      for (const m of this.mots) if (m.mot.startsWith(racine) && FORMES.test(m.mot.slice(racine.length))) m.couvert = true;
    }
  }
  /** Coche ces mots, où qu'ils soient. */
  motsSeuls(mots: readonly string[]): void {
    for (const m of this.mots) if (mots.includes(m.mot) || mots.includes(m.cle)) m.couvert = true;
  }

  /** Les verbes sûrs de ces gestes, là où ils sont dits. */
  verbesDits(gestes: ReadonlySet<Geste>): readonly { readonly geste: Geste; readonly texte: string; readonly debut: number; readonly principal: boolean }[] {
    return this.mots.flatMap((m, i) => {
      const dits = this.recolteDite(m) ? (['recolter'] as const) : VERBES.filter((v) => v.faible !== true && v.motif.test(m.mot)).map((v) => v.geste);
      return dits.filter((geste) => gestes.has(geste)).map((geste) => ({ geste, texte: this.phrase.slice(m.debut, m.fin), debut: m.debut, principal: this.principal(i) }));
    });
  }
  /** « …, puis récolté », « j'ai planté » : le verbe d'un geste, pas « les asperges plantées en 2019 ». */
  private principal(i: number): boolean {
    const m = this.mots[i];
    const avant = this.mots[i - 1];
    if (m === undefined) return false;
    if (avant === undefined || /^(?:et|puis|ensuite|ai|a|avons|on|aussi|apres)$/.test(avant.mot)) return true;
    return /[,.;:!?]/.test(this.phrase.slice(avant.fin, m.debut));
  }
  /** Un travail connu dit comme un verbe (« et désherbé ») : ces mots, par leur racine. */
  travauxDits(noms: readonly string[]): readonly { readonly texte: string; readonly debut: number }[] {
    const racines = noms.flatMap(racinesTravail);
    return this.mots.flatMap((m, i) => ((this.principal(i) || /^(?:grelinette|rotobeche|herse)$/.test(m.mot)) && racines.some((x) => m.mot.startsWith(x) && FORMES.test(m.mot.slice(x.length))) ? [{ texte: this.phrase.slice(m.debut, m.fin), debut: m.debut }] : []));
  }

  /** Coche les verbes de ce geste : une ligne le porte. */
  verbes(geste: Geste): void {
    for (const m of this.mots) if (VERBES.some((v) => v.geste === geste && v.motif.test(m.mot)) || (geste === 'recolter' && this.recolteDite(m))) m.couvert = true;
  }

  /** Ce qui reste inexpliqué, d'un seul tenant quand seuls des mots vides séparent. */
  reste(): readonly Morceau[] {
    const morceaux: { debut: number; fin: number }[] = [];
    let precedent = -2;
    this.mots.forEach((m, i) => {
      if (m.couvert) return;
      const entre = precedent < 0 ? '' : this.phrase.slice(this.mots[precedent]?.fin ?? 0, m.debut);
      const suite = precedent >= 0 && (!/[,.;:!?]/.test(entre) || (/^[.,]$/.test(entre) && /\d$/.test(this.mots[precedent]?.mot ?? '') && /^\d/.test(m.mot))) && this.mots.slice(precedent + 1, i).every((x) => VIDES.has(x.cle));
      const dernier = morceaux.at(-1);
      if (suite && dernier !== undefined) dernier.fin = m.fin;
      else {
        let k = i;
        while (k > 0 && LIAISONS.has(this.mots[k - 1]?.mot ?? '') && !/[,.;:!?]/.test(this.phrase.slice(this.mots[k - 1]?.fin ?? 0, this.mots[k]?.debut ?? 0))) k--;
        morceaux.push({ debut: this.mots[k]?.debut ?? m.debut, fin: m.fin });
      }
      precedent = i;
    });
    return morceaux.map((x) => ({ debut: x.debut, texte: this.phrase.slice(x.debut, x.fin) }));
  }
}
