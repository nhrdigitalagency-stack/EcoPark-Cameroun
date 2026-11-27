import type { AppRole, NavSection, StaffUser } from '../types/ecopark';

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Administrateur',
  reception: 'Agent d’accueil',
  controle: 'Agent de contrôle',
  caissier: 'Caissier',
  responsable: 'Responsable',
};

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  admin: 'Comptes, rôles, tarifs, paramètres, lecture globale et approbation remboursements',
  reception: 'Visiteurs, arrivées, réservations, émission de billets (lecture seule montants)',
  controle: 'Scanner/valider les billets QR, enregistrer les sorties, suivi présents',
  caissier: 'Session de caisse, paiements, acomptes, reçus, demandes de remboursement',
  responsable: 'Indicateurs, rapports, autorisation remboursements, corrections et dérogations',
};

export function hasAnyRole(user: StaffUser | null, allowed: AppRole[]): boolean {
  if (!user || !user.isActive) return false;
  return user.roles.some((r) => allowed.includes(r));
}

export function canAccessSection(user: StaffUser | null, section: NavSection): boolean {
  if (!user || !user.isActive) return false;
  switch (section) {
    case 'dashboard':
    case 'notifications':
    case 'sync':
    case 'profile':
      return true;
    case 'visitors':
      return hasAnyRole(user, ['admin', 'reception', 'controle', 'caissier', 'responsable']);
    case 'reservations':
      return hasAnyRole(user, ['admin', 'reception', 'caissier', 'responsable']);
    case 'tickets':
    case 'gate':
      return hasAnyRole(user, ['admin', 'reception', 'controle', 'responsable']);
    case 'extended':
      return hasAnyRole(user, ['admin', 'reception', 'caissier', 'responsable']);
    case 'public_portal':
      return true;
    case 'cashier':
      return hasAnyRole(user, ['admin', 'caissier', 'responsable']);
    case 'reports':
      return hasAnyRole(user, ['admin', 'responsable', 'caissier']);
    case 'users':
    case 'settings':
      return hasAnyRole(user, ['admin']);
    case 'audit':
      return hasAnyRole(user, ['admin', 'responsable']);
    default:
      return false;
  }
}

export const PERMISSIONS = {
  canRegisterEntry: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'reception', 'responsable']),
  canRegisterExit: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'reception', 'controle', 'responsable']),
  canCorrectMovement: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'responsable']),
  canOverrideCapacity: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'responsable']),
  canManageReservations: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'reception', 'responsable']),
  canIssueTicket: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'reception', 'responsable']),
  canValidateTicket: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'controle', 'reception', 'responsable']),
  canCancelTicket: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'responsable']),
  canOperateCash: (u: StaffUser | null) => hasAnyRole(u, ['caissier', 'admin']),
  canRequestRefund: (u: StaffUser | null) => hasAnyRole(u, ['caissier', 'admin', 'responsable']),
  canApproveRefund: (u: StaffUser | null) => hasAnyRole(u, ['responsable', 'admin']),
  canExportClientData: (u: StaffUser | null) => hasAnyRole(u, ['admin', 'responsable']),
  canManageUsers: (u: StaffUser | null) => hasAnyRole(u, ['admin']),
  canManageSettingsAndPrices: (u: StaffUser | null) => hasAnyRole(u, ['admin']),
  canForceSyncConflict: (u: StaffUser | null) => hasAnyRole(u, ['responsable', 'admin']),
  canAccessExtendedModules: (u: StaffUser | null) =>
    hasAnyRole(u, ['admin', 'reception', 'caissier', 'responsable']),
};
