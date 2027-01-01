/**
 * T190 — du 1er au 3 janvier, la semaine du jour a son lundi dans la saison d'avant : le formulaire propose la
 * suivante. Un essai qui doit planter « cette semaine » la choisit à la main, comme un maraîcher.
 */
import { semaineIso, type DateCalendaire } from '@planif/core';
import { expect, type Locator } from '@playwright/test';

export async function choisirSemaineEnCours(formulaire: Locator, maintenant: Date = new Date()): Promise<void> {
  const deux = (n: number): string => String(n).padStart(2, '0');
  const jour = `${String(maintenant.getFullYear())}-${deux(maintenant.getMonth() + 1)}-${deux(maintenant.getDate())}`;
  const { annee, semaine } = semaineIso(jour as DateCalendaire);
  const enCours = `${String(annee)}-W${deux(semaine)}`;
  const selecteur = formulaire.getByTestId('selecteur-semaine');
  await expect(selecteur).toBeVisible();
  if ((await selecteur.getAttribute('data-semaine')) !== enCours) await selecteur.getByRole('button', { name: 'Semaine précédente' }).click();
  await expect(selecteur).toHaveAttribute('data-semaine', enCours);
}
