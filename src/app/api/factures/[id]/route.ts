import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { Prisma } from "@prisma/client";
import { chargerFactureDetaillee } from "@/lib/factureDetaillee";
import { requireSelfOrAdmin } from "@/lib/apiAuth";
import { tvaParDefaut } from "@/utils/montantsFacture";

export async function GET(request: Request) {
  try {
    // Récupérer l'URL actuelle et extraire l'ID à partir de `searchParams`
    const url = new URL(request.url);
    const factureIdParam = url.pathname.split("/").pop(); // Récupérer l'ID depuis l'URL

    if (!factureIdParam) {
      return NextResponse.json(
        { error: "ID de facture manquant" },
        { status: 400 }
      );
    }

    const factureId = Number(factureIdParam);

    if (isNaN(factureId)) {
      return NextResponse.json(
        { error: "ID de facture invalide" },
        { status: 400 }
      );
    }

    const chargee = await chargerFactureDetaillee(factureId);

    if (!chargee) {
      return NextResponse.json(
        { error: "Facture introuvable" },
        { status: 404 }
      );
    }

    // Contrôle de propriété : sans ça, incrémenter l'ID dans l'URL suffisait à
    // lire la facture de n'importe quel conseiller (identité, SIREN, montants).
    const auth = await requireSelfOrAdmin(chargee.userId);
    if ("error" in auth) return auth.error;

    return NextResponse.json(chargee.facture);
  } catch (error) {
    console.error("Erreur lors de la récupération de la facture :", error);
    return NextResponse.json(
      { error: "Erreur interne du serveur" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const url = new URL(request.url);
    const factureIdParam = url.pathname.split("/").pop();

    if (!factureIdParam) {
      return NextResponse.json(
        { error: "ID de facture manquant" },
        { status: 400 }
      );
    }

    const factureId = Number(factureIdParam);

    if (isNaN(factureId)) {
      return NextResponse.json(
        { error: "ID de facture invalide" },
        { status: 400 }
      );
    }

    const {
      statut_paiement,
      numero,
      created_at,
      apporteur,
      apporteur_amount,
      apply_tva,
      taux_tva,
    } = await request.json();

    const proprietaire = await prisma.factures.findUnique({
      where: { id: factureId },
      select: { user_id: true, en_vigueur: true },
    });

    if (!proprietaire) {
      return NextResponse.json(
        { error: "Facture introuvable" },
        { status: 404 }
      );
    }

    const auth = await requireSelfOrAdmin(proprietaire.user_id);
    if ("error" in auth) return auth.error;
    const estAdmin = auth.user.role === "admin";

    // Une facture annulée est figée : ni numéro, ni statut, ni TVA.
    if (proprietaire.en_vigueur !== true) {
      return NextResponse.json(
        { error: "Cette facture est annulée et ne peut plus être modifiée" },
        { status: 409 }
      );
    }

    // Le statut de paiement et le paramétrage TVA de la facture sont pilotés
    // depuis le back-office : un conseiller ne peut pas se déclarer payé ni
    // modifier la TVA appliquée à sa propre facture.
    if (!estAdmin && (statut_paiement !== undefined || apply_tva !== undefined || taux_tva !== undefined)) {
      return NextResponse.json(
        { error: "Accès refusé" },
        { status: 403 }
      );
    }



    // // Vérifier les données à mettre à jour
    // if (!numero && !created_at) {
    //   console.error("Aucune donnée à mettre à jour");
    //   return NextResponse.json(
    //     { error: "Aucune donnée à mettre à jour" },
    //     { status: 400 }
    //   );
    // }

    // Construire l'objet de mise à jour pour Prisma
    const updateData: Prisma.facturesUpdateInput = {
      updated_at: new Date(),
    };

    if (statut_paiement) {
      updateData.statut_paiement = statut_paiement;
      if (statut_paiement === "payé") {
        updateData.date_paiement = new Date();
      } else {
        updateData.date_paiement = null;
      }
    }
    if (numero) updateData.numero = numero;
    if (created_at) updateData.created_at = new Date(created_at);
    if (apporteur) updateData.apporteur = apporteur;
    if (apporteur_amount) updateData.apporteur_amount = apporteur_amount;

    const tvaTouched = apply_tva !== undefined || taux_tva !== undefined;
    if (tvaTouched) {
      const current = await prisma.factures.findUnique({
        where: { id: factureId },
        select: {
          type: true,
          retrocession: true,
          user_id: true,
          utilisateurs: {
            select: { tva: true, taux_tva: true, tva_recrutement: true },
          },
        },
      });

      if (!current) {
        return NextResponse.json(
          { error: "Facture introuvable" },
          { status: 404 }
        );
      }

      const nextApply =
        apply_tva === undefined
          ? null
          : apply_tva === null
          ? null
          : Boolean(apply_tva);
      const nextTaux =
        taux_tva === undefined
          ? null
          : taux_tva === null || taux_tva === ""
          ? null
          : Number(taux_tva);

      updateData.apply_tva = nextApply;
      updateData.taux_tva = nextTaux;

      const effectiveApply =
        nextApply ?? tvaParDefaut(current.type, current.utilisateurs ?? {});
      const effectiveTaux =
        nextTaux ??
        (current.utilisateurs?.taux_tva
          ? Number(current.utilisateurs.taux_tva)
          : 20);
      const base = current.retrocession ? Number(current.retrocession) : 0;

      updateData.montant_tva = effectiveApply
        ? Number(((base * effectiveTaux) / 100).toFixed(2))
        : 0;
    }

    const result = await prisma.factures.update({
      where: {
        id: factureId,
      },
      data: updateData,
      select: {
        id: true,
        statut_paiement: true,
        numero: true,
        created_at: true,
      },
    });

    return NextResponse.json(
      {
        message: "Mise à jour effectuée avec succès",
        updatedData: result,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Erreur lors de la mise à jour de la facture :", error);
    
    // Gestion spécifique de l'erreur Prisma pour facture non trouvée
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return NextResponse.json(
        { error: "Facture introuvable ou non mise à jour" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { error: "Erreur interne du serveur" },
      { status: 500 }
    );
  }
}
