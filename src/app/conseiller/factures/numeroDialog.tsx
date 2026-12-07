"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Facture } from "@/lib/types";

/** Saisie du numéro d'une facture pas encore envoyée ni payée. */
export default function NumeroDialog({
  facture,
  onClose,
  onSaved,
}: {
  facture: Facture;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [numero, setNumero] = useState(facture.numero ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/factures/${facture.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numero: numero.trim() }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Le numéro n'a pas pu être enregistré.");
      }
      toast.success("Numéro enregistré");
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-white sm:max-w-sm">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {facture.numero ? "Modifier le numéro" : "Attribuer un numéro"}
            </DialogTitle>
            <DialogDescription>
              Ce numéro figurera sur votre facture.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1">
            <Label htmlFor="numeroFacture">Numéro de la facture</Label>
            <Input
              id="numeroFacture"
              value={numero}
              maxLength={255}
              onChange={(e) => setNumero(e.target.value)}
              autoFocus
            />
          </div>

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
              disabled={submitting || !numero.trim()}
              className="cursor-pointer bg-orange-strong"
            >
              {submitting ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
