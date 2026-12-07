/**
 * Règles d'année du chiffre d'affaires (module sans dépendance, testé, partagé
 * avec la page admin).
 *
 * L'année d'une vente est celle de la signature de l'acte authentique, mais sa
 * validation dans Apimo (honoraires encaissés) peut arriver l'année suivante :
 * l'année N-1 reste donc ouverte jusqu'à une date réglable par l'admin.
 */

/** Dernier jour (inclus) où l'année précédente reste ouverte. */
export type DateLimite = { mois: number; jour: number };

export const DATE_LIMITE_DEFAUT: DateLimite = { mois: 1, jour: 31 };

/** Jours proposés par mois, de janvier à juin (29 février exclu). */
export const JOURS_PAR_MOIS = [31, 28, 31, 30, 31, 30];

export function dateLimiteValide({ mois, jour }: DateLimite): boolean {
  return (
    Number.isInteger(mois) &&
    Number.isInteger(jour) &&
    jour >= 1 &&
    jour <= (JOURS_PAR_MOIS[mois - 1] ?? 0)
  );
}

/** L'année qu'il est temps de clôturer, ou null tant que la limite n'est pas passée. */
export function anneeACloturer(
  maintenant: Date,
  limite: DateLimite = DATE_LIMITE_DEFAUT
): number | null {
  const mois = maintenant.getUTCMonth() + 1;
  const passee =
    mois > limite.mois ||
    (mois === limite.mois && maintenant.getUTCDate() > limite.jour);
  return passee ? maintenant.getUTCFullYear() - 1 : null;
}

type Profil = { typecontrat: string | null; auto_parrain: string | null };

/**
 * Contrat et auto-parrainage à appliquer au CA d'une année : ceux du conseiller
 * pour l'année en cours, ceux figés au 1er janvier pour une année passée.
 */
export function profilDeCalcul(
  annee: number,
  anneeEnCours: number,
  historique: Profil | null | undefined,
  utilisateur: Profil
): Profil {
  return annee < anneeEnCours && historique?.typecontrat ? historique : utilisateur;
}
