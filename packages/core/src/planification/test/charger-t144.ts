/** T144 — charge un module à créer : son absence fait échouer le test avec un message clair. */
export async function charger<T>(chemin: string, quoi: string, noms: readonly string[]): Promise<T> {
  let m: Record<string, unknown>;
  try {
    m = (await import(/* @vite-ignore */ chemin)) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`T144 à créer : ${quoi} (${chemin}) — ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  for (const n of noms) if (m[n] === undefined) throw new Error(`T144 à créer : « ${n} » dans ${quoi}`);
  return m as T;
}
