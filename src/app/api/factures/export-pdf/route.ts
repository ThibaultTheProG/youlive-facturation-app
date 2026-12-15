import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import prisma from "@/lib/db";
import { requireAdmin } from "@/lib/apiAuth";
import { chargerFactureDetaillee } from "@/lib/factureDetaillee";
import { genererPdfFacture, nomFichierFacture } from "@/lib/pdfFacture";
import { computeMontantsFacture } from "@/utils/montantsFacture";
import { runChunked } from "@/utils/sync";
import { creerZip, type FichierZip } from "@/utils/zip";

export const maxDuration = 300;

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** `AAAA-MM-JJ` à l'heure de Paris : la date imprimée sur la facture. */
const jourParis = (date: Date) =>
  date.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

const jourFrancais = (jour: string) => jour.split("-").reverse().join("/");

const sansSeparateur = (texte: string) =>
  texte.trim().replace(/[^\p{L}\p{N}-]+/gu, "-");

/**
 * GET /api/factures/export-pdf?depuis=2026-10-01[&jusqu=AAAA-MM-JJ]
 *
 * Reprise ponctuelle de l'historique pour la compta : un zip des PDF des
 * factures et avoirs **envoyés** et en vigueur, classés par mois, avec un
 * récapitulatif. La période porte sur la date de la facture : la date d'envoi
 * n'a pas été enregistrée pour le passé.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  const params = new URL(request.url).searchParams;
  const depuis = params.get("depuis") ?? "2026-10-01";
  const jusqu = params.get("jusqu") ?? jourParis(new Date());

  if (!JOUR.test(depuis) || !JOUR.test(jusqu) || depuis > jusqu) {
    return NextResponse.json(
      { error: "Période invalide : depuis et jusqu au format AAAA-MM-JJ" },
      { status: 400 }
    );
  }

  try {
    const envoyees = await prisma.factures.findMany({
      where: { statut_envoi: "envoyée", en_vigueur: true },
      select: { id: true, created_at: true, date_envoi: true },
      orderBy: [{ created_at: "asc" }, { id: "asc" }],
    });

    const retenues = envoyees.flatMap((f) => {
      const jour = f.created_at ? jourParis(f.created_at) : null;
      return jour && jour >= depuis && jour <= jusqu ? [{ ...f, jour }] : [];
    });

    if (retenues.length === 0) {
      return NextResponse.json(
        { error: "Aucune facture envoyée sur cette période" },
        { status: 404 }
      );
    }

    const documents = new Map<number, { fichier: FichierZip; ligne: Record<string, string | number> }>();

    // Une facture en échec fait échouer tout l'export : un zip incomplet
    // passerait inaperçu en compta.
    await runChunked(retenues, async ({ id, jour, date_envoi }) => {
      const detail = await chargerFactureDetaillee(id);
      if (!detail) throw new Error(`Facture ${id} introuvable`);
      const { facture } = detail;

      // Les numéros sont propres à chaque conseiller : le nom les distingue,
      // et l'identifiant lève les derniers doublons.
      const conseiller = `${facture.conseiller.nom} ${facture.conseiller.prenom}`;
      const nom = `${jour.slice(0, 7)}/${sansSeparateur(conseiller)}_${nomFichierFacture(
        facture.numero || "sans-numero"
      ).replace(/\.pdf$/, "")}_${id}.pdf`;

      const montants = computeMontantsFacture(facture, facture.conseiller);

      documents.set(id, {
        fichier: { nom, contenu: await genererPdfFacture(facture) },
        ligne: {
          date: jourFrancais(jour),
          envoi: date_envoi ? jourFrancais(jourParis(date_envoi)) : "",
          type: facture.type,
          numero: facture.numero,
          conseiller,
          ht: montants.totalHT,
          tva: montants.montantTVA,
          ttc: montants.montantTTC,
          paiement: facture.statut_paiement,
          fichier: nom,
        },
      });
    });

    const classeur = new ExcelJS.Workbook();
    const feuille = classeur.addWorksheet("Factures");
    feuille.columns = [
      { header: "Date de facture", key: "date", width: 16 },
      { header: "Date d'envoi", key: "envoi", width: 14 },
      { header: "Type", key: "type", width: 14 },
      { header: "Numéro", key: "numero", width: 28 },
      { header: "Conseiller", key: "conseiller", width: 30 },
      { header: "Montant HT", key: "ht", width: 14, style: { numFmt: "#,##0.00" } },
      { header: "TVA", key: "tva", width: 12, style: { numFmt: "#,##0.00" } },
      { header: "Montant TTC", key: "ttc", width: 14, style: { numFmt: "#,##0.00" } },
      { header: "Paiement", key: "paiement", width: 12 },
      { header: "Fichier", key: "fichier", width: 60 },
    ];
    feuille.getRow(1).font = { bold: true };

    // Remis dans l'ordre des dates : les lots se terminent dans le désordre.
    const ordonnes = retenues.map((f) => documents.get(f.id)!);
    ordonnes.forEach((d) => feuille.addRow(d.ligne));

    const zip = creerZip([
      { nom: "recapitulatif.xlsx", contenu: Buffer.from(await classeur.xlsx.writeBuffer()) },
      ...ordonnes.map((d) => d.fichier),
    ]);

    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="factures-${depuis}-au-${jusqu}.zip"`,
      },
    });
  } catch (error) {
    console.error("Erreur lors de l'export des factures en PDF :", error);
    return NextResponse.json({ error: "Erreur interne du serveur" }, { status: 500 });
  }
}
