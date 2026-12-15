-- Date d’envoi de la facture à l’administration. Non remplie pour le passé : elle n’a jamais été enregistrée.
ALTER TABLE "factures" ADD COLUMN "date_envoi" TIMESTAMP(6);
