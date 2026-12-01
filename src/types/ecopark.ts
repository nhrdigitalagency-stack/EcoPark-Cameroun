export type AppRole = 'admin' | 'reception' | 'controle' | 'caissier' | 'responsable';

export type VisitType = 'individuel' | 'famille' | 'groupe';
export type VisitStatus = 'en_cours' | 'terminee' | 'annulee';

export type ReservationStatus =
  | 'en_attente'
  | 'confirmee'
  | 'arrivee_enregistree'
  | 'terminee'
  | 'annulee'
  | 'non_honoree';

export type TicketStatus = 'valide' | 'utilise' | 'annule' | 'expire';

export type MovementType = 'entree' | 'sortie' | 'correction';

export type PaymentMethod = 'especes' | 'mobile_money' | 'carte' | 'virement' | 'autre';
export type PaymentKind = 'encaissement' | 'remboursement' | 'annulation';
export type PaymentPurpose = 'acompte' | 'solde' | 'paiement_complet' | 'autre';
export type PaymentStatus = 'valide' | 'en_attente_autorisation' | 'rejete';

export type CashSessionStatus = 'ouverte' | 'cloturee';

export type ServiceCategory =
  | 'entree'
  | 'visite_guidee'
  | 'loisir'
  | 'restauration'
  | 'hebergement'
  | 'espace'
  | 'evenement';

export type DiscountType =
  | 'aucune'
  | 'pourcentage'
  | 'montant_fixe'
  | 'gratuite_enfant'
  | 'invite_direction'
  | 'partenaire';

export type NavSection =
  | 'dashboard'
  | 'visitors'
  | 'reservations'
  | 'tickets'
  | 'cashier'
  | 'extended'
  | 'gate'
  | 'public_portal'
  | 'reports'
  | 'users'
  | 'settings'
  | 'notifications'
  | 'audit'
  | 'sync'
  | 'profile';

export interface ParkSettings {
  parkName: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  currencyCode: string;
  timezone: string;
  maxCapacity: number;
  openingHours: string;
  allowReentry: boolean;
  sessionTimeoutMinutes: number;
  cashVarianceThreshold: number;
  activePaymentMethods: PaymentMethod[];
  receiptFooter: string;
  dailyReportRecipients: string;
  dailyReportTime: string;
  dataRetentionMonths: number;
  logoUrl: string;
}

export interface StaffUser {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phone: string;
  passwordHash: string; // Demo credential string (not real plaintext secret in prod)
  roles: AppRole[];
  isActive: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface Customer {
  id: string;
  ref: string;
  fullName: string;
  phone: string;
  email: string;
  organization: string;
  anonymizedAt: string | null;
  createdAt: string;
  createdBy: string;
}

export interface ServiceItem {
  id: string;
  code: string;
  name: string;
  description: string;
  category: ServiceCategory;
  unitPrice: number;
  countsForPresence: boolean;
  capacityPerDay: number | null;
  capacityPerSlot: number | null;
  requiresReservation: boolean;
  conditions: string;
  isActive: boolean;
  isDemo?: boolean;
  updatedAt: string;
}

export interface ServicePriceHistory {
  id: string;
  serviceId: string;
  serviceName: string;
  oldPrice: number;
  newPrice: number;
  changedBy: string;
  changedByName: string;
  reason: string;
  changedAt: string;
}

export interface LineItem {
  serviceId: string;
  serviceName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Reservation {
  id: string;
  ref: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  reservationDate: string; // YYYY-MM-DD
  timeSlot: string;
  persons: number;
  status: ReservationStatus;
  source: 'accueil' | 'en_ligne';
  items: LineItem[];
  subtotalAmount?: number;
  discountType?: DiscountType;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
  expectedAmount: number;
  depositExpected: number;
  notes: string;
  cancelReason?: string;
  linkedVisitId?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface Visit {
  id: string;
  ref: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  reservationId: string | null;
  visitType: VisitType;
  personsDeclared: number;
  status: VisitStatus;
  items: LineItem[];
  subtotalAmount?: number;
  discountType?: DiscountType;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
  expectedAmount: number;
  enteredAt: string;
  exitedAt: string | null;
  handledBy: string;
  handledByName: string;
  notes: string;
  clientOpId?: string;
  isTemporary?: boolean;
}

export interface VisitMovement {
  id: string;
  visitId: string;
  type: MovementType;
  persons: number;
  deltaPresent: number; // +persons for entree, -persons for sortie, signed for correction
  occurredAt: string;
  agentId: string;
  agentName: string;
  ticketId?: string | null;
  reason?: string;
  clientOpId?: string;
}

export interface Ticket {
  id: string;
  ref: string;
  qrToken: string; // Opaque non-guessable token, zero PII
  visitId: string | null;
  reservationId: string | null;
  serviceId: string | null;
  serviceName: string;
  holderLabel: string; // Display label on screen only, never in QR
  validDate: string; // YYYY-MM-DD
  persons: number;
  personsUsed: number;
  maxEntries: number;
  entriesUsed: number;
  status: TicketStatus;
  issuedBy: string;
  issuedByName: string;
  issuedAt: string;
  printCount: number;
  cancelledBy?: string;
  cancelledAt?: string;
  cancelReason?: string;
}

export type TicketValidationCode =
  | 'OK'
  | 'PARTIAL_OK'
  | 'ALREADY_USED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'NOT_VALID_TODAY'
  | 'UNKNOWN';

export interface ScanRecord {
  id: string;
  scannedAt: string;
  input: string;
  ticketRef: string | null;
  code: TicketValidationCode;
  message: string;
  personsAdmitted: number;
  visitId: string | null;
  agentName: string;
}

export interface Payment {
  id: string;
  ref: string;
  receiptRef: string;
  reservationId: string | null;
  visitId: string | null;
  serviceId: string | null;
  linkedLabel: string;
  cashSessionId: string | null;
  kind: PaymentKind;
  purpose: PaymentPurpose;
  method: PaymentMethod;
  amount: number;
  currency: string;
  providerReference: string;
  status: PaymentStatus;
  reversesPaymentId: string | null;
  reason: string;
  agentId: string;
  agentName: string;
  requestedBy: string | null;
  requestedByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  paidAt: string;
  clientOpId?: string;
  isTemporary?: boolean;
}

export interface CashSession {
  id: string;
  ref: string;
  agentId: string;
  agentName: string;
  openedAt: string;
  openingFloat: number;
  closedAt: string | null;
  expectedCash: number | null;
  countedCash: number | null;
  variance: number | null;
  varianceReason: string;
  status: CashSessionStatus;
  approvedBy: string | null;
}

export interface AuditLog {
  id: string;
  at: string;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  result: 'succes' | 'refuse' | 'erreur';
  details: string;
}

export interface ParkNotification {
  id: string;
  targetRoles: AppRole[];
  type:
    | 'billet_deja_utilise'
    | 'reservation_a_traiter'
    | 'ecart_caisse'
    | 'capacite_atteinte'
    | 'remboursement_en_attente'
    | 'synchro_conflit'
    | 'systeme';
  title: string;
  body: string;
  entityType: string;
  entityId: string;
  isRead: boolean;
  createdAt: string;
}

export type SyncOpType =
  | 'REGISTER_ENTRY'
  | 'REGISTER_EXIT'
  | 'VALIDATE_TICKET'
  | 'RECORD_PAYMENT'
  | 'CREATE_RESERVATION';

export type SyncOpStatus = 'pending' | 'syncing' | 'done' | 'conflict' | 'abandoned';

export interface SyncOperation {
  clientOpId: string;
  tempRef: string;
  serverRef?: string;
  opType: SyncOpType;
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  status: SyncOpStatus;
  attempts: number;
  errorCode?: string;
  errorMessage?: string;
  resolutionNote?: string;
}

export interface SpaceBooking {
  id: string;
  ref: string;
  spaceName: string;
  spaceType: 'paillote' | 'salle' | 'jardin' | 'anniversaire';
  eventTitle: string;
  customerName: string;
  customerPhone: string;
  date: string; // YYYY-MM-DD
  timeSlot: string;
  guests: number;
  amount: number;
  status: 'confirmee' | 'en_attente' | 'terminee' | 'annulee';
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface LodgeUnit {
  id: string;
  code: string;
  name: string;
  capacity: number;
  nightlyRate: number;
  amenities: string;
  isActive: boolean;
}

export interface LodgeBooking {
  id: string;
  ref: string;
  lodgeId: string;
  lodgeName: string;
  guestName: string;
  guestPhone: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD (exclusive)
  guests: number;
  totalAmount: number;
  status: 'confirmee' | 'en_attente' | 'en_sejour' | 'terminee' | 'annulee';
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface ActionResult<T = unknown> {
  ok: boolean;
  code?: string;
  message: string;
  data?: T;
}
