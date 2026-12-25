/**
 * T143b — chaque mot d'une phrase qui contient un traitement est expliqué : utilisé par une ligne, ou vide de sens
 * (liste courte et fermée). Le reste est montré et bloque. Pur ; dans le doute, un mot est inexpliqué.
 */
import { nombre } from './dates.ts';
import { motsDe } from './noms.ts';
import { plate } from './quantites.ts';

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

export type Geste = 'traiter' | 'recolter' | 'planter' | 'semer' | 'arracher' | 'fait';
const VERBES: readonly { readonly geste: Geste; readonly motif: RegExp }[] = [
  { geste: 'traiter', motif: /^(?:trait(?:e|es|ee|ees|er|ement|ements)|pulveris(?:e|es|ee|ees|er|ation)|applique)$/ },
  { geste: 'recolter', motif: /^(?:recolt|cueill|ramass)/ },
  { geste: 'planter', motif: /^(?:plante|plantee|plantes|plantees|planter|plantation|repique|repiquee|repiquees)$/ },
  { geste: 'semer', motif: /^(?:seme|semee|semees|semes|semer|semis)$/ },
  { geste: 'arracher', motif: /^arrach/ },
];

interface Mot {
  readonly mot: string;
  readonly cle: string;
  readonly debut: number;
  readonly fin: number;
  couvert: boolean;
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
  constructor(phrase: string) {
    this.phrase = phrase;
    this.mots = [...plate(phrase).matchAll(/[\p{L}\p{N}%²]+/gu)].map((m) => ({ mot: m[0], cle: cle(m[0]), debut: m.index, fin: m.index + m[0].length, couvert: VIDES.has(cle(m[0])) }));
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

  /** Le geste dont parle la phrase à cet endroit : le dernier verbe dit avant, sinon le premier après. */
  gesteA(position: number): Geste | null {
    const dits = this.mots.flatMap((m): { readonly geste: Geste; readonly debut: number }[] => {
      const verbe = VERBES.find((v) => v.motif.test(m.mot));
      return verbe !== undefined ? [{ geste: verbe.geste, debut: m.debut }] : this.taches.some((t) => m.mot.startsWith(t)) ? [{ geste: 'fait', debut: m.debut }] : [];
    });
    return (dits.findLast((v) => v.debut <= position) ?? dits[0])?.geste ?? null;
  }
  /** Un autre travail (« désherbage ») : son mot et ses formes (« désherbé ») sont dits, et ouvrent leur partie de phrase. */
  tache(nom: string): void {
    for (const mot of motsDe(nom).filter((m) => m.length >= 4)) {
      const racine = mot.slice(0, 6);
      this.taches.push(racine);
      for (const m of this.mots) if (m.mot.startsWith(racine)) m.couvert = true;
    }
  }
  /** Coche ces mots, où qu'ils soient. */
  motsSeuls(mots: readonly string[]): void {
    for (const m of this.mots) if (mots.includes(m.mot) || mots.includes(m.cle)) m.couvert = true;
  }

  /** Coche les verbes de ce geste : une ligne le porte. */
  verbes(geste: Geste): void {
    for (const m of this.mots) if (VERBES.some((v) => v.geste === geste && v.motif.test(m.mot))) m.couvert = true;
  }

  /** Ce qui reste inexpliqué, d'un seul tenant quand seuls des mots vides séparent. */
  reste(): readonly Morceau[] {
    const morceaux: { debut: number; fin: number }[] = [];
    let precedent = -2;
    this.mots.forEach((m, i) => {
      if (m.couvert) return;
      const entre = precedent < 0 ? '' : this.phrase.slice(this.mots[precedent]?.fin ?? 0, m.debut);
      const suite = precedent >= 0 && !/[,.;:!?]/.test(entre) && this.mots.slice(precedent + 1, i).every((x) => VIDES.has(x.cle));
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
