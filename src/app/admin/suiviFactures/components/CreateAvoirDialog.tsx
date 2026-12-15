"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import RadioCustom from "@/components/uiCustom/radioCustom";
import { tvaParDefaut } from "@/utils/montantsFacture";

interface ConseillerLite {
  id: number;
  prenom: string | null;
  nom: string | null;
  tva: boolean;
  taux_tva: number | null;
  tva_recrutement: boolean | null;
  nom_societe_facture: string | null;
  siren_facture: string | null;
  siren?: string;
}

const nomAffiche = (c: ConseillerLite) =>
  `${c.nom ?? ""} ${c.prenom ?? ""}`.trim();

/** Minuscules sans accents : « elise » trouve « Élise ». */
const normaliser = (texte: string) =>
  texte
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Filtre de la recherche : chaque mot saisi doit figurer dans le nom, quel que
 * soit l'ordre (« eric beau » comme « beauvois eric »). Le score de cmdk range
 * les noms qui commencent par la saisie avant les autres.
 */
const filtrerConseiller = (valeur: string, recherche: string) => {
  const nom = normaliser(valeur);
  const mots = normaliser(recherche).split(/\s+/).filter(Boolean);
  if (!mots.every((mot) => nom.includes(mot))) return 0;
  return nom.startsWith(mots[0]) ? 1 : 0.5;
};

type ObjetAvoir = "commission" | "recrutement";

const fetchConseillers = async (url: string): Promise<ConseillerLite[]> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Erreur HTTP: ${response.status}`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

interface CreateAvoirDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
}

export default function CreateAvoirDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateAvoirDialogProps) {
  // Le parent remonte ce dialogue à chaque ouverture (via une `key`), donc
  // l'état local repart de zéro sans effet de réinitialisation.
  const [userId, setUserId] = useState<string>("");
  const [montant, setMontant] = useState<string>("");
  const [motif, setMotif] = useState<string>("");
  const [objet, setObjet] = useState<ObjetAvoir>("commission");
  const [assujetti, setAssujetti] = useState<string>("non");
  const [taux, setTaux] = useState<number>(20);
  const [listeOuverte, setListeOuverte] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Liste des conseillers : SWR gère le chargement et le cache, sans effet.
  const { data: liste = [], isLoading: loadingConseillers } = useSWR<
    ConseillerLite[]
  >(open ? "/api/conseillers/get?includeInactifs=true" : null, fetchConseillers);

  const conseillers = useMemo(
    () =>
      [...liste].sort((a, b) =>
        nomAffiche(a).localeCompare(nomAffiche(b), "fr", { sensitivity: "base" })
      ),
    [liste]
  );

  const conseillerChoisi = conseillers.find((c) => String(c.id) === userId);

  // Le conseiller et l'objet de l'avoir préremplissent la TVA depuis le
  // profil : un avoir sur recrutement suit `tva_recrutement`.
  const preremplirTva = (conseiller: ConseillerLite | undefined, pour: ObjetAvoir) => {
    if (!conseiller) return;
    setAssujetti(tvaParDefaut(pour, conseiller) ? "oui" : "non");
    setTaux(conseiller.taux_tva != null ? conseiller.taux_tva : 20);
  };

  const handleConseillerChange = (value: string) => {
    setUserId(value);
    preremplirTva(conseillers.find((c) => String(c.id) === value), objet);
  };

  const handleObjetChange = (value: string) => {
    const pour: ObjetAvoir = value === "recrutement" ? "recrutement" : "commission";
    setObjet(pour);
    preremplirTva(conseillerChoisi, pour);
  };

  // Émetteur imprimé sur le PDF — même règle que `FactureAvoir`.
  const emetteur = !conseillerChoisi
    ? null
    : objet === "recrutement"
    ? {
        nom:
          conseillerChoisi.nom_societe_facture ||
          `EI ${conseillerChoisi.nom} ${conseillerChoisi.prenom}`,
        siren: conseillerChoisi.siren_facture || conseillerChoisi.siren,
      }
    : {
        nom: `${conseillerChoisi.nom} ${conseillerChoisi.prenom}`,
        siren: conseillerChoisi.siren,
      };

  const montantNum = Number(montant);
  const montantValide =
    montant.trim() !== "" && !Number.isNaN(montantNum) && montantNum !== 0;
  const isAvoir = montantValide && montantNum < 0;

  const montantTva =
    assujetti === "oui" && montantValide
      ? Number(((montantNum * taux) / 100).toFixed(2))
      : 0;
  const montantTtc = montantValide ? montantNum + montantTva : 0;

  const handleSubmit = async () => {
    setError(null);
    if (!userId) {
      setError("Veuillez sélectionner un conseiller.");
      return;
    }
    if (!montantValide) {
      setError("Veuillez saisir un montant HT non nul.");
      return;
    }
    if (motif.trim() === "") {
      setError("Veuillez saisir un motif / désignation.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/factures/avoir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: Number(userId),
          montant_ht: montantNum,
          motif: motif.trim(),
          objet,
          apply_tva: assujetti === "oui",
          taux_tva: assujetti === "oui" ? taux : null,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Erreur HTTP: ${response.status}`);
      }
      await onCreated();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const fmt = (n: number) =>
    n.toLocaleString("fr-FR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Créer un avoir / ajustement</DialogTitle>
          <DialogDescription>
            Document de régularisation manuelle, sans impact sur le CA. Montant
            HT positif = complément dû au conseiller (ajustement) ; négatif =
            trop-perçu à rembourser (avoir). Créé sans numéro et non envoyé.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Conseiller */}
          <div className="flex flex-col space-y-2">
            <Label htmlFor="avoir-conseiller">Conseiller</Label>
            <Popover open={listeOuverte} onOpenChange={setListeOuverte}>
              <PopoverTrigger asChild>
                <Button
                  id="avoir-conseiller"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={listeOuverte}
                  className={cn(
                    "w-full justify-between font-normal",
                    !conseillerChoisi && "text-muted-foreground"
                  )}
                >
                  {conseillerChoisi
                    ? nomAffiche(conseillerChoisi)
                    : loadingConseillers
                    ? "Chargement…"
                    : "Rechercher un conseiller"}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] p-0 bg-white"
                align="start"
              >
                <Command filter={filtrerConseiller}>
                  <CommandInput placeholder="Taper un nom ou un prénom…" />
                  <CommandList>
                    <CommandEmpty>Aucun conseiller trouvé</CommandEmpty>
                    <CommandGroup>
                      {conseillers.map((c) => (
                        <CommandItem
                          key={c.id}
                          value={`${nomAffiche(c)} ${c.prenom ?? ""} ${c.nom ?? ""}`}
                          onSelect={() => {
                            handleConseillerChange(String(c.id));
                            setListeOuverte(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              String(c.id) === userId ? "opacity-100" : "opacity-0"
                            )}
                          />
                          {nomAffiche(c)}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {/* Objet : décide de l'émetteur imprimé et du défaut de TVA */}
          <div className="flex flex-col space-y-2">
            <Label htmlFor="avoir-objet">Régularise</Label>
            <Select value={objet} onValueChange={handleObjetChange}>
              <SelectTrigger id="avoir-objet" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white">
                <SelectItem value="commission">
                  Des commissions — au nom du conseiller
                </SelectItem>
                <SelectItem value="recrutement">
                  Des recrutements — au nom de sa société de facturation
                </SelectItem>
              </SelectContent>
            </Select>
            {emetteur && (
              <p className="text-xs text-gray-600">
                Établi au nom de : <span className="font-semibold">{emetteur.nom}</span>
                {emetteur.siren ? ` — ${emetteur.siren}` : ""}
              </p>
            )}
          </div>

          {/* Montant HT */}
          <div className="flex flex-col space-y-2">
            <Label htmlFor="avoir-montant">Montant HT (€) — négatif pour un avoir</Label>
            <Input
              id="avoir-montant"
              type="number"
              step="0.01"
              placeholder="ex : 235.62 ou -1435.50"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
            />
          </div>

          {/* Motif */}
          <div className="flex flex-col space-y-2">
            <Label htmlFor="avoir-motif">Motif / désignation</Label>
            <textarea
              id="avoir-motif"
              rows={3}
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              placeholder="ex : Régularisation commissions mandats 2360 et 2439 (factures 13560/13561/13568)"
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
            />
          </div>

          {/* TVA */}
          <div className="flex flex-col space-y-2">
            <Label>Assujettie à la TVA</Label>
            <RadioCustom
              name="avoir_apply_tva"
              value={assujetti}
              onChange={setAssujetti}
            />
          </div>

          {assujetti === "oui" && (
            <div className="flex flex-col space-y-2">
              <Label htmlFor="avoir-taux">Taux de TVA (%)</Label>
              <Input
                id="avoir-taux"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={taux}
                onChange={(e) => setTaux(Number(e.target.value))}
              />
            </div>
          )}

          {/* Aperçu */}
          {montantValide && (
            <div className="rounded-md bg-gray-50 border p-3 text-sm space-y-1">
              <div className="font-semibold">
                {isAvoir ? "Avoir" : "Facture d'ajustement"}
              </div>
              <div>Montant HT : {fmt(montantNum)} €</div>
              {assujetti === "oui" && <div>TVA ({taux}%) : {fmt(montantTva)} €</div>}
              <div className="font-semibold">
                {isAvoir ? "À rembourser TTC" : "À régler TTC"} : {fmt(montantTtc)} €
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Annuler
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Création…" : "Créer l'avoir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
