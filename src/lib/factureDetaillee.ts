import prisma from "@/lib/db";
import { FactureDetaillee, Contact } from "@/lib/types";

/**
 * Une facture avec tout ce que ses modèles PDF impriment. Partagée par
 * `GET /api/factures/[id]` (visionneuse) et par la génération côté serveur
 * (pièce jointe du mail à l'administration), pour que les deux PDF soient
 * identiques. Aucun contrôle d'accès ici : à l'appelant de vérifier `userId`.
 */
export async function chargerFactureDetaillee(
  factureId: number
): Promise<{ facture: FactureDetaillee; userId: number | null } | null> {
  // Récupération de la facture et de la relation de vente
  const result = await prisma.factures.findUnique({
    where: {
      id: factureId
    },
    include: {
      relations_contrats: {
        include: {
          contrats: {
            include: {
              property: true
            }
          },
          utilisateurs: true // Inclure l'utilisateur associé à la relation_contrat (le filleul)
        }
      },
      remplace: { select: { numero: true } }
    }
  });

  if (!result) return null;

  // Récupérer l'utilisateur associé à la facture dans une requête séparée
  const utilisateur = result.user_id 
    ? await prisma.utilisateurs.findUnique({
        where: { id: result.user_id }
      })
    : null;

  // Récupérer le filleul (celui qui a réalisé la vente)
  const filleul = result.relations_contrats?.utilisateurs 
    ? {
        id: result.relations_contrats.utilisateurs.id,
        prenom: result.relations_contrats.utilisateurs.prenom || '',
        nom: result.relations_contrats.utilisateurs.nom || ''
      }
    : undefined;

  // Récupération des contacts associés au contrat
  const contratId = result.relations_contrats?.contrats?.id;
  
  // Récupérer les acheteurs (type 1) et les propriétaires (type 2)
  const contactsContrats = contratId ? await prisma.contacts_contrats.findMany({
    where: {
      contrat_id: contratId
    },
    include: {
      contrats: true
    }
  }) : [];

  // Récupérer les informations détaillées des contacts
  const contactIds = contactsContrats.map(cc => cc.contact_id);
  const contactsDetails = contactIds.length > 0 ? await prisma.contacts.findMany({
    where: {
      contact_apimo_id: {
        in: contactIds
      }
    }
  }) : [];

  // Séparer les acheteurs et les propriétaires
  const acheteurs: Contact[] = [];
  const proprietaires: Contact[] = [];

  for (const contactContrat of contactsContrats) {
    // Trouver les détails du contact correspondant
    const contactDetail = contactsDetails.find(c => c.contact_apimo_id === contactContrat.contact_id);
    
    if (!contactDetail) continue;
    
    const contact: Contact = {
      id: contactDetail.contact_apimo_id,
      prenom: contactDetail.prenom || '',
      nom: contactDetail.nom || '',
      email: contactDetail.email || '',
      mobile: contactDetail.mobile,
      phone: null,
      adresse: contactDetail.adresse || '',
      ville: {
        name: contactDetail.ville || '',
        zipcode: contactDetail.cp || ''
      }
    };

    // Type 1 = acheteur, Type 2 = propriétaire
    if (contactContrat.type === 1) {
      acheteurs.push(contact);
    } else if (contactContrat.type === 2) {
      proprietaires.push(contact);
    }
  }

  // Transformation des données pour le format FactureDetaillee
  const facture: FactureDetaillee = {
    id: result.id,
    type: result.type || '',
    honoraires_agent: result.relations_contrats?.honoraires_agent?.toString() || "0",
    retrocession: result.retrocession?.toString() || "0",
    statut_paiement: result.statut_paiement || '',
    statut_envoi: result.statut_envoi || 'non envoyée',
    created_at: result.created_at?.toISOString() || '',
    numero_mandat: result.relations_contrats?.contrats?.property?.numero_mandat || '',
    date_signature: result.relations_contrats?.contrats?.date_signature?.toISOString() || '',
    numero: result.numero || '',
    vat_rate: Number(result.relations_contrats?.vat_rate ?? 20),
    apporteur: result.apporteur,
    apporteur_amount: Number(result.apporteur_amount ?? 0),
    // Nouveaux champs pour les factures avec tranches
    montant_honoraires: result.montant_honoraires ? Number(result.montant_honoraires) : undefined,
    taux_retrocession: result.taux_retrocession ? Number(result.taux_retrocession) : undefined,
    tranche: result.tranche || undefined,
    montant_tva: result.montant_tva ? Number(result.montant_tva) : undefined,
    apply_tva: result.apply_tva ?? null,
    taux_tva: result.taux_tva != null ? Number(result.taux_tva) : null,
    motif: result.motif ?? null,
    objet: result.objet ?? null,
    annulee: result.en_vigueur !== true,
    annulee_le: result.annulee_le?.toISOString() ?? null,
    remplace: result.remplace_id ? { id: result.remplace_id, numero: result.remplace?.numero ?? null } : null,

    conseiller: {
      idapimo: utilisateur?.idapimo || 0,
      id: utilisateur?.id || 0,
      prenom: utilisateur?.prenom || '',
      nom: utilisateur?.nom || '',
      email: utilisateur?.email || '',
      telephone: utilisateur?.telephone || '',
      adresse: utilisateur?.adresse || '',
      mobile: utilisateur?.mobile || '',
      siren: utilisateur?.siren || '',
      tva: utilisateur?.tva || false,
      chiffre_affaires: Number(utilisateur?.chiffre_affaires || 0),
      retrocession: Number(utilisateur?.retrocession || 0),
      // Informations facture de recrutement
      nom_societe_facture: utilisateur?.nom_societe_facture || '',
      siren_facture: utilisateur?.siren_facture || '',
      adresse_facture: utilisateur?.adresse_facture || '',
      email_facture: utilisateur?.email_facture || '',
      taux_tva: utilisateur?.taux_tva ? Number(utilisateur.taux_tva) : undefined,
      tva_recrutement: utilisateur?.tva_recrutement ?? true,
    },

    contrat: {
      id: result.relations_contrats?.contrats?.id.toString() || '',
      step: 'completed',
      commission: result.relations_contrats?.contrats?.honoraires?.toString() || '0',
      date_signature: result.relations_contrats?.contrats?.date_signature?.toISOString() || ''
    },

    propriete: {
      id: result.relations_contrats?.contrats?.property?.id.toString() || '',
      adresse: result.relations_contrats?.contrats?.property?.adresse || '',
      reference: result.relations_contrats?.contrats?.property?.numero_mandat || ''
    },

    acheteurs,
    proprietaires,
    filleul
  };

  return { facture, userId: result.user_id };
}
