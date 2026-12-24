/** Tests d'acceptation T142 — la base du téléphone garde la précision de la date de plantation. */
import { describe, expect, it } from 'vitest';
import { TABLES_LOCALES } from './schema.ts';

describe('T142 schéma local', () => {
  it('plantation.precision_date est synchronisée, en texte', () => {
    const colonnes: Readonly<Record<string, string>> = TABLES_LOCALES.plantation;
    expect(colonnes.precision_date).toBe(TABLES_LOCALES.plantation.date_plantation);
  });
});
