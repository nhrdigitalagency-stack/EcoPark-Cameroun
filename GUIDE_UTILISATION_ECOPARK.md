# Guide d’Utilisation Complet — EcoPark Cameroun
*Conforme au Cahier des Charges Fonctionnel et Technique (Version 1.0)*

---

## 1. Accès Initial & Compte Super Administrateur

La plateforme démarre vierge de toute donnée de démonstration avec **un seul compte actif : le Super Administrateur**.

| Champ | Valeur initiale |
| :--- | :--- |
| **Identifiant (e-mail)** | `admin@ecopark-cameroun.cm` |
| **Nom d’utilisateur** | `superadmin` |
| **Mot de passe initial** | `EcoPark@Super2026!` |
| **Rôles attribués** | Administrateur + Responsable (tous droits) |

> **Action immédiate recommandée dès la première connexion :**
> 1. Cliquez sur votre nom en bas à gauche (**Mon profil**) pour modifier votre nom complet, votre téléphone et **changer votre mot de passe initial**.
> 2. Allez dans **Paramètres & Tarifs** pour renseigner l’adresse exacte, le téléphone, les horaires, la capacité maximale et vos tarifs officiels.
> 3. Créez les comptes individuels de votre équipe dans **Utilisateurs & Rôles**.
> 4. Cliquez sur **Synchronisation & PWA → Envoyer vers Supabase** pour sauvegarder votre configuration initiale dans la base centrale.

---

## 2. Mise en Route (Paramétrage par le Super Administrateur)

### 2.1 Paramètres généraux du parc (`Paramètres & Tarifs → Parc & Règles`)
- **Identité & coordonnées** : nom du parc, adresse, téléphone, e-mail, mention légale en pied de reçu, logo officiel.
- **Capacité & exploitation** : capacité maximale instantanée (en personnes), horaires d’ouverture, autorisation ou non de réentrée (règle R3), délai d’expiration de session d’inactivité (en minutes).
- **Règles financières & conservation** : devise (FCFA / XAF par défaut), seuil d’alerte d’écart de caisse, moyens de paiement actifs (*Espèces, Mobile Money, Carte, Virement*), durée de conservation des données clients (anonymisation RGPD / règle R16).

### 2.2 Création du catalogue de prestations & tarifs (`Paramètres & Tarifs → Catalogue & Tarifs`)
- Cliquez sur **Nouvelle prestation** pour créer vos tarifs réels : *Entrées* (Adulte, Enfant, Famille, Groupe/Scolaire), *Visites guidées*, *Loisirs*, *Restauration*, *Location d’espaces*, *Hébergement*.
- Définissez pour chaque prestation : code unique, tarif unitaire en FCFA, comptabilisation ou non dans la présence parc, capacité journalière / par créneau, réservation obligatoire, conditions particulières.
- **Règle R10 (Traçabilité tarifaire)** : toute modification de tarif exige un motif obligatoire, s’inscrit dans l’historique des prix et **ne modifie jamais rétroactivement** les visites ou réservations déjà enregistrées.

### 2.3 Gestion des utilisateurs et rôles (`Utilisateurs & Rôles`)
Chaque employé dispose d’un **compte strictement personnel** (règle de traçabilité section 2). Un employé peut cumuler plusieurs rôles si la direction l’autorise :

| Profil | Accès et responsabilités principales | Restrictions |
| :--- | :--- | :--- |
| **Administrateur (Super Admin)** | Comptes, rôles, tarifs, paramètres, cloud, lecture et gestion globale, approbation des remboursements | Ne peut pas supprimer de mouvements financiers sans trace |
| **Agent d’accueil** | Visiteurs, arrivées, réservations, émission/validation de billets, espaces/restauration/lodges | Pas d’accès aux paramètres sensibles ni aux clôtures de caisse |
| **Agent de contrôle** | Scanner/valider les billets QR, écran Porte / Sécurité, enregistrer les sorties, suivi présents | Aucune modification de paiements ou de tarifs |
| **Caissier** | Ouverture/clôture de session de caisse, encaissements, acomptes, soldes, reçus, demandes de remboursement, rapports | Remboursements et corrections soumis à autorisation |
| **Responsable** | Tableau de bord, rapports/exports, autorisation de remboursements, corrections de mouvements, dérogations de capacité, journal d’audit | Pas de modification des paramètres système/tarifs (réservés Admin) |

---

## 3. Exploitation Quotidienne Module par Module

### 3.1 Tableau de bord (`Tableau de bord`)
- **Jauge de présence instantanée** : affiche en temps réel le nombre exact de **personnes présentes** (et non uniquement de dossiers) par rapport à la capacité maximale (règle R2 : `Présents = Entrées − Sorties ± Corrections tracées`).
- **Indicateurs clés du jour** : entrées du jour, sorties du jour, réservations du jour/en attente/à venir, recettes nettes encaissées (jour et semaine).
- **Graphiques dynamiques** : affluence horaire en temps réel vs capacité max, tendances des revenus sur 7 jours (encaissé net vs prévu), flux entrées/sorties sur 7 ou 30 jours, répartition par moyen de règlement.
- **Alertes opérationnelles** : remboursements à valider, opérations hors ligne en attente, billets ou réservations nécessitant une action.

### 3.2 Visiteurs, entrées et sorties (`Visiteurs & Entrées`)
1. **Enregistrer une arrivée (`Nouvelle entrée`)** :
   - Renseignez le nom du responsable, téléphone, type de visite (*Individuel, Famille, Groupe/Scolaire*), nombre exact de personnes et prestations choisies.
   - **Remises & gratuités tracées** : possibilité d’appliquer une gratuité (enfant < 3 ans, invité direction), une remise en % (partenaire/groupe) ou un montant fixe — un **motif explicite** est obligatoire.
   - **Contrôle de capacité** : si la capacité maximale du parc est dépassée, l’entrée est bloquée pour un agent standard ; un **Responsable** ou **Administrateur** peut accorder une dérogation motivée.
   - Option **Émettre le billet QR immédiatement** pour générer la référence `VIS-...` et le billet `TKT-...` en un geste.
2. **Enregistrer une sortie** :
   - Recherchez le dossier par nom, téléphone ou référence `VIS-...` puis cliquez sur **Sortie** (totale ou partielle pour un groupe).
   - **Anti-doublon** : impossible de valider deux fois la sortie d’un visiteur déjà sorti.
3. **Correction tracée** : réservée au Responsable / Administrateur avec motif obligatoire inscrit au journal d’audit.

### 3.3 Réservations (`Réservations`)
- **Création à l’accueil** : client/responsable, date, créneau horaire, nombre de personnes, prestations, remise éventuelle, acompte attendu.
- **Vues Liste & Calendrier** : filtrage par date, référence `RES-...`, nom ou statut (*En attente, Confirmée, Arrivée enregistrée, Terminée, Annulée, Non honorée*).
- **Règle financière stricte** : une réservation et un paiement sont distincts ; une réservation impayée n’est **jamais** comptabilisée en recette.
- **Conversion en visite en 1 clic (`Convertir en visite`)** : à l’arrivée du client, transforme la réservation en visite active sans ressaisie, en transférant les acomptes déjà versés.

### 3.4 Portail public de réservation en ligne (`Portail Réservation` ou `?mode=public`)
- Accessible depuis l’écran de connexion (**Réserver en ligne**) ou directement par lien partagé (`https://<votre-url>/?mode=public`).
- Le visiteur choisit sa date, son créneau, le nombre d’adultes/enfants (et bébés < 3 ans gratuits), ses prestations, puis règle un acompte (30 %), la totalité ou choisit le paiement sur place.
- À la validation : génération instantanée de la réservation, du **billet QR téléchargeable en PDF** et **envoi automatique par e-mail via Resend**.

### 3.5 Billetterie, QR codes & Écran Porte / Sécurité (`Billetterie & QR` & `Écran Porte / Sécurité`)
- **Émission** : chaque billet (`TKT-...`) contient un jeton QR opaque non devinable, la date de validité, la prestation et le nombre de personnes autorisées. Impression directe en **PDF A6** ou **reçu thermique 80 mm**.
- **Contrôle & Scan QR** :
  - Compatible **caméra smartphone/tablette**, **douchette USB** (mode clavier) et **recherche manuelle**.
  - Gère les **entrées partielles de groupe** (ex. 5 personnes sur 12 arrivent en premier, il reste 7 entrées valides).
  - Alerte sonore et visuelle immédiate si billet **déjà utilisé**, **expiré**, **annulé** ou **invalide**.
- **Écran Porte / Sécurité** : mode plein écran dédié au poste d’entrée affichant uniquement la jauge géante d’affluence en direct et le scanner QR en un geste.

### 3.6 Caisse, paiements et clôture (`Caisse & Paiements`)
1. **Ouverture de session de caisse** : chaque caissier ouvre sa session en saisissant son fond de caisse initial (FCFA).
2. **Encaissements** : associez chaque règlement à une visite ou réservation (*Espèces, Mobile Money + référence transaction, Carte, Virement*) pour un acompte, paiement partiel ou solde. Un reçu numéroté (`REC-...`) est généré et imprimable/archivable.
3. **Remboursements & annulations** : aucune suppression financière définitive. Le caissier soumet une demande motivée ; le **Responsable** ou l’**Administrateur** approuve ou rejette.
4. **Clôture de caisse** : comparaison automatique entre le **montant théorique** et le **montant compté**. Tout écart supérieur au seuil configuré déclenche une alerte et exige une justification écrite.

### 3.7 Modules étendus Phase 5 (`Espaces, Resto & Lodges`)
- **Espaces & Événements** : planning dédié des salles, paillotes, jardins et anniversaires avec détection de conflit sur un même espace/créneau.
- **Restauration sur visite** : rattachement direct des consommations repas/boissons à une visite en cours (mise à jour instantanée du solde à régler en caisse).
- **Hébergements & Lodges** : créez vos unités (lodges, bungalows, pavillons) via **Ajouter un hébergement**, puis suivez le calendrier glissant sur 14 jours avec blocage automatique des chevauchements de nuitées.

### 3.8 Rapports, exports & archivage Cloud (`Rapports & Exports`)
- Filtrez par **période (dates début/fin)**, **agent** et **statut**.
- 5 vues détaillées : *Synthèse journalière*, *Visiteurs & Fréquentation*, *Réservations*, *Recettes & Moyens de paiement*, *Sessions de caisse & écarts*.
- **Exports officiels** : téléchargement en **PDF**, **CSV** et **Excel**, + archivage direct vers **Cloudflare R2** (`ecopark-cameroun`). Chaque export est tracé dans le journal d’audit.

---

## 4. Mode Hors Ligne, PWA & Synchronisation Cloud

### 4.1 Installation en application (PWA)
- Sur Chrome/Edge/Android : cliquez sur le bouton **Installer l’app** dans l’en-tête.
- Sur iPhone / iPad (Safari) : **Partager → Sur l’écran d’accueil**.
- L’application s’affiche avec le **logo officiel EcoPark Cameroun** et reste accessible même en cas de coupure Internet grâce au Service Worker et au stockage **IndexedDB**.

### 4.2 Fonctionnement sans Internet (`Synchronisation & PWA`)
- **Opérations autorisées hors ligne** : entrées, sorties, scans de billets du jour en cache local, encaissements Espèces et Mobile Money (référence manuelle). Chaque action reçoit un identifiant temporaire unique (`TMP-...`) en file d’attente.
- **Reprise réseau** : au retour d’Internet, cliquez sur **Synchroniser la file** pour rejouer les opérations sans doublon. En cas de conflit (ex. billet déjà scanné sur un autre poste), le responsable tranche (*Réessayer*, *Forcer avec motif* ou *Abandonner avec motif*).

### 4.3 Intégrations Cloud opérationnelles (`Paramètres & Tarifs → Intégrations Cloud`)
- **Supabase PostgreSQL** : cliquez sur **Envoyer vers Supabase** pour sauvegarder l’état global et **Charger depuis Supabase** sur un autre poste pour synchroniser les équipes.
- **Cloudflare R2 (`ecopark-cameroun`)** : archivage sécurisé des rapports, billets et sauvegardes JSON avec liens signés temporaires.
- **Resend** : envoi automatique des billets QR par e-mail depuis le portail public de réservation.

---

## 5. Sécurité, Sauvegardes & Journal d’Audit
- **Journal d’audit (`Journal d’audit`)** : trace immuable de chaque connexion, création/modification de compte, changement de tarif, remise/gratuité, correction de mouvement, remboursement et export.
- **Sauvegarde & Restauration** : export JSON complet téléchargeable dans **Paramètres & Tarifs** (avec test de restauration par import JSON), en complément de la synchronisation Supabase et de l’archivage Cloudflare R2.
- **Anonymisation (R16)** : purge/anonymisation des coordonnées clients dépassant la durée de conservation configurée (par défaut 24 mois).
