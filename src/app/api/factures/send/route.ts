import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { computeMontantsFacture } from "@/utils/montantsFacture";
import { buildFactureAdminEmail } from "@/lib/emailFacture";
import { requireSelfOrAdmin } from "@/lib/apiAuth";
import { destinataires, sujet, baseUrl } from "@/lib/environnement";
import { adressesPour } from "@/lib/emailsConfiguration";
import { envoyerEmail } from "@/lib/email";
import { chargerFactureDetaillee } from "@/lib/factureDetaillee";
import { genererPdfFacture, nomFichierFacture } from "@/lib/pdfFacture";

export async function POST(req: Request) {
  try {
    const { factureId } = await req.json();

    if (!factureId) {
      return NextResponse.json({ error: "L'ID de la facture est requis" }, { status: 400 });
    }

    // Charger la facture et son conseiller pour composer le mail
    const facture = await prisma.factures.findUnique({
      where: { id: factureId },
      include: { utilisateurs: true, relations_contrats: true },
    });

    if (!facture) {
      return NextResponse.json({ error: "Facture introuvable" }, { status: 404 });
    }

    // Un conseiller ne peut déclencher l'envoi que de ses propres factures :
    // la route expédie un email (vers l'admin) et était appelable sans auth.
    const auth = await requireSelfOrAdmin(facture.user_id);
    if ("error" in auth) return auth.error;

    if (facture.en_vigueur !== true) {
      return NextResponse.json({ error: "Cette facture est annulée" }, { status: 409 });
    }

    // Le PDF joint part en compta : jamais sans numéro.
    if (!facture.numero?.trim()) {
      return NextResponse.json({ error: "Attribuez d'abord un numéro à la facture" }, { status: 409 });
    }

    // Générer l'URL de la facture
    const factureUrl = `${baseUrl()}/factures/${factureId}/pdf`;

    const conseiller = facture.utilisateurs;

    const montants = computeMontantsFacture(
      {
        type: facture.type,
        retrocession: facture.retrocession?.toString(),
        honoraires_agent: facture.relations_contrats?.honoraires_agent?.toString(),
        montant_honoraires: facture.montant_honoraires?.toString(),
        taux_retrocession: facture.taux_retrocession?.toString(),
        apporteur: facture.apporteur,
        apporteur_amount: facture.apporteur_amount?.toString(),
        apply_tva: facture.apply_tva,
        taux_tva: facture.taux_tva?.toString(),
        montant_tva: facture.montant_tva?.toString(),
      },
      {
        tva: conseiller?.tva,
        taux_tva: conseiller?.taux_tva?.toString(),
        tva_recrutement: conseiller?.tva_recrutement,
      }
    );

    const { subject, html, text } = buildFactureAdminEmail({
      numero: facture.numero,
      type: facture.type,
      tranche: facture.tranche,
      date: facture.created_at,
      statutPaiement: facture.statut_paiement,
      conseiller: {
        prenom: conseiller?.prenom ?? null,
        nom: conseiller?.nom ?? null,
        email: conseiller?.email ?? null,
        nomSocieteFacture: conseiller?.nom_societe_facture ?? null,
        sirenFacture: conseiller?.siren_facture ?? null,
      },
      montants,
      factureUrl,
    });

    const principaux = await adressesPour("facture_admin", "a");
    const copies = await adressesPour("facture_admin", "cc");

    // La compta (Pennylane, en copie) ne lit que les pièces jointes. Généré
    // avant l'envoi : en cas d'échec, rien ne part et la facture reste « non
    // envoyée », plutôt que d'arriver à l'administration sans son PDF.
    const detail = await chargerFactureDetaillee(facture.id);
    if (!detail) {
      return NextResponse.json({ error: "Facture introuvable" }, { status: 404 });
    }
    const pdf = await genererPdfFacture(detail.facture);

    // Configuration de l'email
    const mailOptions = {
      from: `"Application facturation" <${process.env.SMTP_FROM_EMAIL}>`,
      // Destinataires tenus dans `/admin/emails` (repli : `FACTURES_ADMIN_EMAILS`),
      // et déroutés hors production.
      to: destinataires(principaux),
      cc: copies.length ? destinataires(copies) : undefined,
      subject: sujet(subject, [...principaux, ...copies]),
      text,
      html,
      attachments: [
        {
          filename: nomFichierFacture(facture.numero),
          content: pdf,
          contentType: "application/pdf",
        },
      ],
    };

    // Envoi de l'email
    await envoyerEmail(mailOptions);

    // Marquer la facture comme envoyée uniquement si l'email est bien parti
    await prisma.factures.update({
      where: { id: factureId },
      data: { statut_envoi: 'envoyée', date_envoi: new Date() }
    });

    return NextResponse.json({ message: "Email envoyé avec succès" }, { status: 200 });
  } catch (error) {
    console.error("Erreur lors de l'envoi de l'email :", error);
    return NextResponse.json({ error: "Erreur interne du serveur." }, { status: 500 });
  }
}