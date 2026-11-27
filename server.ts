import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Resend } from 'resend';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Server-side integration clients (read exclusively from process.env)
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Health & integration readiness (never returns secret values)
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

  // Send reservation / QR ticket email via Resend
  app.post('/api/emails/send-ticket', async (req, res) => {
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

  // Archive PDF or JSON backup to Cloudflare R2
  app.post('/api/storage/archive', async (req, res) => {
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

  // Push / Pull snapshot with Supabase PostgreSQL (table: park_snapshots)
  app.post('/api/sync/supabase-push', async (req, res) => {
    const { snapshot, updatedBy } = req.body ?? {};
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
      const { error } = await sb.from('park_snapshots').upsert({
        id: 'primary',
        payload: snapshot,
        updated_by: typeof updatedBy === 'string' ? updatedBy.slice(0, 120) : 'system',
        updated_at: new Date().toISOString(),
      });
      if (error) {
        res.status(502).json({
          ok: false,
          message: `Supabase : ${error.message} (exécutez supabase/schema.sql dans SQL Editor si la table park_snapshots n’existe pas encore).`,
        });
        return;
      }
      res.json({ ok: true, message: 'Données synchronisées vers Supabase PostgreSQL.' });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur réseau Supabase.',
      });
    }
  });

  app.get('/api/sync/supabase-pull', async (_req, res) => {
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
      res.json({
        ok: true,
        snapshot: data.payload,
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
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        const rawHtml = fs.readFileSync(indexHtml, 'utf-8');
        res.status(200).type('text/html').send(injectOriginMeta(rawHtml, req));
      } else {
        res.status(404).send('Build manquant (dist/index.html).');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`EcoPark Cameroun server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
