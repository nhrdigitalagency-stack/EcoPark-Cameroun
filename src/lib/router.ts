import type { NavSection, StaffUser } from '../types/ecopark';

export const SECTION_TO_SLUG: Record<NavSection, string> = {
  dashboard: 'dashboard',
  visitors: 'visiteurs',
  reservations: 'reservations',
  tickets: 'billets',
  gate: 'controle-porte',
  cashier: 'caisse',
  extended: 'espaces-hebergements',
  public_portal: 'portail-client',
  reports: 'rapports',
  users: 'utilisateurs',
  settings: 'parametres',
  notifications: 'alertes',
  audit: 'journal-audit',
  sync: 'synchronisation',
  profile: 'profil',
};

export const SLUG_TO_SECTION: Record<string, NavSection> = Object.fromEntries(
  Object.entries(SECTION_TO_SLUG).map(([k, v]) => [v, k as NavSection])
) as Record<string, NavSection>;

export const SECTION_LABELS_SHORT: Record<NavSection, string> = {
  dashboard: 'Tableau de bord',
  visitors: 'Visiteurs',
  reservations: 'Réservations',
  tickets: 'Billetterie & QR',
  gate: 'Contrôle Porte',
  cashier: 'Caisse',
  extended: 'Espaces & Lodges',
  public_portal: 'Portail client',
  reports: 'Rapports',
  users: 'Utilisateurs',
  settings: 'Paramètres',
  notifications: 'Alertes',
  audit: 'Journal d’audit',
  sync: 'Synchronisation',
  profile: 'Mon profil',
};

export const VALID_ROLE_SLUGS = new Set([
  'superadmin',
  'admin',
  'responsable',
  'reception',
  'controle',
  'caissier',
]);

export function getUserRoleSlug(user: StaffUser | null): string {
  if (!user) return 'connexion';
  if (user.id === 'usr-super-admin' || user.username.toLowerCase() === 'superadmin') {
    return 'superadmin';
  }
  if (user.roles.includes('admin')) return 'admin';
  if (user.roles.includes('responsable')) return 'responsable';
  if (user.roles.includes('reception')) return 'reception';
  if (user.roles.includes('caissier')) return 'caissier';
  if (user.roles.includes('controle')) return 'controle';
  return 'utilisateur';
}

export function sanitizeRouteSegment(raw: string): string {
  return encodeURIComponent(
    raw
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .replace(/\s+/g, '-')
  );
}

export function buildStaffPath(
  user: StaffUser | null,
  section: NavSection,
  subSegments: (string | null | undefined)[] = []
): string {
  const roleSlug = getUserRoleSlug(user);
  const sectionSlug = SECTION_TO_SLUG[section] ?? 'dashboard';
  const cleaned = subSegments
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map(sanitizeRouteSegment);
  return `/${[roleSlug, sectionSlug, ...cleaned].join('/')}`;
}

export interface ParsedRoute {
  kind: 'public' | 'auth' | 'staff';
  roleSlug?: string;
  section?: NavSection;
  subSegments: string[];
  rawPath: string;
}

export function parsePathname(pathname: string, search = '', hash = ''): ParsedRoute {
  const params = new URLSearchParams(search);
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';

  if (
    params.get('mode') === 'public' ||
    hash === '#/reserver' ||
    cleanPath === '/portail-public' ||
    cleanPath.startsWith('/portail-public/')
  ) {
    const parts = cleanPath.split('/').filter(Boolean);
    return {
      kind: 'public',
      subSegments: parts.slice(1).map((p) => {
        try {
          return decodeURIComponent(p);
        } catch {
          return p;
        }
      }),
      rawPath: cleanPath,
    };
  }

  if (cleanPath === '/' || cleanPath === '/connexion' || cleanPath.startsWith('/connexion/')) {
    const parts = cleanPath.split('/').filter(Boolean);
    return {
      kind: 'auth',
      subSegments: parts.slice(1),
      rawPath: cleanPath,
    };
  }

  const parts = cleanPath
    .split('/')
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });

  if (parts.length >= 2 && VALID_ROLE_SLUGS.has(parts[0].toLowerCase())) {
    const section = SLUG_TO_SECTION[parts[1].toLowerCase()];
    if (section) {
      return {
        kind: 'staff',
        roleSlug: parts[0].toLowerCase(),
        section,
        subSegments: parts.slice(2),
        rawPath: cleanPath,
      };
    }
  }

  // Fallback if user typed /:section directly without role prefix (e.g. /rapports/prestations)
  if (parts.length >= 1) {
    const directSection = SLUG_TO_SECTION[parts[0].toLowerCase()];
    if (directSection) {
      return {
        kind: 'staff',
        section: directSection,
        subSegments: parts.slice(1),
        rawPath: cleanPath,
      };
    }
  }

  return {
    kind: 'auth',
    subSegments: [],
    rawPath: cleanPath,
  };
}

export function syncBrowserUrl(path: string, replace = false): void {
  if (typeof window === 'undefined') return;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (window.location.pathname === normalized && !window.location.search && !window.location.hash) {
    return;
  }
  try {
    if (replace) {
      window.history.replaceState(null, '', normalized);
    } else {
      window.history.pushState(null, '', normalized);
    }
  } catch {
    // Ignore history API restrictions in sandboxed iframes if any
  }
}

export function syncDocumentTitle(parts: (string | null | undefined)[]): void {
  if (typeof document === 'undefined') return;
  const clean = parts.filter((p): p is string => Boolean(p && p.trim()));
  document.title = clean.length > 0 ? `${clean.join(' · ')} — EcoPark Cameroun` : 'EcoPark Cameroun';
}
