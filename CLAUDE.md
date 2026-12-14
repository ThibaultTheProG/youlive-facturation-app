# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev          # Start dev server with Turbopack
pnpm build        # Build for production
pnpm start        # Start production server
pnpm lint         # Run ESLint
pnpm vercel-build # Used by Vercel: prisma generate && next build
```

Database migrations:
```bash
npx prisma migrate dev    # Create and apply a migration
npx prisma generate       # Regenerate Prisma client after schema changes
npx prisma studio         # Open Prisma Studio GUI
```

Tests : `pnpm test` (`node --test`), limité à `src/utils/decoupageSeuil.test.ts` et `src/utils/clotureCA.test.ts`.

## Travailler en préproduction

Le développement se fait sur la branche git `preprod` et sur la branche Neon `Preproduction`
(`br-royal-pine-b1mmspwb`, endpoint `ep-square-lake`). **Depuis le 08/09/2026, c'est elle que
vise le `DATABASE_URL` du `.env`** : une commande Prisma lancée sans préfixe s'adresse à la
préproduction. L'URL de production est reléguée sous `PROD_DATABASE_URL`, et ne se vise qu'en la
nommant — le geste devient délibéré :

```bash
DATABASE_URL="$(grep -m1 '^PROD_DATABASE_URL=' .env | cut -d= -f2-)" npx prisma migrate status
```

Le serveur de développement se lance donc simplement, et vise la préproduction :

```bash
pnpm dev
```

`pnpm dev:preprod` reste équivalent : depuis l'inversion, il substitue à `DATABASE_URL` une URL
qui est déjà la sienne. Il est conservé parce que la documentation et d'anciens mémos s'y
adossent.

**Le code ne lit ni `PREPROD_DATABASE_URL` ni `PROD_DATABASE_URL`.** `src/lib/db.ts` ne connaît
que `DATABASE_URL` ; les deux autres ne sont que des endroits où ranger une URL dans le `.env`,
d'où un script ou une commande va la chercher.

Cette extraction passe par `grep` sur le `.env` et non par `"$PROD_DATABASE_URL"` : le `.env`
n'est pas chargé dans le shell, l'expansion donnerait une chaîne vide — et une chaîne vide, pour
Prisma, c'est le `DATABASE_URL` par défaut. Viser la production par une variable non expansée
reviendrait donc silencieusement à viser la préproduction, ou l'inverse le jour où le défaut
rechange. Toujours la forme `$(grep -m1 …)`.

Sur Vercel, la branche `preprod` est reliée à l'environnement personnalisé **staging**. Là, pas de
`PREPROD_DATABASE_URL` : c'est le `DATABASE_URL` **de cet environnement** qui porte l'URL de
préproduction. Vercel isole les variables par environnement, c'est lui qui joue le rôle du script.

### Ouvrir psql sur l'une des deux branches

```bash
./scripts/psql-preprod.sh -tAc 'SELECT count(*) FROM factures'
./scripts/psql-prod.sh -v ON_ERROR_STOP=1 -f /tmp/correction.sql
```

Deux scripts et non un seul avec un argument : **la cible se lit dans le nom de la commande**, et
c'est tout l'objet du détour. Ils délèguent à `scripts/lib/psql-cible.sh`, qui applique la règle
d'extraction `$(grep -m1 …)` ci-dessus, annonce sur `stderr` la branche et l'hôte joints, et ajoute
`sslrootcert=system` **aux seules URL en `sslmode=verify-*`** — `~/.postgresql/root.crt` n'existe
pas sur la machine de Thibault, et sous `sslmode=require` (l'URL de préproduction) psql refuse la
combinaison.

Les deux sont autorisés dans `.claude/settings.local.json`, ce qui évite une invite à chaque
requête. La facturation étant propriétaire du schéma `public`, y écrire est son métier ; mais sur
la production, lire les lignes visées avant tout `UPDATE`/`DELETE` et préférer une transaction
explicite.

### Emails : déroutage hors production (obligatoire)

`src/lib/environnement.ts` est le **point d'entrée unique** de tout comportement dépendant de
l'environnement. Ne jamais relire `VERCEL_ENV` ailleurs (même règle que `devAuth.ts`).

- `estProduction()` — vrai **uniquement** si `VERCEL_ENV === "production"`. `NODE_ENV` ne convient
  pas : Vercel le fixe à `"production"` sur *tous* les déploiements, staging compris.
- `destinataires(voulus)` — la liste demandée en production, l'adresse de déroutage partout
  ailleurs (`EMAIL_REDIRECTION`, à défaut `thibault.tuffin@youlive-immobilier.fr`).
- `sujet(sujetVoulu, voulus)` — préfixe hors production par `[staging → destinataires réels]`,
  sans quoi un email dérouté est indiscernable d'un email correctement adressé.
- `emailsAdminFactures()` — `FACTURES_ADMIN_EMAILS` (liste séparée par des virgules), à défaut
  `SMTP_TO_EMAIL`. Les adresses des destinataires admin ne sont plus en dur dans le code.
- `emailsCopieClub99()` — les destinataires admin, plus `CLUB99_EMAILS_COPIE` (liste séparée par
  des virgules, sans doublon) : la copie du mail « club des 99 % ».
- `baseUrl()` — racine des liens composés dans les emails, **sans slash final**. Prend
  `NEXT_PUBLIC_BASE_URL` si définie (la production), sinon `VERCEL_BRANCH_URL` — l'alias stable
  de la branche déployée, ce qui dispense `staging` de toute variable d'URL — sinon localhost.
  Ne jamais composer une URL d'email à partir de `NEXT_PUBLIC_BASE_URL` directement : un slash
  final donnerait `https://x//chemin`, que les navigateurs lisent comme une URL
  *protocol-relative*, et `VERCEL_URL` désigne un déploiement précis qui change à chaque push.

**Destinataires et copies paramétrables** (depuis le 22/10/2026) : l'admin tient, depuis
`/admin/emails`, les adresses `a` (destinataires) et `cc` (copie) de chaque email, dans la table
`emails_destinataires`. Les événements se déclarent dans `src/lib/emailsEvenements.ts` (module
client-safe, partagé avec la page) ; la lecture passe par `adressesPour(evenement, mode)` de
`src/lib/emailsConfiguration.ts` (cache de 15 s : le cron envoie un email par facture), dont le
résultat va **dans** `destinataires()` et `sujet()`, jamais à la place. Le destinataire principal
d'un email adressé à un conseiller reste calculé par le code. Repli : tant qu'un couple
(`facture_admin`/`a`, `club99`/`cc`) n'a aucune adresse en base, `FACTURES_ADMIN_EMAILS` et
`CLUB99_EMAILS_COPIE` restent en vigueur — retirer la dernière adresse les rétablit. Un nouvel
email se déclare dans `EVENEMENTS_EMAIL`.

Le défaut est délibérément sûr : il faut une production explicite pour écrire à de vraies
personnes. **Tout nouvel envoi d'email doit passer par `destinataires()` et `sujet()`**, et
s'expédier par `envoyerEmail` de `src/lib/email.ts`, seul transporteur SMTP de l'application
(depuis le 23/11/2026 ; ne pas recréer de `nodemailer.createTransport` ailleurs, ni réintroduire
`tls.rejectUnauthorized: false`). Les quatre envois existants : invitation (`sendInvitationEmail`,
→ le conseiller), notification de facture (`sendNotificationFacture`, appelée par
`/api/factures/create`, → le conseiller, une par facture du cron nocturne), `/api/factures/send`
(→ l'administration) et `/api/contrats` (mail « club des 99 % » via
`sendEmailClub99`, → le conseiller, administration en copie, une fois par an au franchissement des
70 000 € ; marqueur `historique_ca_annuel.email_club99_envoye_le`, posé après envoi réussi — la
migration l'a pré-rempli pour ceux déjà au-dessus du seuil, d'où aucun envoi rétroactif).

`JWT_SECRET` et `CRON_SECRET` **doivent différer entre staging et production** : partagés, un
cookie `authToken` ou un jeton `set-password` émis par staging serait valide en production.

**PDF joint à `/api/factures/send`** : la facture part en pièce jointe (la compta la collecte), générée
par `genererPdfFacture` (`src/lib/pdfFacture.tsx`) avec les modèles de la visionneuse, à partir de
`chargerFactureDetaillee` (`src/lib/factureDetaillee.ts`). Les modèles de `src/app/factures/[id]/pdf/`
tournent donc aussi côté serveur : pas de `"use client"`, pas d'API navigateur, et toute date formatée
avec `"fr-FR"` et `timeZone`. La route refuse une facture sans numéro, et rien ne part si le PDF échoue.

**Export de l'historique** : `GET /api/factures/export-pdf?depuis=AAAA-MM-JJ&jusqu=…` (admin) rend un
zip des PDF des factures et avoirs envoyés, classés par mois, avec un récapitulatif. La période porte
sur la date de facture : `factures.date_envoi` n'est remplie que depuis le 14/12/2026.

## Mémoire commune : le vault Youlive

Les trois projets Youlive (facturation, avis de valeur, dashboard) partagent un vault Obsidian,
`../youlive-vault`, qui porte le contrat, les notes transverses et la mémoire de Claude. Son
guide est importé ci-dessous : il dit ce qui s'y écrit et comment.

@../youlive-vault/CLAUDE.md

## Cette base est partagée avec une seconde application

L'application **avis de valeur** (`../avis_de_valeur/avisdevaleur`) vit dans la même base
`facturation`, sur son propre schéma `avis_de_valeur`. Elle lit `public.utilisateurs` — et rien
d'autre de `public` — pour authentifier les conseillers, la facturation restant la source de
vérité unique des comptes, des rôles et des mots de passe.

Le contrat entre les deux applications est dans `../youlive-vault/Contrat/`, importé ci-dessous. C'est le seul
endroit où ce que l'une doit savoir de l'autre est écrit : deux sessions Claude ne partagent ni
conversation ni mémoire.

@../youlive-vault/Contrat/UTILISATEURS.md
@../youlive-vault/Contrat/SCHEMAS_ET_ROLES.md
@../youlive-vault/Contrat/EVOLUTIONS.md

Ce que cela impose ici, concrètement :

- **Onze colonnes de `utilisateurs` sont sous contrat** (voir `UTILISATEURS.md`). En ajouter est
  libre ; en renommer, retyper ou supprimer une casse l'autre application — y compris élargir un
  `VarChar(50)`, qui ne casse rien à l'exécution mais fait échouer sa vérification de schéma.
  Séquencer selon la règle d'ordre du contrat, et inscrire le changement dans `EVOLUTIONS.md`.
- **Ne pas activer `multiSchema`** dans le datasource sans relire `SCHEMAS_ET_ROLES.md` : Prisma
  ne voit aujourd'hui que `public`, et c'est ce qui garde le schéma voisin hors de sa portée.
- **L'historique `prisma/migrations` décrit à nouveau la base** (rebaselé le 08/09/2026). Il
  s'arrêtait au 12/03/2025 alors que la base avait continué d'évoluer par `db push` ; la migration
  `20260908191913_rebaseline_etat_reel` comble l'écart. Elle est **descriptive** : marquée
  appliquée sur les deux branches par `migrate resolve`, jamais exécutée, et elle échouerait si on
  l'exécutait (un `ADD COLUMN … NOT NULL` sans `DEFAULT` sur une table peuplée). Ne pas la rejouer,
  ne pas la réécrire.
- **`prisma migrate dev` ne s'adresse jamais à `ep-odd-river`.** La dérive qui faisait proposer un
  `migrate reset` — lequel supprime le schéma `public` en entier — a disparu, et le `DATABASE_URL`
  par défaut vise désormais la préproduction. Le garde-fou reste : vérifier la cible avant, et ne
  jamais accepter un reset proposé contre la production. Pour une migration destinée à la
  production, écrire le `migration.sql` puis appliquer par `prisma migrate deploy`, qui ne propose
  jamais de reset.


## Architecture

### Stack
- **Next.js 16** (App Router) with TypeScript and Turbopack
- **Prisma 7** with `@prisma/adapter-pg` (PostgreSQL via `pg` Pool) — see `src/lib/db.ts`
- **Tailwind CSS v4** + **shadcn/ui** components in `src/components/ui/`
- **@react-pdf/renderer** for client-side PDF generation
- **SWR** for data fetching in client components
- **JWT** (via `jose`) stored in `authToken` cookie, 1h expiry, two roles: `admin` and `conseiller`

### Authentication & Routing
The Next.js middleware is split across two files:
- `src/proxy.ts` — the actual middleware logic (auth check, role-based redirects)
- `middleware.config.mjs` — exports the `config` with `matcher` patterns

Auth is handled in `src/lib/auth.ts`. Le bypass `NEXT_PUBLIC_AUTH_DISABLED=true` (dev/test) passe **exclusivement** par `src/lib/devAuth.ts` (`isAuthDisabled()` / `devUser()`), qui le refuse dès que `NODE_ENV === "production"` — la variable étant `NEXT_PUBLIC_`, elle est lisible dans le bundle client. Ne jamais relire `process.env.NEXT_PUBLIC_AUTH_DISABLED` ailleurs (middleware, layouts, AuthProvider et gardes API passent tous par ce helper).

En mode bypass, le middleware n'applique aucun contrôle de rôle sur les pages, mais les gardes API appliquent celui de `NEXT_PUBLIC_TEST_USER_ROLE` : travailler dans `/admin` avec `NEXT_PUBLIC_TEST_USER_ROLE=conseiller` donne des `403` sur les routes admin. Basculer la variable (et `NEXT_PUBLIC_TEST_USER_ID`) selon l'espace testé — le message d'erreur 403 le rappelle explicitement en dev.

### Protection des routes API (obligatoire)
Le middleware exclut `/api` de son matcher : **aucune route API n'est protégée par défaut**. Chaque handler doit appeler une garde de `src/lib/apiAuth.ts` en première instruction :
- `requireUser()` — session valide
- `requireAdmin()` — rôle `admin`
- `requireSelfOrAdmin(targetId)` — admin, ou propriétaire de la ressource
- `requireCronOrAdmin(request)` — `Authorization: Bearer $CRON_SECRET` (envoyé par les crons Vercel) ou session admin

`CRON_SECRET` doit être défini côté Vercel, sinon les 5 crons nocturnes reçoivent un `401` et toute la chaîne de synchronisation/facturation s'arrête silencieusement.

Sur `PUT /api/conseillers`, le corps de requête n'est jamais passé tel quel à Prisma pour un conseiller : `CHAMPS_CONSEILLER` liste les seuls champs qu'il peut modifier sur sa fiche (mass assignment → `role: "admin"`), et le bloc parrainages est réservé à l'admin (le formulaire conseiller n'envoie pas de `parrain_id` et effaçait l'arbre de parrainage).

### Activation de compte (mot de passe)
L'admin ne saisit jamais de mot de passe. `POST /api/auth/invitation` (admin) envoie au conseiller un lien signé vers `/definir-mot-de-passe`, où il choisit le sien via `POST /api/auth/set-password`. Aucun secret ne transite par email.

Le jeton (`src/lib/passwordSetup.ts`) est un JWT HS256 d'audience `set-password`, valable 48h, dont le payload embarque `k` = empreinte SHA-256 du hash bcrypt au moment de l'émission. À la vérification, l'empreinte est recomparée au hash en base : **usage unique sans table dédiée** (dès que le mot de passe change, tous les jetons émis avant deviennent invalides). Ne pas remplacer par un jeton opaque sans prévoir la migration Prisma correspondante.

`/definir-mot-de-passe` et `POST|GET /api/auth/set-password` sont publics **par construction** : c'est le jeton de l'URL qui authentifie. L'exception est déclarée explicitement dans `src/proxy.ts`.

Politique de mot de passe : `src/lib/passwordPolicy.ts` (`LONGUEUR_MIN_MOT_DE_PASSE = 8`), module volontairement sans dépendance serveur pour être importable par les formulaires client — `src/lib/password.ts` tire `bcryptjs`. La validation du formulaire de connexion reste à 6 : la relever bloquerait les comptes existants dont le mot de passe fait 6 ou 7 caractères.

Coût bcrypt : 12 (`BCRYPT_COST` dans `src/lib/password.ts`). Le facteur de travail étant stocké dans le hash, les mots de passe existants en coût 10 continuent de fonctionner et sont réhachés en 12 au prochain changement.

`verifyToken` valide la forme du payload (`estPayloadValide` : id entier positif, rôle `admin`/`conseiller`, name/email en `string`) et épingle `algorithms: ["HS256"]`. Les appelants peuvent exploiter son retour tel quel — ne pas réintroduire de contrôles de forme en aval.

### Two Application Areas
- `/admin` — admin only: agent settings (`parametres`), invoice dashboard (`suiviFactures`), agent registration (`inscription`), sync launcher and log (`synchronisations`)
- `/conseiller` — conseiller only: invoices (`factures`), sponsored agents (`filleuls`), account settings (`compte`)

Routes publiques : `/login` et `/definir-mot-de-passe` (lien d'invitation). `/factures/[id]/pdf` (PDF viewer) est bien couvert par le matcher du middleware et exige une session ; l'API qu'il consomme (`/api/factures/[id]`) vérifie en plus que la facture appartient au demandeur.

### Invoice Generation (Core Business Logic)
Toutes les routes de synchronisation partagent le même socle : `src/utils/apimo.ts` (`fetchApimoAll`, pagination) et `src/utils/sync.ts` (`runChunked`, `memeMontant`, `memeJour`, `memeTexte`). Le schéma imposé est **précharger en quelques SELECT → diff en mémoire → n'écrire que le delta**, jamais une requête Prisma par élément Apimo (cf. Known pitfalls).

Invoices are auto-created nightly via Vercel cron jobs (`vercel.json`) in this sequence:
1. `/api/conseillers` → sync agents from Apimo
2. `/api/contrats` → sync contracts from Apimo
3. `/api/proprietes` → sync properties
4. `/api/contacts` → sync contacts
5. `/api/factures/create` → generate invoices for recent contracts (last 7 days)

The main invoice creation logic is in `src/app/api/factures/create/route.ts`.

**Journal et lancement manuel** (depuis le 07/10/2026) : chaque passage d'une de ces cinq routes
est consigné dans la table `synchronisations` par `journaliserSync` (`src/lib/journalSync.ts`),
qui refuse aussi en `409` un second lancement du même type tant que le premier tourne. La page
`/admin/synchronisations` lit ce journal (`GET /api/synchronisations`) et lance les routes à la
main, une par une ou enchaînées. **Toute nouvelle synchronisation passe par `journaliserSync`** et
se déclare dans `SYNCHRONISATIONS` (`src/lib/synchronisations.ts`, module sans dépendance serveur,
partagé avec la page). Dans son `catch`, la route appelle `journal.echec(error)` : sa réponse HTTP
est volontairement vague, c'est le journal qui garde le vrai message. Le statut `interrompue`
n'est jamais écrit : c'est une ligne restée `en_cours` plus de `DELAI_INTERRUPTION_MS` — une
fonction tuée par le timeout Vercel ne peut pas consigner son propre échec.

**Two invoice types:**
- `commission` — agent's retrocession on their own sale
- `recrutement` — sponsorship fees paid upward through the sponsor tree (up to 3 levels)

**Retrocession rates** (`src/utils/calculs.tsx`):
- "Offre Youlive": 70% below €70k CA threshold, 99% above
- "Offre Découverte": 60% below, 99% above
- `auto_parrain = "oui"` adds +6%, capped at 99%

**Threshold splitting:** When a new contract crosses the €70k annual CA threshold, the commission is split into two invoices: `tranche: "avant_seuil"` and `tranche: "apres_seuil"`, each at the appropriate rate. The split is computed **chronologically**: in `factures/create`, recent contracts are sorted by `date_signature` ascending, and the threshold is applied against an **accumulated CA** that starts from the conseiller's already-invoiced CA for the year (sum of `montant_honoraires` of existing commission invoices) and grows contract by contract. Never derive the per-contract "CA before" from `getCAForYear` minus the contract — that total already includes all recent contracts and misattributes the crossing when a conseiller has several new contracts at once.

**Sponsorship fees** (recrutement invoices):
- niveau1: 6% (or 8% if parrain has ≥5 filleuls)
- niveau2: 2%
- niveau3: 1%
- Capped: no recrutement invoices generated if the filleul's CA ≥ €70k
- TVA : un parrain assujetti peut exclure ses recrutements de la TVA (`utilisateurs.tva_recrutement
  = false`, réglable par l'admin comme par le conseiller) — cas d'un recrutement facturé par une
  société non assujettie (Maryline DELAHAYE / EASY RENT). Le défaut TVA d'une facture selon son
  type passe **toujours** par `tvaParDefaut` (`src/utils/montantsFacture.ts`) ; ne jamais relire
  `utilisateurs.tva` seul. Depuis le 25/09/2026, le cron fige `apply_tva` / `taux_tva` sur chaque
  facture créée ; les plus anciennes (`apply_tva` nul) suivent encore le profil.

**Annulation d'une facture non envoyée** (depuis le 26/09/2026) : `POST /api/factures/[id]/remplacer`
(admin, bouton « Annuler et remplacer » du suivi) annule une commission ou un recrutement **ni
envoyé ni payé** — donc jamais émis, annulé sans avoir — et crée sa remplaçante : mêmes relation,
type, tranche et montants HT, TVA recalculée par `tvaParDefaut`, sans numéro. Une facture envoyée
ou payée s'annule par un avoir, jamais par cette route. Mécanique : `factures.en_vigueur` vaut
`true` (active) ou `NULL` (annulée), **jamais `false`** (CHECK en base), et il entre dans
`factures_unique_constraint` — les NULL étant distincts, une annulée libère sa place. C'est un
détour délibéré : Prisma 7 n'écrit pas d'index unique partiel, un `WHERE` à la main créerait une
dérive à chaque `migrate dev`. Toute nouvelle lecture qui somme ou liste des factures « dues »
doit filtrer `en_vigueur: true` ; les contrôles d'existence du cron, eux, comptent les annulées
(une facture annulée a été traitée, elle ne doit pas être recréée).

**Avoirs : objet et annulation** (depuis le 02/10/2026) : un avoir / ajustement porte
`factures.objet`, `commission` ou `recrutement` (`NULL` sur les avoirs antérieurs, lu comme
`commission`). Sur `recrutement`, `FactureAvoir.tsx` imprime la société de facturation
(`nom_societe_facture`, `siren_facture`, `adresse_facture`) comme `FactureRecrutement.tsx`, et le
défaut de TVA suit `tva_recrutement` via `tvaParDefaut(objet, …)` — un avoir établi au nom de la
personne alors que la facture l'était au nom de sa société est à refaire (cas Maryline DELAHAYE /
EASY RENT, 7 avoirs). `POST /api/factures/[id]/annuler` (admin, bouton « Annuler l'avoir ») annule
un avoir **ni envoyé ni payé**, sans le remplacer ; il refuse les commissions et recrutements,
qu'un cron comptant les annulées comme traitées ne recréerait jamais — ceux-là passent par
`/remplacer`.

Annual CA is tracked in `historique_ca_annuel` (source of truth) and cached in `utilisateurs.chiffre_affaires`. See `src/utils/historiqueCA.ts`.

**CA recomputation (idempotent, not incremental):** On each `/api/contrats` sync, `historique_ca_annuel.chiffre_affaires` is **recomputed by SUM** (set, not incremented) as the total of `honoraires_agent` of all type-9 entries of the conseiller for the contract year, via `recomputeCAForYear`. This is idempotent: it self-heals when Apimo revises an amount or when a relation was previously missed, and it never double-counts across runs. `recomputeCAForYear` skips any year already closed (`date_cloture` set), recomputes `retrocession_finale`, and syncs the `utilisateurs` cache only for the current year. The old incremental `updateCACurrentYear` is no longer used by the sync.

**Année du CA et clôture** (depuis le 07/12/2026) : l'année d'une vente est celle de la signature
de l'acte (`contract_at`). Au 1er janvier, `initialiserAnnee` ouvre la nouvelle année et fige sur
l'année N-1 le contrat et l'auto-parrainage ; N-1 reste recalculée jusqu'à la date limite réglée
par l'admin sur `/admin/synchronisations` (table `parametres`, 31 janvier par défaut), puis
`cloturerAnneePrecedente` la fige en fin de `/api/contrats`. Règles pures : `src/utils/clotureCA.ts`.

**vat / vat_rate = 0 are valid:** In `/api/contrats`, an entry is imported when `id`, `user`, and `amount` are present. `vat`/`vat_rate` of `0` (conseillers not subject to VAT) are valid and must NOT be rejected — otherwise the relation is never created and its CA is silently lost.

#### Known pitfalls (regression guards)
- **Under-counted CA at import:** Do not reintroduce truthiness checks like `if (!vat || !vat_rate) continue` — they drop `0` (non-VAT conseillers). Only `id`, `user`, `amount` are mandatory. Likewise, do not resurrect the incremental `updateCACurrentYear` / the 5-second `created_at` "isNewRelation" heuristic in the sync: it double-counts on repeated runs and never catches revised amounts. CA is recomputed by SUM.
- **Mis-split threshold across multiple contracts:** Do not compute the per-contract "CA before" as `getCAForYear(...) - honoraires_agent`. Sort the contracts to invoice by `date_signature` ascending and accumulate CA from the already-invoiced base; pass that `currentCA` into `createFactureCommission`. The core split logic in `factures/create` (the `montantAvantSeuil` / `montantApresSeuil` branches) is correct and must not be altered.
- **Pagination Apimo (plafond 10 000):** les endpoints Apimo sont paginés et une requête sans `limit`/`offset` est plafonnée à 10 000 éléments — au-delà, la troncature est **silencieuse**. C'est ce qui privait `/api/contacts` de 4 583 contacts (14 583 au total), laissant 236 contacts référencés par des contrats absents de la base. Toujours passer par `fetchApimoAll` (`src/utils/apimo.ts`), qui déroule les pages jusqu'à `total_items`. Ne jamais réintroduire un `fetch` direct sur `api.apimo.pro`.
- **Timeout 504 du cron `/api/contrats`:** la route ne doit jamais refaire une requête Prisma par contrat/entry. Elle précharge en 4 SELECT (`utilisateurs`, `contrats`, `relations_contrats`, `historique_ca_annuel`), calcule le diff en mémoire et n'écrit que le delta, via `runChunked` (concurrence 5, sous la taille du pool pg). Le volume de contrats step 4 croît en continu : une boucle séquentielle finit fatalement par dépasser `maxDuration`. Le recalcul du CA étant en fin de route, un timeout partiel le saute silencieusement et laisse `historique_ca_annuel` périmé — donc des taux de rétrocession faux.
- **`utilisateurs.siren` est du texte libre, jamais un nombre:** c'est le champ d'identifiant
  légal du conseiller (libellé `SIREN / RSAC / RCS` dans les formulaires), et **c'est là que se
  lit le numéro RSAC** — il n'y a pas de colonne `rsac`. Il appartient à Apimo
  (tableau `partners`) et la sync `/api/conseillers` l'écrase chaque nuit : ne jamais
  l'écrire depuis l'app. Son contenu est hétérogène (`"0"`, `"831 555 339"`, une phrase de 118
  caractères pour six conseillers en portage) : le déclarer `number` ou le passer à `parseInt` /
  `Number` tronque ou vide la valeur de 11 conseillers sur 114. C'était le cas jusqu'au
  30/08/2026 dans `src/lib/types.ts` et les mappings de `/api/conseiller` et `/api/factures/[id]`.
  Le tableau `partners` d'Apimo est **hétérogène et sans ordre garanti** : l'identifiant légal
  s'y choisit **par type** (`identifiantLegal` dans `/api/conseillers`, préférence 13 portage →
  8 SIREN/RSAC → 15 RCS), jamais par position. Lire `partners[0].reference` donnait un `"0"` ou
  un `"1"` (type 14, un drapeau) à huit conseillers sur 81 — corrigé le 08/10/2026.
- **`contrats.date_signature` est un `timestamp` sans fuseau:** comparer deux valeurs avec `getTime()` fait diverger toutes les lignes selon le fuseau du process. Comparer le jour en composantes UTC (`toISOString().slice(0, 10)` vs `contract_at`).
- **Parrainages effacés, factures de recrutement jamais rattrapées:** avant le 25/08/2026, tout
  enregistrement de sa fiche par un conseiller remettait ses trois niveaux de parrainage à `null`
  (cas Anne-Sophie BERTHELOT et Julia JEGO MONTFORT, 12 factures recrutement recréées à la main le
  21/09/2026). `PUT /api/conseillers` ne touche plus aux parrainages que pour un admin **et** si
  `parrain_id`, `niveau2_id`, `niveau3_id` sont tous présents dans le corps ; le formulaire admin
  bloque « Valider » tant que les parrains du conseiller affiché ne sont pas chargés. Toute écriture
  sur `parrainages` est journalisée dans `parrainages_historique` par un trigger PostgreSQL ; écrire
  via `avecAuteurParrainage` (`src/utils/parrainagesHistorique.ts`) pour y ajouter auteur et source.
  Le cron `/api/factures/create` ne regarde que les relations créées depuis 7 jours : un parrain
  remis après coup ne régénère **rien**, les factures manquantes se créent manuellement.
- **Modifications de `utilisateurs` sans trace** (cas Lory LAMATY, TVA repassée de 8,5 à 20 % entre le
  07/10 et le 03/11/2026, auteur introuvable) : depuis le 04/11/2026, un trigger PostgreSQL consigne
  chaque champ modifié dans `utilisateurs_historique` (hors `updated_at` et `chiffre_affaires` ; mot
  de passe sans valeurs). `utilisateurs.updated_at` n'est **pas** tenu à jour automatiquement : ne pas
  s'y fier pour dater un changement. **Toute écriture sur `utilisateurs` passe par
  `avecAuteurUtilisateur`** (`src/utils/utilisateursHistorique.ts`), qui pose l'auteur et la source
  (`SOURCES_UTILISATEUR`) ; une source nulle dans le journal signifie « écriture hors application »
  (SQL, script), et c'est voulu. Lecture : onglet « Historique » de `/admin/parametres`
  (`GET /api/conseillers/historique`, fusionné avec `parrainages_historique`).
- **Tranches et niveaux créés à moitié** (corrigé le 23/11/2026) : le cron saute une relation dès
  qu'une commission (ou un recrutement) existe pour elle. Les factures d'une même relation — deux
  tranches de commission, trois niveaux de recrutement — s'écrivent donc **en un seul
  `createMany`**, jamais une à une : un échec au milieu laissait les suivantes à jamais absentes.
- **`factures.retrocession` et `apporteur_amount` sont des `Decimal`** (depuis le 23/11/2026, Float
  et Int auparavant). Prisma rend un objet `Decimal` : le convertir (`Number()` ou `.toString()`)
  avant toute arithmétique, avant de le renvoyer en JSON (sinon il devient une chaîne) et surtout
  avant de le faire traverser une action serveur, qui refuse les objets de classe
  (`src/backend/gestionFactures.tsx`). Un champ numérique qui doit accepter des centimes prend
  `step="0.01"` : sans lui, le navigateur refuse toute décimale.
- One-shot recompute + audit script: `scripts/migrate-ca-2026.ts` (re-fetches Apimo, sets `historique_ca_annuel` for 2026, and reports — without modifying — inconsistent commission invoices to regenerate).

### Key Files
- `src/lib/types.ts` — all shared TypeScript interfaces (`Conseiller`, `Facture`, `FactureDetaillee`, `Contract`, etc.)
- `src/lib/db.ts` — singleton Prisma client with pg Pool adapter
- `src/backend/gestionFactures.tsx` — server action for fetching a conseiller's invoices
- `src/app/factures/[id]/pdf/` — PDF rendering pages (`FactureCommission.tsx`, `FactureRecrutement.tsx`)
- `prisma/schema.prisma` — DB schema (tables: `utilisateurs`, `factures`, `relations_contrats`, `contrats`, `parrainages`, `historique_ca_annuel`, `contacts`, `property`, `synchronisations`)
- `prisma.config.ts` — Prisma config pointing to `prisma/schema.prisma`

### Environment Variables
Required: `DATABASE_URL`, `JWT_SECRET`, `CRON_SECRET`, `SMTP_SERVER_HOST`, `SMTP_SERVER_PORT`, `SMTP_SERVER_USERNAME`, `SMTP_SERVER_PASSWORD`, `SMTP_FROM_EMAIL`, `NEXT_PUBLIC_BASE_URL`

Optional: `NEXT_PUBLIC_AUTH_DISABLED=true` to bypass authentication (sans effet sur Vercel, où
`NODE_ENV` vaut toujours `production`) · `PROD_DATABASE_URL` et `PREPROD_DATABASE_URL` (local
uniquement, cf. « Travailler en préproduction » ; le code ne lit ni l'une ni l'autre) · `FACTURES_ADMIN_EMAILS` (destinataires admin, liste séparée par
des virgules ; à défaut `SMTP_TO_EMAIL`) · `CLUB99_EMAILS_COPIE` (copies supplémentaires du mail
« club des 99 % », en plus des admins de factures) · `EMAIL_REDIRECTION` (adresse recevant tout le
courrier hors production ; à défaut `thibault.tuffin@youlive-immobilier.fr`)

`VERCEL_ENV` est fourni par Vercel et ne se définit pas à la main.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
