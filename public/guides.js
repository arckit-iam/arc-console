/*
 * SPDX-FileCopyrightText: 2026 Dédale Solutions
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Guides par profil, tirés de la documentation (arc-docs : 13, 14, 15 et spécification fonctionnelle, §8).
 * Une étape est un texte, éventuellement accompagné d'un lien (`view`) vers l'espace concerné.
 * `match` indique à quel rôle du jeton correspond le profil ; la console y reconnaît « votre profil ».
 */
const GUIDES = [
  {
    id: 'admin',
    label: 'Administrateur',
    role: 'ARC_ADMIN',
    summary: "Vous pilotez la plateforme : vous définissez le catalogue de droits (rôles et activités) et vous disposez de toutes les actions sur les produits, les comptes et les identités.",
    can: [
      'Créer et modifier produits, profils, comptes applicatifs et comptes utilisateurs.',
      'Créer et modifier les identités, leurs contrats et leurs assignations.',
      "Être le seul à créer, modifier et supprimer les rôles et les activités.",
      'Rejouer la corrélation des comptes non corrélés.',
      "Consulter les annuaires cibles et choisir celui d'un profil.",
      "Créer les équipes, les rattacher entre elles et désigner leurs responsables et leurs membres.",
    ],
    journeys: [
      {
        title: 'Construire le catalogue de droits',
        steps: [
          { text: "Créez le produit et ses profils. Un profil est un groupe d'annuaire (une habilitation) créé avec son périmètre, de TIER0 (infrastructure d'identité) à TIER2 (postes et utilisateurs).", view: 'products' },
          { text: "Créez un rôle : un nom, un périmètre et la liste des habilitations qu'il délivre. Ils s'ajoutent dans une fenêtre dédiée, avec des suggestions tirées des rôles existants.", view: 'roles' },
          { text: "Créez une activité : une fonction métier qui regroupe des rôles, chacun avec le type de compte sur lequel il est délivré.", view: 'activities' },
        ],
      },
      {
        title: 'Traiter les écarts avec l\'annuaire',
        steps: [
          { text: "Passez en revue les écarts : groupes et appartenances modifiés directement dans l'annuaire. Corrigez dans l'annuaire ou dans ARC pour les résorber.", view: 'drifts' },
          "Traitez les groupes orphelins : rattachez-les à un produit (profil) ou déclarez-les transverses, puis créez un rôle à partir du profil.",
        ],
      },
      {
        title: 'Accueillir un collaborateur',
        steps: [
          { text: "Créez l'identité. Le matricule (I suivi de six chiffres) est généré, il ne se saisit pas.", view: 'identities' },
          "Ouvrez la fiche et ajoutez un contrat (type, début, fin). Les droits suivent les contrats : à la fin du contrat, ses droits sont retirés.",
          "Dans la fiche, dépliez « Nouvelle assignation » : choisissez le contrat puis une activité. Assigner un rôle directement reste une exception, le motif est alors obligatoire.",
          "Si le droit exige un type de compte que la personne n'a pas (par exemple d'administration), le compte est créé automatiquement avant l'ajout aux groupes.",
        ],
      },
      {
        title: "Gérer un départ ou un changement",
        steps: [
          "Fixez la date de fin du contrat ou de l'assignation : le retrait est émis le lendemain de la date de fin, le compte reste actif toute la journée.",
          "Tant que l'ordre est en attente, le bouton « Dates » permet de changer les dates ou d'annuler. Un ordre déjà exécuté ne s'annule plus.",
          "Retirer une activité ne révoque jamais un droit encore justifié par une autre activité ou un autre contrat.",
        ],
      },
      {
        title: 'Cibler plusieurs annuaires',
        steps: [
          { text: "Ouvrez Annuaires : la liste des cibles (Active Directory, OpenLDAP, SCIM...) est définie par la configuration du déploiement ; l'une est l'annuaire par défaut.", view: 'directories' },
          { text: "Quand vous créez un profil, choisissez l'annuaire dans lequel le groupe sera créé (le choix n'apparaît que s'il existe plusieurs annuaires).", view: 'products' },
          { text: "Un type de compte désigne lui aussi un annuaire : la colonne « Annuaire » de la page Types le montre. Pour une même personne dans deux annuaires, définissez deux types de compte.", view: 'types' },
        ],
      },
      {
        title: 'Organiser les équipes',
        steps: [
          { text: "Créez une équipe (nom, description, équipe de rattachement facultative).", view: 'teams' },
          "Dans sa fiche, ajoutez les responsables puis les membres, choisis parmi les identités. Une équipe ne peut pas être supprimée tant qu'elle a des sous-équipes.",
          "La fiche d'une identité liste désormais ses équipes.",
        ],
      },
      {
        title: 'Fixer les quotas',
        steps: [
          { text: "Ouvrez Quotas : sous « Valeurs par défaut », définissez les limites copiées dans chaque nouveau produit (comptes par type et annuaire, groupes par annuaire). Les produits existants ne changent pas.", view: 'quotas' },
          "Pour un produit, ouvrez le Catalogue et cliquez sur « Quotas » sur sa ligne, puis « Fixer un quota » : cela pose ou remplace une limite. Un critère laissé sur « Tous » élargit la règle ; la règle la plus fine l'emporte, même si elle est plus stricte, et le type de compte prime sur l'annuaire. Sans règle, aucune limite.",
          "Quand un quota est atteint, plus personne ne peut créer de compte ni de groupe, vous compris. Validez ou refusez les demandes d'augmentation des responsables, ou relevez la limite directement.",
        ],
      },
      {
        title: 'Surveiller',
        steps: [
          { text: "Depuis l'accueil, suivez les volumes et le lien orange des comptes non corrélés.", view: 'home' },
          { text: "Après la création d'un produit ou d'une identité, rejouez la corrélation pour rattacher les comptes découverts.", view: 'service-accounts' },
        ],
      },
    ],
    good: [
      "Un rôle TIER0 ne se délivre que sur un compte d'administration ; un compte standard ne reçoit jamais de droit d'administration.",
      "Le groupe arc-admins d'amorçage reste géré à la main dans l'annuaire : c'est le compte de secours si le droit d'administration était perdu.",
      "La console masque les actions selon votre rôle, mais ce sont les API qui décident : un refus (403) fait foi.",
    ],
  },
  {
    id: 'publisher',
    label: 'Gestionnaire',
    role: 'ARC_PUBLISHER',
    summary: "Vous gérez le quotidien : produits, comptes, identités, contrats et assignations. Les rôles et les activités vous sont visibles, mais seul un administrateur les modifie.",
    can: [
      'Créer, modifier et supprimer produits, profils et comptes applicatifs.',
      'Gérer les identités, leurs comptes utilisateurs, leurs contrats et leurs assignations.',
      'Rejouer la corrélation des comptes.',
      'Consulter les rôles, les activités et les types en lecture seule.',
    ],
    journeys: [
      {
        title: 'Rattacher une application',
        steps: [
          { text: "Créez le produit, puis ses profils avec leur périmètre (TIER0, TIER1, TIER2).", view: 'products' },
          { text: "Créez les comptes applicatifs en choisissant le produit et le type de compte. Les métadonnées demandées dépendent du type.", view: 'service-accounts' },
          "Posez au besoin une date de début ou de fin : l'ordre est planifié et reste annulable tant qu'il est en attente.",
        ],
      },
      {
        title: 'Donner des droits à une personne',
        steps: [
          { text: "Ouvrez la fiche de l'identité.", view: 'identities' },
          "Vérifiez qu'un contrat actif existe, sinon ajoutez-le : les droits sont portés par le contrat.",
          "Créez l'assignation à partir d'une activité existante. S'il manque une activité ou un rôle, demandez-le à un administrateur.",
        ],
      },
      {
        title: 'Traiter les comptes non corrélés',
        steps: [
          { text: "Filtrez la liste sur « Non corrélés » : ces comptes ont été découverts dans l'annuaire sans produit ni identité correspondants.", view: 'user-accounts' },
          "Créez le produit ou l'identité manquant, puis lancez « Rejouer la corrélation ».",
        ],
      },
    ],
    good: [
      "Les rôles et les activités sont en lecture seule pour vous : les boutons de création n'apparaissent pas.",
      "Supprimer une entité dont la création est encore en attente annule l'ordre ; si elle est active, un ordre de suppression immédiat est émis.",
    ],
  },
  {
    id: 'owner',
    label: 'Responsable de produits',
    role: 'ARC_OWNER',
    summary: "Vous répondez d'un ou plusieurs produits et vous ne voyez que ceux-là : leurs profils et leurs comptes applicatifs. L'accès aux identités ne vous est pas ouvert.",
    can: [
      'Consulter et modifier vos produits, leurs profils et leurs comptes applicatifs.',
      'Créer un compte applicatif sur l\'un de vos produits (le produit se choisit dans une liste fermée).',
      'Poser des dates de début et de fin, et annuler un ordre en attente.',
      'Voir les quotas de vos produits, être informé quand ils sont atteints et demander une augmentation à l\'administrateur.',
    ],
    journeys: [
      {
        title: 'Gérer vos produits',
        steps: [
          { text: "Ouvrez le catalogue : seuls vos produits apparaissent, la liste est rappelée sous votre nom en bas du menu.", view: 'products' },
          "Ajoutez ou retirez des profils (groupes d'annuaire) de votre produit, avec leur périmètre.",
        ],
      },
      {
        title: 'Suivre et augmenter un quota',
        steps: [
          { text: "Ouvrez le Catalogue et cliquez sur « Quotas » sur la ligne d'un produit : il affiche ce qui est utilisé sur la limite fixée. La page Quotas liste les informations non lues (quota atteint, création refusée) et vos demandes.", view: 'products' },
          "Quand un quota est atteint, la création de comptes ou de groupes est bloquée. Dans les quotas du produit, cliquez sur « Demander une augmentation », indiquez la limite souhaitée et le motif.",
          "L'administrateur valide (éventuellement avec une autre limite) ou refuse ; vous en êtes informé. Les produits créés reçoivent les quotas par défaut.",
        ],
      },
      {
        title: 'Créer un compte applicatif',
        steps: [
          { text: "Ouvrez les comptes applicatifs et dépliez « Nouveau compte ».", view: 'service-accounts' },
          "Choisissez l'un de vos produits, le type de compte et renseignez les métadonnées demandées.",
          "Le compte est créé et un ordre d'approvisionnement est émis. Une date de début le planifie ; une date de fin programme sa suppression.",
        ],
      },
    ],
    good: [
      "Votre périmètre vient de votre jeton : il suit votre appartenance aux groupes d'annuaire arc-owner-<produit>. Pour l'étendre, demandez à un administrateur.",
      "Un produit qui n'est pas le vôtre est introuvable, son existence n'est pas révélée.",
      "Vous ne créez ni ne supprimez de produit, et vous ne rejouez pas la corrélation globale : ces actions relèvent d'un gestionnaire.",
      "Si vous cumulez avec la lecture seule, vous voyez tout le catalogue mais ne modifiez que vos produits.",
    ],
  },
  {
    id: 'reader',
    label: 'Lecture seule (audit)',
    role: 'ARC_READER',
    summary: "Vous consultez tout sans rien modifier : c'est le profil d'audit et de conformité. Aucun bouton d'action ne s'affiche.",
    can: [
      'Parcourir les produits, les comptes, les identités, les rôles, les activités et les types.',
      "Lire la fiche d'une identité : contrats, comptes, assignations et droits effectifs.",
      'Filtrer les comptes, notamment les non corrélés.',
    ],
    journeys: [
      {
        title: "Contrôler les droits d'une personne",
        steps: [
          { text: "Recherchez l'identité puis ouvrez sa fiche.", view: 'identities' },
          "Dans la fiche, lisez les droits effectifs : en attente (début futur), actifs ou échus (date de fin dépassée), calculés sur tous les contrats.",
          "Le tableau des assignations indique ce qui est délivré (une activité ou un rôle direct) ; une assignation directe est une exception et porte un motif.",
        ],
      },
      {
        title: 'Repérer les écarts',
        steps: [
          { text: "Filtrez les comptes utilisateurs sur « Non corrélés » : ils existent dans l'annuaire sans identité connue.", view: 'user-accounts' },
          { text: "Faites de même pour les comptes applicatifs sans produit.", view: 'service-accounts' },
          { text: "Relisez les rôles et leur périmètre : un rôle TIER0 ne doit se délivrer que sur un compte d'administration.", view: 'roles' },
        ],
      },
    ],
    good: [
      "Les badges ne reposent jamais sur la couleur seule : lisez le libellé (actif, expiré, création le…).",
      "Les comptes de démonstration sont publics ; ils ne doivent pas servir hors démonstration.",
    ],
  },
  {
    id: 'manager',
    label: "Responsable d'équipe",
    role: 'ARC_MANAGER',
    planned: true,
    summary: "Vous répondez d'une équipe (ou d'une organisation) et vous voyez les collaborateurs qui en font partie, pas les autres. Vous demandez des droits pour eux et vous validez ceux que vos collaborateurs demandent. Les équipes existent déjà ; le cloisonnement par équipe et les demandes arrivent ensuite.",
    can: [
      "Consulter les identités de vos équipes : contrats, comptes, assignations et droits effectifs.",
      "Assigner une activité à un membre de votre équipe, avec des dates facultatives.",
      "Valider ou refuser les demandes de droits de vos collaborateurs, avec un motif.",
      "Suivre ce que votre équipe détient et ce qui arrive à échéance.",
    ],
    journeys: [
      {
        title: 'Retrouver votre équipe',
        steps: [
          { text: "Ouvrez Équipes : vos équipes et leurs membres apparaissent, les autres équipes ne sont pas visibles.", view: 'teams' },
          { text: "Ouvrez la fiche d'un membre pour lire ses contrats, ses comptes et ses droits effectifs.", view: 'identities' },
        ],
      },
      {
        title: 'Valider une demande',
        steps: [
          "Ouvrez la liste des demandes en attente : chacune indique le demandeur, l'activité demandée, le motif et les dates souhaitées.",
          "Vérifiez que l'activité correspond à la fonction de la personne et que les dates restent dans son contrat.",
          "Validez ou refusez en indiquant un motif. La validation crée l'assignation et planifie les ordres ; le refus est tracé et notifié au demandeur.",
        ],
      },
      {
        title: 'Donner des droits à un collaborateur',
        steps: [
          "Ouvrez la fiche du membre, puis « Nouvelle assignation » : choisissez le contrat et une activité du catalogue.",
          "Les rôles sensibles (périmètre TIER0, validation à plusieurs niveaux) ne s'assignent pas seul : la demande remonte à un gestionnaire ou à un administrateur.",
        ],
      },
    ],
    good: [
      "Votre périmètre vient de votre jeton : il suit votre appartenance aux groupes d'annuaire arc-manager-<équipe>. Pour l'étendre, demandez à un administrateur.",
      "Vous ne validez jamais votre propre demande : un autre responsable, ou un administrateur, le fait.",
      "Vous choisissez parmi les activités du catalogue ; créer ou modifier une activité ou un rôle reste réservé aux administrateurs.",
      "Vous ne créez pas d'identité ni de contrat : ces actions relèvent d'un gestionnaire.",
    ],
  },
  {
    id: 'user',
    label: 'Collaborateur',
    role: 'ARC_USER',
    planned: true,
    summary: "Vous accédez à vos propres informations, et seulement à elles : votre identité, vos contrats, vos comptes et vos droits. Vous pouvez demander des droits supplémentaires, qui sont soumis à validation.",
    can: [
      "Consulter votre identité, vos contrats et vos comptes.",
      "Lire vos droits : en attente, actifs ou échus.",
      "Demander une activité du catalogue, avec un motif et des dates facultatives.",
      "Suivre vos demandes et annuler celles qui sont encore en attente.",
    ],
    journeys: [
      {
        title: 'Voir ce que vous détenez',
        steps: [
          "Ouvrez Mon espace : vos comptes, vos contrats et vos droits effectifs sont réunis sur une page.",
          "Un droit est « en attente » tant que sa date de début n'est pas atteinte, « actif » ensuite, « échu » après sa date de fin ou celle de votre contrat.",
        ],
      },
      {
        title: 'Demander des droits',
        steps: [
          "Dans Mes demandes, choisissez « Nouvelle demande » puis une activité du catalogue (seules les activités ouvertes à la demande sont proposées).",
          "Renseignez le motif et, si besoin, les dates souhaitées ; elles restent bornées par votre contrat.",
          "Envoyez la demande : elle passe à votre responsable d'équipe, puis à un niveau supérieur si le rôle est sensible.",
          "Suivez l'état (en attente, validée, refusée, annulée). Une demande validée devient une assignation et les droits sont mis en place à la date de début.",
        ],
      },
      {
        title: 'Retirer ou corriger une demande',
        steps: [
          "Tant que la demande est en attente, vous pouvez l'annuler. Une fois validée, c'est l'assignation qu'il faut faire retirer par votre responsable.",
        ],
      },
    ],
    good: [
      "Vous ne voyez jamais les droits ni les comptes d'une autre personne.",
      "Vous demandez des activités, pas des rôles : un rôle direct est une exception réservée à un gestionnaire.",
      "Si l'activité demandée exige un type de compte que vous n'avez pas (par exemple d'administration), le compte est créé automatiquement une fois la demande validée.",
      "Votre demande ne peut pas être validée par vous-même.",
    ],
  },
];

/** Vocabulaire commun, affiché sous chaque guide. */
const GLOSSARY = [
  ['Identité', "Une personne, identifiée par son matricule."],
  ['Contrat', "Rattache une identité à une période et à ses droits. Les droits suivent les contrats."],
  ['Compte', "Identifiant d'annuaire : utilisateur (standard, d'administration) ou applicatif (non utilisateur)."],
  ['Produit', "Une application ou un service, avec ses profils et ses comptes applicatifs."],
  ['Profil (habilitation)', "Un groupe d'un annuaire cible, avec un périmètre."],
  ['Rôle', "Un ensemble d'habilitations, éventuellement de plusieurs produits."],
  ['Activité', "Une fonction métier : des rôles, chacun sur un type de compte."],
  ['Assignation', "Une identité reçoit une activité ou un rôle, avec des dates facultatives."],
  ['Périmètre (TIER0, TIER1, TIER2)', "Niveau d'administration : TIER0 infrastructure d'identité, TIER1 serveurs et applications, TIER2 postes et utilisateurs."],
  ['Ordre', "Instruction d'approvisionnement émise à la création, à la fin ou à la suppression ; annulable tant qu'elle est en attente."],
  ['Équipe', "Regroupement de collaborateurs avec des responsables, pouvant dépendre d'une autre équipe. Gérée par les administrateurs ; le cloisonnement des responsables par équipe n'est pas encore disponible."],
  ['Annuaire cible', "Le système (Active Directory, OpenLDAP, SCIM...) qui reçoit les ordres d'approvisionnement. Un profil ou un type de compte en désigne un, sinon l'annuaire par défaut est utilisé."],
  ['Demande de droits', "Requête d'un collaborateur pour obtenir une activité, validée avant de devenir une assignation. Pas encore disponible."],
];
