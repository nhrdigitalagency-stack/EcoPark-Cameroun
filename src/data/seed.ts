import type {
  AuditLog,
  CashSession,
  Customer,
  LodgeBooking,
  LodgeUnit,
  ParkNotification,
  ParkSettings,
  Payment,
  Reservation,
  ServiceItem,
  ServicePriceHistory,
  SpaceBooking,
  StaffUser,
  Ticket,
  Visit,
  VisitMovement,
} from '../types/ecopark';

import loginHeroImg from '../assets/images/ecopark_cameroun_hero_1795776094559.jpg';

export const OFFICIAL_LOGO_URL =
  '/assets/aistudio/Logo__cologique_EcoPark_Cameroun-removebg-preview_0ed61933.png';
export const LOGIN_HERO_IMAGE_URL = loginHeroImg;

export interface ParkStateSnapshot {
  version: number;
  syncRevision?: number;
  updatedAt?: string;
  settings: ParkSettings;
  users: StaffUser[];
  customers: Customer[];
  services: ServiceItem[];
  priceHistory: ServicePriceHistory[];
  reservations: Reservation[];
  visits: Visit[];
  movements: VisitMovement[];
  tickets: Ticket[];
  payments: Payment[];
  cashSessions: CashSession[];
  auditLogs: AuditLog[];
  notifications: ParkNotification[];
  spaceBookings: SpaceBooking[];
  lodges: LodgeUnit[];
  lodgeBookings: LodgeBooking[];
  counters: Record<string, number>;
}

export function createInitialSeedState(): ParkStateSnapshot {
  const now = new Date().toISOString();

  const settings: ParkSettings = {
    parkName: 'EcoPark Cameroun',
    address: 'Yaoundé — Cameroun',
    phone: '',
    email: 'contact@ecopark-cameroun.cm',
    currency: 'FCFA',
    currencyCode: 'XAF',
    timezone: 'Africa/Douala',
    maxCapacity: 250,
    openingHours: 'Lundi – Dimanche : 08:00 – 18:00',
    allowReentry: false,
    sessionTimeoutMinutes: 30,
    cashVarianceThreshold: 5000,
    activePaymentMethods: ['especes', 'mobile_money', 'carte', 'virement'],
    receiptFooter:
      'Merci de votre visite à EcoPark Cameroun. Conservez ce reçu jusqu’à votre sortie.',
    dailyReportRecipients: 'direction@ecopark-cameroun.cm',
    dailyReportTime: '19:00',
    dataRetentionMonths: 24,
    logoUrl: OFFICIAL_LOGO_URL,
  };

  // Seul compte initialisé : Super Administrateur de la plateforme
  // Le mot de passe est exclusivement haché (scrypt) et vérifié côté serveur.
  const users: StaffUser[] = [
    {
      id: 'usr-super-admin',
      fullName: 'Super Administrateur',
      username: 'superadmin',
      email: 'admin@ecopark-cameroun.cm',
      phone: '',
      passwordHash: '',
      roles: ['admin', 'responsable'],
      isActive: true,
      createdAt: now,
      lastSignInAt: null,
    },
  ];

  return {
    version: 5,
    syncRevision: 0,
    updatedAt: now,
    settings,
    users,
    customers: [],
    services: [],
    priceHistory: [],
    reservations: [],
    visits: [],
    movements: [],
    tickets: [],
    payments: [],
    cashSessions: [],
    auditLogs: [],
    notifications: [],
    spaceBookings: [],
    lodges: [],
    lodgeBookings: [],
    counters: {
      CLI: 0,
      VIS: 0,
      RES: 0,
      TKT: 0,
      PAY: 0,
      REC: 0,
      CAI: 0,
      ESP: 0,
      HEB: 0,
    },
  };
}
