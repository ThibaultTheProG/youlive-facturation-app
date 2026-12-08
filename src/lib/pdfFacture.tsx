import { renderToBuffer } from "@react-pdf/renderer";
import FactureCommission from "@/app/factures/[id]/pdf/FactureCommission";
import FactureRecrutement from "@/app/factures/[id]/pdf/FactureRecrutement";
import FactureAvoir from "@/app/factures/[id]/pdf/FactureAvoir";
import { FactureDetaillee } from "@/lib/types";

/**
 * PDF d'une facture généré côté serveur, avec les mêmes modèles que la
 * visionneuse `/factures/[id]/pdf`. Les modèles tournent donc aussi sur Vercel
 * (locale et fuseau du serveur) : toute date doit y être formatée en précisant
 * `"fr-FR"` et `timeZone`.
 */
export function genererPdfFacture(facture: FactureDetaillee): Promise<Buffer> {
  const Modele =
    facture.type === "commission"
      ? FactureCommission
      : facture.type === "avoir"
        ? FactureAvoir
        : FactureRecrutement;

  // Appelé comme une fonction : `renderToBuffer` attend l'élément `<Document>`.
  return renderToBuffer(Modele({ facture }));
}

/** `Facture-<numéro>.pdf`, sans les caractères qu'un nom de fichier refuse. */
export function nomFichierFacture(numero: string): string {
  return `Facture-${numero.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-")}.pdf`;
}
