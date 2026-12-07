import prisma from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { anneeACloturer, type DateLimite } from "./clotureCA";
import { lireDateLimite } from "@/lib/dateLimiteCloture";
import { calculRetrocession } from "./calculs";
import { SOURCES_UTILISATEUR } from "./utilisateursHistorique";

/**
 * Vérifie si une réinitialisation annuelle est nécessaire
 * Appelé au début de l'import des contrats
 */
export async function checkAndResetYearIfNeeded(): Promise<boolean> {
  const currentYear = new Date().getFullYear();

  // Vérifier si un historique non clôturé existe pour l'année en cours
  const existingCurrentYear = await prisma.historique_ca_annuel.findFirst({
    where: {
      annee: currentYear,
      date_cloture: null
    }
  });

  // Si existe, pas de reset nécessaire
  if (existingCurrentYear) {
    return false;
  }

  console.log(`🔄 Réinitialisation annuelle détectée pour ${currentYear}`);

  try {
    await prisma.$transaction((tx) => initialiserAnnee(tx, currentYear), {
      timeout: 30_000,
    });

    console.log(`✅ Réinitialisation annuelle terminée pour ${currentYear}`);
    return true;

  } catch (error) {
    console.error("❌ Erreur lors de la réinitialisation annuelle:", error);
    throw error;
  }
}

/**
 * Ouvre l'année `annee` : CA à zéro et rétrocession au taux de base. L'année
 * précédente reste ouverte (voir `cloturerAnneePrecedente`) ; son contrat et
 * son auto-parrainage sont figés ici, dans leur état de fin d'année.
 */
export async function initialiserAnnee(
  tx: Prisma.TransactionClient,
  annee: number
): Promise<void> {
  await tx.$executeRaw`
    UPDATE historique_ca_annuel h
    SET typecontrat = u.typecontrat, auto_parrain = u.auto_parrain
    FROM utilisateurs u
    WHERE u.id = h.user_id AND h.annee = ${annee - 1} AND h.date_cloture IS NULL`;

  const usersWithHistory = await tx.historique_ca_annuel.findMany({
    where: { annee: annee - 1 },
    distinct: ['user_id'],
    select: {
      user_id: true,
      utilisateurs: {
        select: {
          typecontrat: true,
          auto_parrain: true
        }
      }
    }
  });

  console.log(`📊 Création de ${usersWithHistory.length} enregistrements ${annee}`);

  await tx.historique_ca_annuel.createMany({
    data: usersWithHistory.map((u) => ({
      user_id: u.user_id,
      annee,
      chiffre_affaires: 0,
      retrocession_finale: 0,
      typecontrat: u.utilisateurs.typecontrat,
      auto_parrain: u.utilisateurs.auto_parrain
    }))
  });

  // Signature des écritures sur `utilisateurs` pour `utilisateurs_historique`
  await tx.$queryRaw`SELECT set_config('app.utilisateur_auteur', '', true), set_config('app.utilisateur_source', ${SOURCES_UTILISATEUR.reinitialisationCA}, true)`;

  // CA à zéro et retour au taux de base, en une écriture par taux
  const idsParTaux = new Map<number, number[]>();
  for (const u of usersWithHistory) {
    const taux = calculRetrocession(
      u.utilisateurs.typecontrat || "",
      0,
      u.utilisateurs.auto_parrain || undefined
    );
    idsParTaux.set(taux, [...(idsParTaux.get(taux) ?? []), u.user_id]);
  }
  for (const [retrocession, ids] of idsParTaux) {
    await tx.utilisateurs.updateMany({
      where: { id: { in: ids } },
      data: { chiffre_affaires: 0, retrocession }
    });
  }
}

/**
 * Fige l'année précédente une fois la date limite passée. À appeler APRÈS le
 * recalcul du CA, pour que le passage suivant la limite prenne les validations
 * du dernier jour.
 */
export async function cloturerAnneePrecedente(
  maintenant = new Date(),
  client: Prisma.TransactionClient = prisma,
  limite?: DateLimite
): Promise<number> {
  const annee = anneeACloturer(maintenant, limite ?? (await lireDateLimite()));
  if (annee === null) return 0;

  const { count } = await client.historique_ca_annuel.updateMany({
    where: { annee, date_cloture: null },
    data: { date_cloture: maintenant }
  });
  if (count) console.log(`📦 Clôture de ${count} enregistrements ${annee}`);
  return count;
}
