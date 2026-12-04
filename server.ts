import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Resend } from 'resend';
import type { ParkStateSnapshot } from './src/data/seed.ts';
import type { AppRole, StaffUser } from './src/types/ecopark.ts';
import { mergeParkSnapshots, sanitizeSnapshotForClient } from './src/lib/snapshotMerge.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Stable signing key (prefer SESSION_SECRET, else derive from server Supabase key, else random)
const SERVER_SEED_SECRET =
  (process.env.SESSION_SECRET || '').trim() ||
  (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SESSION_SIGNING_SECRET = SERVER_SEED_SECRET
  ? crypto.createHmac('sha256', SERVER_SEED_SECRET).update('ecopark-session-v1').digest('hex')
  : crypto.randomBytes(32).toString('hex');
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12h max server token lifetime (inactivity enforced client-side too)

interface CredentialRecord {
  userId: string;
  username: string;
  email: string;
  passwordHash: string; // Always "scrypt$<saltHex>$<hashHex>"
  updatedAt: string;
}

interface AuthTokenPayload {
  sub: string;
  username: string;
  email: string;
  roles: AppRole[];
  jti: string;
  iat: number;
  exp: number;
}

interface AuthenticatedRequest extends express.Request {
  auth?: AuthTokenPayload;
}

// Server-side in-memory caches (synchronized with Supabase park_snapshots)
let cachedCredentials: Record<string, CredentialRecord> = {};
let credentialsLoadedFromCloud = false;
let cachedPrimarySnapshot: ParkStateSnapshot | null = null;
const revokedTokenIds = new Set<string>();
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

const DEFAULT_SUPER_ADMIN_ID = 'usr-super-admin';
const DEFAULT_SUPER_ADMIN_EMAIL = 'admin@ecopark-cameroun.cm';
const DEFAULT_SUPER_ADMIN_USERNAME = 'superadmin';

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimitBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: express.Request): string {
  const fwd = req.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// --- Password Hashing (Node crypto.scrypt + timingSafeEqual) ---
function hashPasswordScrypt(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(plainPassword: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(plainPassword, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// --- Signed Bearer Session Tokens (HMAC-SHA256) ---
function signAuthToken(user: {
  id: string;
  username: string;
  email: string;
  roles: AppRole[];
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AuthTokenPayload = {
    sub: user.id,
    username: user.username,
    email: user.email,
    roles: user.roles,
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyAuthToken(token: string): AuthTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encodedPayload, sig] = token.split('.');
  if (!encodedPayload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as AuthTokenPayload;
    if (!payload.sub || !payload.jti || !payload.exp) return null;
    if (Math.floor(Date.now() / 1000) > payload.exp) return null;
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: express.Request): string {
  const header = req.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const token = extractBearerToken(req);
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ ok: false, message: 'Session non authentifiée ou expirée. Veuillez vous reconnecter.' });
    return;
  }
  req.auth = payload;
  next();
}

// --- Server-side integration clients (read exclusively from process.env) ---
function resolveSupabaseEnv() {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    '';
  const key =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    '';
  return { url: url.trim(), key: key.trim() };
}

function getSupabaseAdmin() {
  const { url, key } = resolveSupabaseEnv();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeR2Endpoint(rawEndpoint: string, accountId: string): string {
  const candidate =
    rawEndpoint.trim() ||
    (accountId.trim() ? `https://${accountId.trim()}.r2.cloudflarestorage.com` : '');
  if (!candidate) return '';
  try {
    return new URL(candidate).origin;
  } catch {
    return candidate.replace(/\/+$/, '');
  }
}

function getR2Client() {
  const accountId = process.env.R2_ACCOUNT_ID || '';
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET_NAME || process.env.R2_BUCKET || 'ecopark-cameroun').trim();
  const endpoint = normalizeR2Endpoint(process.env.R2_ENDPOINT || '', accountId);
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  const client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
  return { client, bucket };
}

function getResendClient() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = process.env.RESEND_FROM_EMAIL || 'EcoPark Cameroun <onboarding@resend.dev>';
  if (!apiKey) return null;
  return { resend: new Resend(apiKey), from };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,120}$/;
const ALLOWED_FOLDERS = new Set(['receipts', 'tickets', 'reports', 'backups']);

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// --- Supabase Persistence Helpers for Primary Snapshot & Server-Only Auth Credentials ---
async function loadPrimarySnapshotFromCloud(): Promise<ParkStateSnapshot | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return cachedPrimarySnapshot;
  try {
    const queryPromise = Promise.resolve(
      sb.from('park_snapshots').select('payload').eq('id', 'primary').maybeSingle()
    );
    const result = await withTimeout(queryPromise, 4000, null);
    if (result && !result.error && result.data?.payload && typeof result.data.payload === 'object') {
      cachedPrimarySnapshot = result.data.payload as ParkStateSnapshot;
      return cachedPrimarySnapshot;
    }
  } catch {
    // Fallback to in-memory cache
  }
  return cachedPrimarySnapshot;
}

async function savePrimarySnapshotToCloud(
  snapshot: ParkStateSnapshot,
  updatedBy: string
): Promise<{ ok: boolean; error?: string }> {
  const sanitized = sanitizeSnapshotForClient(snapshot);
  cachedPrimarySnapshot = sanitized;
  const sb = getSupabaseAdmin();
  if (!sb) return { ok: true };
  try {
    const { error } = await sb.from('park_snapshots').upsert({
      id: 'primary',
      payload: sanitized,
      updated_by: updatedBy.slice(0, 120),
      updated_at: new Date().toISOString(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur Supabase' };
  }
}

async function persistCredentialsToCloud(): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  try {
    await sb.from('park_snapshots').upsert({
      id: 'auth_credentials',
      payload: { credentials: cachedCredentials },
      updated_by: 'auth-server',
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Keep server-memory credentials active if transient network error
  }
}

async function ensureCredentialsLoaded(): Promise<Record<string, CredentialRecord>> {
  if (credentialsLoadedFromCloud) return cachedCredentials;
  const sb = getSupabaseAdmin();
  if (sb) {
    try {
      const credPromise = Promise.resolve(
        sb.from('park_snapshots').select('payload').eq('id', 'auth_credentials').maybeSingle()
      );
      const credResult = await withTimeout(credPromise, 4000, null);
      const loaded = (
        credResult?.data?.payload as { credentials?: Record<string, CredentialRecord> } | null
      )?.credentials;
      if (loaded && typeof loaded === 'object') {
        cachedCredentials = { ...loaded, ...cachedCredentials };
      }

      // One-time seamless migration: if legacy plaintext passwordHash values existed in primary snapshot,
      // hash them with scrypt into server-only auth_credentials and scrub primary snapshot immediately.
      const primary = await loadPrimarySnapshotFromCloud();
      if (primary && Array.isArray(primary.users)) {
        let migratedAny = false;
        for (const u of primary.users) {
          if (u.passwordHash && u.passwordHash.trim().length > 0 && !cachedCredentials[u.id]) {
            const hash = u.passwordHash.startsWith('scrypt$')
              ? u.passwordHash
              : hashPasswordScrypt(u.passwordHash);
            cachedCredentials[u.id] = {
              userId: u.id,
              username: u.username.toLowerCase(),
              email: u.email.toLowerCase(),
              passwordHash: hash,
              updatedAt: new Date().toISOString(),
            };
            migratedAny = true;
          }
        }
        if (migratedAny) {
          await persistCredentialsToCloud();
          await savePrimarySnapshotToCloud(primary, 'security-migration');
        }
      }
    } catch {
      // Fall back safely to in-memory store
    }
  }
  const existingAdminCred = cachedCredentials[DEFAULT_SUPER_ADMIN_ID];
  if (!existingAdminCred?.passwordHash?.startsWith('scrypt$')) {
    cachedCredentials[DEFAULT_SUPER_ADMIN_ID] = {
      userId: DEFAULT_SUPER_ADMIN_ID,
      username: DEFAULT_SUPER_ADMIN_USERNAME,
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      passwordHash: hashPasswordScrypt('EcoPark@Super2026!'),
      updatedAt: new Date().toISOString(),
    };
    await persistCredentialsToCloud();
  }
  credentialsLoadedFromCloud = true;
  return cachedCredentials;
}

function getDefaultSuperAdminProfile(): StaffUser {
  return {
    id: DEFAULT_SUPER_ADMIN_ID,
    fullName: 'Super Administrateur',
    username: DEFAULT_SUPER_ADMIN_USERNAME,
    email: DEFAULT_SUPER_ADMIN_EMAIL,
    phone: '',
    passwordHash: '',
    roles: ['admin', 'responsable'],
    isActive: true,
    createdAt: new Date().toISOString(),
    lastSignInAt: null,
  };
}

function hasConfiguredAdminEnvPassword(): boolean {
  return Boolean((process.env.ADMIN_INITIAL_PASSWORD || '').trim());
}

async function checkNeedsAdminBootstrap(): Promise<boolean> {
  if (hasConfiguredAdminEnvPassword()) return false;
  try {
    const creds = await ensureCredentialsLoaded();
    return !Boolean(creds[DEFAULT_SUPER_ADMIN_ID]?.passwordHash?.startsWith('scrypt$'));
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // --- AUTHENTICATION ENDPOINTS (Server-side scrypt hashing + Bearer tokens) ---
  app.get('/api/auth/status', async (_req, res) => {
    const needsAdminBootstrap = await checkNeedsAdminBootstrap();
    res.json({
      ok: true,
      needsAdminBootstrap,
      adminEmail: DEFAULT_SUPER_ADMIN_EMAIL,
      adminUsername: DEFAULT_SUPER_ADMIN_USERNAME,
    });
  });

  // One-time atomic first-run Super Admin password setup (locks once claimed or env override set)
  app.post('/api/auth/bootstrap', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`bootstrap:${ip}`, 10, 5 * 60 * 1000)) {
      res.status(429).json({ ok: false, message: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }

    const needsBootstrap = await checkNeedsAdminBootstrap();
    if (!needsBootstrap) {
      res.status(409).json({
        ok: false,
        message: 'Le compte Super Administrateur est déjà activé. Veuillez vous connecter.',
      });
      return;
    }

    const { password, fullName } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 10) {
      res.status(400).json({
        ok: false,
        message: 'Le mot de passe Super Administrateur doit contenir au moins 10 caractères.',
      });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPasswordScrypt(password);
    cachedCredentials[DEFAULT_SUPER_ADMIN_ID] = {
      userId: DEFAULT_SUPER_ADMIN_ID,
      username: DEFAULT_SUPER_ADMIN_USERNAME,
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      passwordHash,
      updatedAt: now,
    };
    await persistCredentialsToCloud();

    const primary = await loadPrimarySnapshotFromCloud();
    let adminUser: StaffUser =
      primary?.users?.find((u) => u.id === DEFAULT_SUPER_ADMIN_ID) ?? getDefaultSuperAdminProfile();
    if (typeof fullName === 'string' && fullName.trim()) {
      adminUser = { ...adminUser, fullName: fullName.trim() };
    }
    adminUser = { ...adminUser, passwordHash: '', lastSignInAt: now };

    const token = signAuthToken(adminUser);
    res.json({
      ok: true,
      token,
      user: adminUser,
      snapshot: primary ? sanitizeSnapshotForClient(primary) : null,
      message: 'Super Administrateur activé avec hachage serveur sécurisé.',
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(`login:${ip}`, 30, 5 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          message: 'Trop de tentatives de connexion. Patientez quelques minutes.',
        });
        return;
      }

      const { identifier, password } = req.body ?? {};
      if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
        res.status(400).json({ ok: false, message: 'Identifiant et mot de passe requis.' });
        return;
      }

      const normalized = identifier.trim().toLowerCase();
      let creds: Record<string, CredentialRecord> = cachedCredentials;
      try {
        creds = await ensureCredentialsLoaded();
      } catch {
        creds = cachedCredentials;
      }

      let primary: ParkStateSnapshot | null = null;
      try {
        primary = await loadPrimarySnapshotFromCloud();
      } catch {
        primary = cachedPrimarySnapshot;
      }

      const defaultAdmin = getDefaultSuperAdminProfile();
      const usersList: StaffUser[] =
        primary && Array.isArray(primary.users) && primary.users.length > 0
          ? [...primary.users]
          : [defaultAdmin];

      if (!usersList.some((u) => u.id === DEFAULT_SUPER_ADMIN_ID)) {
        usersList.unshift(defaultAdmin);
      }

      const matchedUser = usersList.find(
        (u) => u.email.toLowerCase() === normalized || u.username.toLowerCase() === normalized
      );

      if (!matchedUser) {
        res.status(401).json({ ok: false, message: 'Identifiant ou mot de passe incorrect.' });
        return;
      }

      if (!matchedUser.isActive) {
        res.status(403).json({
          ok: false,
          message: 'Ce compte est désactivé. Contactez un administrateur.',
        });
        return;
      }

      const envAdminPwd = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
      const storedCred = creds[matchedUser.id];
      let passwordValid = false;

      if (matchedUser.id === DEFAULT_SUPER_ADMIN_ID && envAdminPwd) {
        passwordValid = timingSafeStringEqual(password, envAdminPwd);
      }

      if (!passwordValid && storedCred?.passwordHash) {
        passwordValid = verifyPasswordScrypt(password, storedCred.passwordHash);
      }

      if (!passwordValid) {
        res.status(401).json({ ok: false, message: 'Identifiant ou mot de passe incorrect.' });
        return;
      }

      const now = new Date().toISOString();
      const safeUser: StaffUser = {
        ...matchedUser,
        passwordHash: '',
        lastSignInAt: now,
      };

      const token = signAuthToken(safeUser);
      res.json({
        ok: true,
        token,
        user: safeUser,
        snapshot: primary ? sanitizeSnapshotForClient(primary) : null,
        message: `Bienvenue, ${safeUser.fullName}.`,
      });
    } catch {
      res.status(500).json({
        ok: false,
        message: 'Erreur interne lors de la vérification des identifiants.',
      });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const auth = req.auth!;
      const primary = await loadPrimarySnapshotFromCloud();
      const matched =
        primary?.users?.find((u) => u.id === auth.sub) ??
        (auth.sub === DEFAULT_SUPER_ADMIN_ID ? getDefaultSuperAdminProfile() : null);

      if (!matched || !matched.isActive) {
        res.status(401).json({ ok: false, message: 'Compte introuvable ou désactivé.' });
        return;
      }
      res.json({ ok: true, user: { ...matched, passwordHash: '' } });
    } catch {
      res.status(500).json({ ok: false, message: 'Impossible de vérifier la session.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.auth?.jti) {
      revokedTokenIds.add(req.auth.jti);
    }
    res.json({ ok: true, message: 'Session fermée.' });
  });

  // Set or update a user password securely on the server (scrypt hash, never stored on client)
  app.post('/api/auth/set-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const { userId, username, email, newPassword } = req.body ?? {};
    if (typeof userId !== 'string' || !userId.trim()) {
      res.status(400).json({ ok: false, message: 'Identifiant utilisateur manquant.' });
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 10) {
      res.status(400).json({
        ok: false,
        message: 'Le mot de passe doit contenir au moins 10 caractères.',
      });
      return;
    }

    const isSelf = auth.sub === userId;
    const isAdmin = Array.isArray(auth.roles) && auth.roles.includes('admin');
    if (!isSelf && !isAdmin) {
      res.status(403).json({
        ok: false,
        message: 'Vous n’êtes pas autorisé à modifier le mot de passe d’un autre compte.',
      });
      return;
    }

    await ensureCredentialsLoaded();
    const existing = cachedCredentials[userId];
    const now = new Date().toISOString();
    cachedCredentials[userId] = {
      userId,
      username:
        typeof username === 'string' && username.trim()
          ? username.trim().toLowerCase()
          : existing?.username || '',
      email:
        typeof email === 'string' && email.trim()
          ? email.trim().toLowerCase()
          : existing?.email || '',
      passwordHash: hashPasswordScrypt(newPassword),
      updatedAt: now,
    };
    await persistCredentialsToCloud();

    res.json({
      ok: true,
      message: 'Mot de passe chiffré (scrypt) et enregistré côté serveur.',
    });
  });

  // --- Health & integration readiness (never returns secret values) ---
  app.get('/api/integrations/status', (_req, res) => {
    const { url: supabaseUrl, key: supabaseKey } = resolveSupabaseEnv();
    const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);
    const r2Configured = Boolean(
      normalizeR2Endpoint(process.env.R2_ENDPOINT || '', process.env.R2_ACCOUNT_ID || '') &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY
    );
    const resendConfigured = Boolean(process.env.RESEND_API_KEY);

    res.json({
      ok: true,
      supabaseConfigured,
      r2Configured,
      resendConfigured,
      r2Bucket: process.env.R2_BUCKET_NAME || process.env.R2_BUCKET || 'ecopark-cameroun',
      missingSecrets: [
        ...(!supabaseUrl ? ['SUPABASE_URL'] : []),
        ...(!supabaseKey ? ['SUPABASE_SECRET_KEY'] : []),
        ...(!r2Configured ? ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] : []),
        ...(!resendConfigured ? ['RESEND_API_KEY'] : []),
      ],
    });
  });

  // --- Send reservation / QR ticket email via Resend (used by staff & public portal, rate-limited) ---
  app.post('/api/emails/send-ticket', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`email:${ip}`, 30, 10 * 60 * 1000)) {
      res.status(429).json({ ok: false, message: 'Limite d’envoi d’e-mails atteinte. Réessayez plus tard.' });
      return;
    }

    const {
      to,
      customerName,
      reservationRef,
      ticketRef,
      reservationDate,
      validDate,
      timeSlot,
      persons,
      expectedAmountLabel,
      expectedAmountFormatted,
      depositPaidLabel,
      depositPaidFormatted,
      balanceDueLabel,
      qrDataUrl,
      parkName,
    } = req.body ?? {};

    const finalDate = reservationDate || validDate || '';
    const finalExpected = expectedAmountLabel || expectedAmountFormatted || '—';
    const finalDeposit = depositPaidLabel || depositPaidFormatted || '0 FCFA';
    const finalBalance = balanceDueLabel || 'Selon règlement à l’accueil';

    if (typeof to !== 'string' || !SAFE_EMAIL_RE.test(to.trim())) {
      res.status(400).json({ ok: false, message: 'Adresse e-mail destinataire invalide.' });
      return;
    }

    const client = getResendClient();
    if (!client) {
      res.json({
        ok: false,
        delivered: false,
        status: 'pending_config',
        mode: 'pending_config',
        message:
          'Réservation et billet QR générés localement. Ajoutez RESEND_API_KEY dans les secrets serveur pour activer l’envoi automatique par e-mail.',
      });
      return;
    }

    try {
      const attachments: { filename: string; content: Buffer }[] = [];
      if (typeof qrDataUrl === 'string' && qrDataUrl.startsWith('data:image/png;base64,')) {
        const b64 = qrDataUrl.slice('data:image/png;base64,'.length);
        attachments.push({
          filename: `billet-qr-${String(ticketRef || 'ecopark').replace(/[^a-zA-Z0-9_-]/g, '')}.png`,
          content: Buffer.from(b64, 'base64'),
        });
      }

      const html = `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #14281D; max-width: 560px; margin: 0 auto; border: 1px solid #E2E8DF; border-radius: 12px; overflow: hidden;">
          <div style="background: #0E5A33; color: #FFFFFF; padding: 20px 24px;">
            <h1 style="margin: 0; font-size: 20px;">${escapeHtml(parkName || 'EcoPark Cameroun')}</h1>
            <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">Confirmation de réservation & Billet QR officiel</p>
          </div>
          <div style="padding: 24px; background: #FFFFFF;">
            <p style="margin-top: 0;">Bonjour <strong>${escapeHtml(customerName)}</strong>,</p>
            <p>Votre réservation au parc est bien enregistrée. Présentez la référence du billet ou le QR code en pièce jointe à l’entrée.</p>
            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Référence réservation</td><td style="padding: 8px; font-weight: bold; border-bottom: 1px solid #E2E8DF;">${escapeHtml(reservationRef)}</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Billet QR</td><td style="padding: 8px; font-weight: bold; color: #0E5A33; border-bottom: 1px solid #E2E8DF;">${escapeHtml(ticketRef)}</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Date & créneau</td><td style="padding: 8px; border-bottom: 1px solid #E2E8DF;">${escapeHtml(finalDate)} · ${escapeHtml(timeSlot)}</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Visiteurs</td><td style="padding: 8px; border-bottom: 1px solid #E2E8DF;">${escapeHtml(persons)} personne(s)</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Total prévu</td><td style="padding: 8px; border-bottom: 1px solid #E2E8DF;">${escapeHtml(finalExpected)}</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3; border-bottom: 1px solid #E2E8DF;">Acompte réglé</td><td style="padding: 8px; color: #16A34A; font-weight: bold; border-bottom: 1px solid #E2E8DF;">${escapeHtml(finalDeposit)}</td></tr>
              <tr><td style="padding: 8px; background: #F5F7F3;">Solde à l’arrivée</td><td style="padding: 8px; font-weight: bold;">${escapeHtml(finalBalance)}</td></tr>
            </table>
            <p style="font-size: 12px; color: #5F7367; margin-bottom: 0;">Ce message a été envoyé automatiquement par EcoPark Cameroun.</p>
          </div>
        </div>
      `;

      const { data, error } = await client.resend.emails.send({
        from: client.from,
        to: [to.trim()],
        subject: `Votre billet EcoPark Cameroun — ${String(ticketRef || reservationRef || '')}`,
        html,
        attachments: attachments.length > 0 ? attachments : undefined,
      });

      if (error) {
        res.status(502).json({ ok: false, delivered: false, message: error.message });
        return;
      }

      res.json({
        ok: true,
        delivered: true,
        emailId: data?.id ?? null,
        message: `E-mail de confirmation envoyé à ${to.trim()} via Resend.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        delivered: false,
        message: err instanceof Error ? err.message : 'Erreur lors de l’envoi Resend.',
      });
    }
  });

  // --- Archive PDF/CSV/JSON to Cloudflare R2 (Authenticated) ---
  app.post('/api/storage/archive', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { folder, filename, contentType, contentBase64, jsonContent } = req.body ?? {};
    if (typeof folder !== 'string' || !ALLOWED_FOLDERS.has(folder)) {
      res.status(400).json({ ok: false, message: 'Dossier R2 non autorisé.' });
      return;
    }
    if (typeof filename !== 'string' || !SAFE_FILENAME_RE.test(filename)) {
      res.status(400).json({ ok: false, message: 'Nom de fichier invalide.' });
      return;
    }

    const r2 = getR2Client();
    if (!r2) {
      res.json({
        ok: false,
        mode: 'pending_config',
        message:
          'Cloudflare R2 non encore configuré côté serveur (ajoutez R2_ACCOUNT_ID, R2_ACCESS_KEY_ID et R2_SECRET_ACCESS_KEY dans les secrets).',
      });
      return;
    }

    try {
      const datePrefix = new Date().toISOString().slice(0, 10);
      const objectKey = `${folder}/${datePrefix}/${filename}`;
      const bodyBuffer =
        typeof contentBase64 === 'string'
          ? Buffer.from(contentBase64, 'base64')
          : Buffer.from(JSON.stringify(jsonContent ?? {}, null, 2), 'utf-8');

      await r2.client.send(
        new PutObjectCommand({
          Bucket: r2.bucket,
          Key: objectKey,
          Body: bodyBuffer,
          ContentType: typeof contentType === 'string' ? contentType : 'application/json',
        })
      );

      const signedUrl = await getSignedUrl(
        r2.client,
        new GetObjectCommand({ Bucket: r2.bucket, Key: objectKey }),
        { expiresIn: 300 }
      );

      res.json({
        ok: true,
        objectKey,
        signedUrl,
        message: `Document archivé sur Cloudflare R2 (${objectKey}).`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur d’archivage Cloudflare R2.',
      });
    }
  });

  // Enforce server-side RBAC on sensitive snapshot slices during sync
  function enforceSyncRbac(
    auth: AuthTokenPayload,
    remote: ParkStateSnapshot | null,
    incoming: ParkStateSnapshot
  ): ParkStateSnapshot {
    if (!remote || (Array.isArray(auth.roles) && auth.roles.includes('admin'))) {
      return incoming;
    }
    // Non-admin callers may only update their own fullName/phone/lastSignInAt, never roles/isActive/other users/settings/services
    const incomingSelf = Array.isArray(incoming.users)
      ? incoming.users.find((u) => u.id === auth.sub)
      : undefined;
    const protectedUsers = (remote.users ?? []).map((u) =>
      u.id === auth.sub && incomingSelf
        ? {
            ...u,
            fullName: incomingSelf.fullName || u.fullName,
            phone: incomingSelf.phone ?? u.phone,
            lastSignInAt: incomingSelf.lastSignInAt || u.lastSignInAt,
            passwordHash: '',
          }
        : { ...u, passwordHash: '' }
    );
    return {
      ...incoming,
      users: protectedUsers,
      settings: remote.settings,
      services: remote.services,
      priceHistory: remote.priceHistory,
    };
  }

  // --- Multi-device Merged Sync with Supabase PostgreSQL (Authenticated) ---
  app.post('/api/sync/supabase-merge', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const { snapshot } = req.body ?? {};
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(400).json({ ok: false, message: 'Instantané manquant.' });
      return;
    }
    const sb = getSupabaseAdmin();
    if (!sb) {
      res.json({
        ok: false,
        mode: 'pending_config',
        message:
          'Supabase non encore configuré côté serveur (ajoutez SUPABASE_URL et SUPABASE_SECRET_KEY dans les secrets).',
      });
      return;
    }
    try {
      const remote = await loadPrimarySnapshotFromCloud();
      const guardedIncoming = enforceSyncRbac(auth, remote, snapshot as ParkStateSnapshot);
      const merged = mergeParkSnapshots(remote, guardedIncoming);
      const saved = await savePrimarySnapshotToCloud(merged, auth.username || auth.sub);
      if (!saved.ok) {
        res.status(502).json({
          ok: false,
          message: `Supabase : ${saved.error}`,
        });
        return;
      }
      res.json({
        ok: true,
        snapshot: merged,
        syncRevision: merged.syncRevision ?? 1,
        updatedAt: merged.updatedAt ?? new Date().toISOString(),
        message: `Synchronisation multi-postes fusionnée (révision #${merged.syncRevision ?? 1}).`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur fusion Supabase.',
      });
    }
  });

  // Explicit push (also performs safe merge, RBAC check & strips password fields)
  app.post('/api/sync/supabase-push', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const { snapshot } = req.body ?? {};
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(400).json({ ok: false, message: 'Instantané manquant.' });
      return;
    }
    const sb = getSupabaseAdmin();
    if (!sb) {
      res.json({
        ok: false,
        mode: 'pending_config',
        message:
          'Supabase non encore configuré côté serveur (ajoutez SUPABASE_URL et SUPABASE_SECRET_KEY dans les secrets).',
      });
      return;
    }
    try {
      const remote = await loadPrimarySnapshotFromCloud();
      const guardedIncoming = enforceSyncRbac(auth, remote, snapshot as ParkStateSnapshot);
      const merged = mergeParkSnapshots(remote, guardedIncoming);
      const saved = await savePrimarySnapshotToCloud(merged, auth.username || auth.sub);
      if (!saved.ok) {
        res.status(502).json({
          ok: false,
          message: `Supabase : ${saved.error} (exécutez supabase/schema.sql dans SQL Editor si la table park_snapshots n’existe pas encore).`,
        });
        return;
      }
      res.json({
        ok: true,
        snapshot: merged,
        syncRevision: merged.syncRevision ?? 1,
        message: `Données fusionnées et synchronisées vers Supabase PostgreSQL (révision #${merged.syncRevision ?? 1}).`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur réseau Supabase.',
      });
    }
  });

  app.get('/api/sync/supabase-pull', requireAuth, async (_req: AuthenticatedRequest, res) => {
    const sb = getSupabaseAdmin();
    if (!sb) {
      res.json({ ok: false, mode: 'pending_config', message: 'Supabase non configuré.' });
      return;
    }
    try {
      const { data, error } = await sb
        .from('park_snapshots')
        .select('payload, updated_at, updated_by')
        .eq('id', 'primary')
        .maybeSingle();
      if (error) {
        res.status(502).json({ ok: false, message: error.message });
        return;
      }
      if (!data) {
        res.json({ ok: true, snapshot: null, message: 'Aucun instantané enregistré dans Supabase.' });
        return;
      }
      const clean = sanitizeSnapshotForClient(data.payload as ParkStateSnapshot);
      cachedPrimarySnapshot = clean;
      res.json({
        ok: true,
        snapshot: clean,
        syncRevision: clean.syncRevision ?? 0,
        updatedAt: data.updated_at,
        updatedBy: data.updated_by,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur lecture Supabase.',
      });
    }
  });

  // --- PUBLIC PORTAL ENDPOINTS (Zero PII read + rate-limited online booking sync) ---
  app.get('/api/public/catalog', async (_req, res) => {
    try {
      const primary = await loadPrimarySnapshotFromCloud();
      if (!primary) {
        res.json({ ok: true, settings: null, services: [] });
        return;
      }
      const s = primary.settings;
      const publicSettings = {
        parkName: s.parkName,
        address: s.address,
        phone: s.phone,
        email: s.email,
        currency: s.currency,
        currencyCode: s.currencyCode,
        timezone: s.timezone,
        maxCapacity: s.maxCapacity,
        openingHours: s.openingHours,
        logoUrl: s.logoUrl,
      };
      const publicServices = (primary.services ?? []).filter(
        (srv) =>
          srv.isActive &&
          ['entree', 'visite_guidee', 'loisir', 'restauration', 'espace'].includes(srv.category)
      );
      res.json({ ok: true, settings: publicSettings, services: publicServices });
    } catch {
      res.status(500).json({ ok: false, message: 'Catalogue public temporairement indisponible.' });
    }
  });

  app.post('/api/public/booking', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`public-booking:${ip}`, 10, 5 * 60 * 1000)) {
      res.status(429).json({ ok: false, message: 'Trop de réservations depuis cette connexion. Patientez quelques minutes.' });
      return;
    }
    const { customer, reservation, ticket, payment, notification } = req.body ?? {};
    if (!reservation?.id || !ticket?.id || !reservation?.customerName) {
      res.status(400).json({ ok: false, message: 'Données de réservation incomplètes.' });
      return;
    }
    try {
      const remote = await loadPrimarySnapshotFromCloud();
      if (!remote) {
        res.json({ ok: true, persisted: false });
        return;
      }
      const incomingDelta: ParkStateSnapshot = {
        ...remote,
        customers: customer ? [customer, ...(remote.customers ?? [])] : remote.customers ?? [],
        reservations: [reservation, ...(remote.reservations ?? [])],
        tickets: [ticket, ...(remote.tickets ?? [])],
        payments: payment ? [payment, ...(remote.payments ?? [])] : remote.payments ?? [],
        notifications: notification
          ? [notification, ...(remote.notifications ?? [])]
          : remote.notifications ?? [],
        counters: {
          ...(remote.counters ?? {}),
          CLI: (remote.counters?.CLI ?? 0) + (customer ? 1 : 0),
          RES: (remote.counters?.RES ?? 0) + 1,
          TKT: (remote.counters?.TKT ?? 0) + 1,
          PAY: (remote.counters?.PAY ?? 0) + (payment ? 1 : 0),
          REC: (remote.counters?.REC ?? 0) + (payment ? 1 : 0),
        },
        updatedAt: new Date().toISOString(),
      };
      const merged = mergeParkSnapshots(remote, incomingDelta);
      const saved = await savePrimarySnapshotToCloud(merged, 'portail-public');
      res.json({ ok: saved.ok, persisted: saved.ok });
    } catch {
      res.status(500).json({ ok: false, message: 'Impossible de synchroniser la réservation en ligne.' });
    }
  });

  const httpServer = http.createServer(app);

  const resolveRequestOrigin = (req: express.Request): string => {
    const forwardedHost = req.get('x-forwarded-host');
    const host = (forwardedHost || req.get('host') || '').split(',')[0].trim();
    const forwardedProto = (req.get('x-forwarded-proto') || req.protocol || 'https')
      .split(',')[0]
      .trim();
    if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
      return `${forwardedProto}://${host}`;
    }
    if (process.env.APP_URL) {
      return process.env.APP_URL.replace(/\/+$/, '');
    }
    return host ? `${forwardedProto}://${host}` : `http://localhost:${PORT}`;
  };

  const injectOriginMeta = (html: string, req: express.Request): string => {
    const origin = resolveRequestOrigin(req);
    return html.replace(/__APP_ORIGIN__/g, origin);
  };

  // Frontend serving: Vite middleware in dev, dist/ in production
  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : undefined,
      },
      appType: 'custom',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patchedCode = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled via DISABLE_HMR=true */'
            )
            .replace(
              /this\.transport\.send\(payload\)\.catch\(\(err\) => \{\s*this\.logger\.error\(err\);\s*\}\);/,
              '/* HMR send disabled via DISABLE_HMR=true */'
            );
          res.status(200).type('application/javascript').send(patchedCode);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).type('text/html').send(injectOriginMeta(transformed, req));
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('index.html') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(404).json({ ok: false, message: 'Route API introuvable.' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        const rawHtml = fs.readFileSync(indexHtml, 'utf-8');
        res
          .status(200)
          .set('Cache-Control', 'no-store, no-cache, must-revalidate')
          .type('text/html')
          .send(injectOriginMeta(rawHtml, req));
      } else {
        res.status(404).send('Build manquant (dist/index.html).');
      }
    });
  }

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.originalUrl.startsWith('/api/')) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur serveur interne.',
      });
      return;
    }
    next(err);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`EcoPark Cameroun server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
