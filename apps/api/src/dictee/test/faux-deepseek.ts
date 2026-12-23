/** T105 — faux DeepSeek sur 127.0.0.1 : garde les requêtes reçues, répond ce que le test demande. */
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RequeteRecue {
  readonly chemin: string;
  readonly methode: string;
  readonly entetes: IncomingHttpHeaders;
  readonly brut: string;
}

export interface Reponse {
  readonly statut?: number;
  /** Contenu du message (objet → JSON). */
  readonly contenu?: unknown;
  /** Corps HTTP entier, à la place de l'enveloppe de chat. */
  readonly corpsBrut?: string;
  readonly fin?: string;
  readonly delaiMs?: number;
}

export interface FauxDeepSeek {
  readonly url: string;
  readonly requetes: RequeteRecue[];
  repondre(r: Reponse): void;
  fermer(): Promise<void>;
}

export async function creerFauxDeepSeek(): Promise<FauxDeepSeek> {
  const requetes: RequeteRecue[] = [];
  let reponse: Reponse = { contenu: { actions: [] } };
  const serveur = createServer((req, res) => {
    let brut = '';
    req.setEncoding('utf8');
    req.on('data', (m: string) => {
      brut += m;
    });
    req.on('end', () => {
      requetes.push({ chemin: req.url ?? '', methode: req.method ?? '', entetes: req.headers, brut });
      const r = reponse;
      const envoyer = () => {
        if (res.destroyed) return;
        res.writeHead(r.statut ?? 200, { 'content-type': 'application/json' });
        const contenu = typeof r.contenu === 'string' ? r.contenu : JSON.stringify(r.contenu ?? { actions: [] });
        res.end(r.corpsBrut ?? JSON.stringify({ choices: [{ index: 0, finish_reason: r.fin ?? 'stop', message: { role: 'assistant', content: contenu } }] }));
      };
      if (r.delaiMs === undefined) envoyer();
      else setTimeout(envoyer, r.delaiMs).unref();
    });
  });
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${String((serveur.address() as AddressInfo).port)}`,
    requetes,
    repondre(r) {
      reponse = r;
    },
    fermer() {
      serveur.closeAllConnections();
      return new Promise((ok) => {
        serveur.close(() => {
          ok();
        });
      });
    },
  };
}
