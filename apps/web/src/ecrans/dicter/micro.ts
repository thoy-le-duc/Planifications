/**
 * T105 — reconnaissance vocale du téléphone (API Web Speech). La parole devient du texte dans le champ ;
 * rien n'est envoyé d'ici. Absente (Firefox, certaines installations) : le clavier suffit.
 */
interface ResultatParole {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [i: number]: { readonly transcript: string };
}
interface EvenementParole {
  readonly results: ArrayLike<ResultatParole>;
}
interface Reconnaissance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: EvenementParole) => void) | null;
  onerror: ((e: { readonly error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Constructeur = new () => Reconnaissance;

function constructeur(): Constructeur | null {
  const w = window as unknown as { readonly SpeechRecognition?: Constructeur; readonly webkitSpeechRecognition?: Constructeur };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const microDisponible = (): boolean => constructeur() !== null;

const net = (t: string): string => t.replace(/\s+/g, ' ').trim();

/**
 * Le texte de toute l'écoute, depuis le début : morceaux finis, puis le provisoire. Certains
 * téléphones Android rendent « récolté », « récolté douze », « récolté douze kilos » comme autant de
 * morceaux finis : un morceau qui prolonge le précédent d'un mot entier le remplace (« planche 12 » ne
 * prolonge pas « planche 1 » : les deux restent).
 */
export function assembler(resultats: ArrayLike<ResultatParole>): string {
  const morceaux: string[] = [];
  for (const r of Array.from(resultats)) {
    const t = net(r[0]?.transcript ?? '');
    if (t === '') continue;
    const precedent = morceaux.at(-1);
    if (precedent !== undefined && (t.toLowerCase() === precedent.toLowerCase() || t.toLowerCase().startsWith(`${precedent.toLowerCase()} `))) morceaux[morceaux.length - 1] = t;
    else morceaux.push(t);
  }
  return morceaux.join(' ');
}

export type ErreurMicro = 'refuse' | 'reseau' | 'rien' | 'autre';

export interface Ecoute {
  readonly arreter: () => void;
  readonly abandonner: () => void;
}

export interface OptionsEcoute {
  readonly surTexte: (texte: string) => void;
  readonly surErreur: (e: ErreurMicro) => void;
  readonly surFin: () => void;
}

const ERREURS: Readonly<Record<string, ErreurMicro>> = { 'not-allowed': 'refuse', 'service-not-allowed': 'refuse', 'audio-capture': 'refuse', network: 'reseau', 'no-speech': 'rien' };

/** Ouvre le micro ; null si le téléphone refuse de le lancer. */
export function ecouter(o: OptionsEcoute): Ecoute | null {
  const C = constructeur();
  if (C === null) return null;
  const r = new C();
  r.lang = 'fr-FR';
  // Au champ, on s'arrête entre deux rangs : l'écoute continue jusqu'au tap.
  r.continuous = true;
  r.interimResults = true;
  r.onresult = (e) => {
    o.surTexte(assembler(e.results));
  };
  r.onerror = (e) => {
    if (e.error !== 'aborted') o.surErreur(ERREURS[e.error] ?? 'autre');
  };
  r.onend = () => {
    o.surFin();
  };
  try {
    r.start();
  } catch {
    return null;
  }
  return {
    arreter: () => {
      r.stop();
    },
    abandonner: () => {
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      r.abort();
    },
  };
}
