/** T142 — une liste de planches (« A-08, A-09 ») : un code ne se coupe jamais en fin de ligne. */
export function Codes({ texte }: { readonly texte: string }) {
  return texte.split(' ').map((mot, i) => (
    <span key={i}>
      {i > 0 && ' '}
      <span style={{ whiteSpace: 'nowrap' }}>{mot}</span>
    </span>
  ));
}
