-- Réglages tenus par l'admin (premier : date limite d'ouverture du CA de l'année précédente)
CREATE TABLE "parametres" (
    "cle" VARCHAR(50) NOT NULL,
    "valeur" VARCHAR(255) NOT NULL,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parametres_pkey" PRIMARY KEY ("cle")
);
