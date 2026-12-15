import { useEffect, useEffectEvent, useState } from "react";
import { CircleCheck, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { DayPicker } from "react-day-picker";
import { fr } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { Label } from "@/components/ui/label";

/** Ce que le conseiller envoie : le libellé de la fenêtre en dépend. */
const NATURES = {
  facture: { envoyer: "Envoyer la facture", titre: "Facture envoyée", partie: "Elle est partie à l'administration." },
  avoir: { envoyer: "Envoyer l'avoir", titre: "Avoir envoyé", partie: "Il est parti à l'administration." },
  ajustement: { envoyer: "Envoyer l'ajustement", titre: "Ajustement envoyé", partie: "Il est parti à l'administration." },
} as const;

export default function Popin({
  factureId,
  n,
  date,
  actionType,
  a,
  amount,
  type,
  retrocession,
  onClose,
  onEnvoyer,
}: {
  factureId: number;
  n: string;
  date: string;
  actionType: string | null;
  a: string;
  amount: number;
  type: string;
  retrocession: number | string;
  onClose: () => void;
  /** Envoie la facture ; renvoie le message d'erreur, ou `null` si elle est partie. */
  onEnvoyer: () => Promise<string | null>;
}) {
  // Un avoir et un ajustement sont le même type en base : le signe les distingue.
  const nature =
    type !== "avoir" ? NATURES.facture : Number(retrocession) < 0 ? NATURES.avoir : NATURES.ajustement;

  const [numero, setNumero] = useState(n ?? "");
  const [dateCreation, setDateCreation] = useState<Date | null>(
    date ? new Date(date) : null
  );
  const [apporteur, setApporteur] = useState<string>(a ?? "non");
  const [apporteurAmount, setApporteurAmount] = useState<number>(amount ?? 0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<"saisie" | "encours" | "envoyee">("saisie");

  // La fenêtre reste le temps de l'envol et de la coche, puis se ferme seule.
  const fermer = useEffectEvent(onClose);
  useEffect(() => {
    if (envoi !== "envoyee") return;
    const minuteur = setTimeout(() => fermer(), 2200);
    return () => clearTimeout(minuteur);
  }, [envoi]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch(`/api/factures/${factureId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          numero,
          created_at: dateCreation?.toISOString(),
          apporteur,
          apporteur_amount: apporteurAmount,
        }),
      });

      if (!response.ok) {
        throw new Error("Erreur lors de la mise à jour de la facture");
      }

      if (actionType === "envoyer") {
        setEnvoi("encours");
        const echec = await onEnvoyer();
        if (echec) {
          setEnvoi("saisie");
          setError(echec);
          setSubmitting(false);
          return;
        }
        setEnvoi("envoyee");
        return;
      }

      window.open(`/factures/${factureId}/pdf`, "_blank");
      onClose();
    } catch (error) {
      console.error("Erreur lors de l'enregistrement :", error);
      setError("La facture n'a pas pu être enregistrée. Réessayez.");
      setSubmitting(false);
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    // Pendant l'envoi, la fenêtre ne se ferme pas : l'utilisateur en perdrait le résultat.
    <Dialog
      open
      onOpenChange={(open) => !open && envoi !== "encours" && onClose()}
    >
      <DialogContent
        className={`bg-white sm:max-w-sm ${envoi === "encours" ? "[&>button:last-child]:hidden" : ""}`}
      >
        {envoi !== "saisie" ? (
          <div className="py-4 text-center" aria-live="polite">
            <div
              className="relative mx-auto mb-4 h-24 w-full overflow-hidden"
              aria-hidden="true"
            >
              <Send
                className={`absolute inset-0 m-auto h-12 w-12 text-[#E07C24] ${envoi === "encours" ? "envoi-flotte" : "envoi-part"}`}
              />
              {envoi === "envoyee" && (
                <CircleCheck className="envoi-coche absolute inset-0 m-auto h-14 w-14 text-green-600" />
              )}
            </div>
            <DialogTitle className="text-center">
              {envoi === "encours" ? "Envoi en cours…" : nature.titre}
            </DialogTitle>
            <DialogDescription className="mt-2 text-center">
              {envoi === "encours"
                ? "Cela prend quelques secondes."
                : nature.partie}
            </DialogDescription>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {actionType === "voir"
                ? "Informations à renseigner"
                : nature.envoyer}
            </DialogTitle>
            <DialogDescription>
              {actionType === "voir"
                ? "Ces informations figureront sur votre facture."
                : "Vérifiez ces informations avant l'envoi."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1">
            <Label htmlFor="numero">Numéro de la facture</Label>
            <Input
              id="numero"
              value={numero}
              maxLength={255}
              onChange={(e) => setNumero(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="dateFacture">Date de la facture</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  id="dateFacture"
                  type="button"
                  variant="outline"
                  className="w-full cursor-pointer justify-start font-normal"
                >
                  {dateCreation
                    ? dateCreation.toLocaleDateString("fr-FR")
                    : "Sélectionner une date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto bg-white p-0">
                <DayPicker
                  mode="single"
                  locale={fr}
                  defaultMonth={dateCreation ?? undefined}
                  selected={dateCreation || undefined}
                  onSelect={(date) => setDateCreation(date ?? null)}
                  footer={
                    dateCreation
                      ? `Sélectionné: ${dateCreation.toLocaleDateString("fr-FR")}`
                      : "Sélectionnez une date."
                  }
                  classNames={{
                    month: `p-4`,
                    footer: `p-2`,
                    chevron: `fill-orange-strong`,
                    selected: `bg-orange-strong rounded-md`,
                  }}
                  startMonth={new Date(currentYear, 0)}
                  endMonth={new Date(currentYear, 11)}
                />
              </PopoverContent>
            </Popover>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">
              Apporteur d&apos;affaire ?
            </legend>
            <RadioGroup
              value={apporteur}
              onValueChange={setApporteur}
              className="flex gap-6"
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="oui" id="apporteur-oui" />
                <Label htmlFor="apporteur-oui">Oui</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="non" id="apporteur-non" />
                <Label htmlFor="apporteur-non">Non</Label>
              </div>
            </RadioGroup>
          </fieldset>

          {apporteur === "oui" && (
            <div className="space-y-1">
              <Label htmlFor="apporteur_amount">Montant de l&apos;apporteur</Label>
              <Input
                id="apporteur_amount"
                type="number"
                step="0.01"
                value={apporteurAmount}
                onChange={(e) => setApporteurAmount(Number(e.target.value))}
              />
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={submitting}
              className="cursor-pointer"
            >
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="cursor-pointer bg-orange-strong"
            >
              {actionType === "voir" ? "Voir le PDF" : "Envoyer"}
            </Button>
          </DialogFooter>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
