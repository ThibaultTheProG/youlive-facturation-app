import prisma from "@/lib/db";
import {
  DATE_LIMITE_DEFAUT,
  dateLimiteValide,
  type DateLimite,
} from "@/utils/clotureCA";

const CLE = "cloture_ca";

export async function lireDateLimite(): Promise<DateLimite> {
  const ligne = await prisma.parametres.findUnique({ where: { cle: CLE } });
  const [mois, jour] = (ligne?.valeur ?? "").split("-").map(Number);
  const limite = { mois, jour };
  return dateLimiteValide(limite) ? limite : DATE_LIMITE_DEFAUT;
}

export async function enregistrerDateLimite({ mois, jour }: DateLimite) {
  const valeur = [mois, jour].map((n) => String(n).padStart(2, "0")).join("-");
  await prisma.parametres.upsert({
    where: { cle: CLE },
    create: { cle: CLE, valeur },
    update: { valeur, updated_at: new Date() },
  });
}
