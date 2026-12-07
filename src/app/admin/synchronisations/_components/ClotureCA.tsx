"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { JOURS_PAR_MOIS, type DateLimite } from "@/utils/clotureCA";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin"];
const CHAMP =
  "cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#E07C24]/60";

type Reponse = DateLimite & { anneePrecedente: number; cloturee: boolean };

const lire = async (url: string): Promise<Reponse> => {
  const reponse = await fetch(url);
  if (!reponse.ok) throw new Error("Lecture impossible");
  return reponse.json();
};

/** Réglage de la date jusqu'à laquelle l'année précédente reste ouverte. */
export default function ClotureCA() {
  const { data, error, mutate } = useSWR("/api/cloture-ca", lire);
  const [saisie, setSaisie] = useState<DateLimite | null>(null);
  const [enCours, setEnCours] = useState(false);

  const valeur = saisie ?? data;
  const modifiee =
    !!saisie && !!data && (saisie.mois !== data.mois || saisie.jour !== data.jour);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saisie) return;
    setEnCours(true);
    try {
      const reponse = await fetch("/api/cloture-ca", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saisie),
      });
      if (!reponse.ok) {
        const corps = await reponse.json().catch(() => ({}));
        throw new Error(corps.error || "La date n'a pas pu être enregistrée.");
      }
      await mutate();
      setSaisie(null);
      toast.success("Date de clôture enregistrée");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-gray-900">
        Clôture du chiffre d&apos;affaires annuel
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-gray-500">
        Une vente compte dans l&apos;année de signature de l&apos;acte authentique.
        L&apos;année précédente reste mise à jour jusqu&apos;à cette date incluse,
        pour les ventes validées après le 31 décembre.
      </p>

      {error && (
        <p className="mt-3 text-sm text-red-600">
          Le réglage n&apos;a pas pu être chargé. Rechargez la page.
        </p>
      )}

      {valeur && (
        <form onSubmit={enregistrer} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-gray-500">
            Jour
            <select
              className={`${CHAMP} mt-1 block text-gray-900`}
              value={valeur.jour}
              onChange={(e) =>
                setSaisie({ mois: valeur.mois, jour: Number(e.target.value) })
              }
            >
              {Array.from({ length: JOURS_PAR_MOIS[valeur.mois - 1] }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-gray-500">
            Mois
            <select
              className={`${CHAMP} mt-1 block text-gray-900`}
              value={valeur.mois}
              onChange={(e) => {
                const mois = Number(e.target.value);
                setSaisie({
                  mois,
                  jour: Math.min(valeur.jour, JOURS_PAR_MOIS[mois - 1]),
                });
              }}
            >
              {MOIS.map((nom, i) => (
                <option key={nom} value={i + 1}>
                  {nom}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="submit"
            disabled={!modifiee || enCours}
            className="cursor-pointer bg-orange-strong"
          >
            {enCours ? "Enregistrement…" : "Enregistrer la date"}
          </Button>
        </form>
      )}

      {data && (
        <p className="mt-3 text-xs text-gray-500">
          {data.cloturee
            ? `L'année ${data.anneePrecedente} est déjà clôturée : cette date s'appliquera à la clôture de ${data.anneePrecedente + 1}.`
            : `L'année ${data.anneePrecedente} est encore ouverte.`}
        </p>
      )}
    </section>
  );
}
