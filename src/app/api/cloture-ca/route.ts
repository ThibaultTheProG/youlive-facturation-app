import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { requireAdmin } from "@/lib/apiAuth";
import { enregistrerDateLimite, lireDateLimite } from "@/lib/dateLimiteCloture";
import { dateLimiteValide } from "@/utils/clotureCA";

export const dynamic = "force-dynamic";

/** Date limite en vigueur, et état de l'année précédente. */
export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    const anneePrecedente = new Date().getUTCFullYear() - 1;
    const [limite, total, ouvertes] = await Promise.all([
      lireDateLimite(),
      prisma.historique_ca_annuel.count({ where: { annee: anneePrecedente } }),
      prisma.historique_ca_annuel.count({
        where: { annee: anneePrecedente, date_cloture: null },
      }),
    ]);
    return NextResponse.json({
      ...limite,
      anneePrecedente,
      cloturee: total > 0 && ouvertes === 0,
    });
  } catch (error) {
    console.error("Erreur lecture de la date de clôture du CA :", error);
    return NextResponse.json({ error: "Erreur interne du serveur." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  const corps = await request.json().catch(() => null);
  const limite = { mois: Number(corps?.mois), jour: Number(corps?.jour) };
  if (!dateLimiteValide(limite)) {
    return NextResponse.json(
      { error: "Choisissez une date entre le 1er janvier et le 30 juin." },
      { status: 400 }
    );
  }

  try {
    await enregistrerDateLimite(limite);
    return NextResponse.json(limite);
  } catch (error) {
    console.error("Erreur enregistrement de la date de clôture du CA :", error);
    return NextResponse.json({ error: "Erreur interne du serveur." }, { status: 500 });
  }
}
