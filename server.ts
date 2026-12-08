import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './server/apiApp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createApiApp();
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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`EcoPark Cameroun server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
