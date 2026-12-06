/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 *
 * WEB DASHBOARD SERVER
 *
 * Zero-dependency HTTP server running inside the bot process so Discord
 * slash commands and the Web Dashboard share the exact same live state.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('node:url');
const { ANSI } = require('../utils/decorations');
const { handleLogin, handleCallback, handleLogout } = require('./auth');
const { handleApiRequest } = require('./api');

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendStatic(res, filePath) {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const buf = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': buf.length,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  res.end(buf);
}

function sendIndexHtml(res) {
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const cssPath = path.join(PUBLIC_DIR, 'styles.css');
  const jsPath = path.join(PUBLIC_DIR, 'app.js');

  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf8');
    html = html.replace('<link rel="stylesheet" href="/styles.css" />', () => `<style>\n${css}\n</style>`);
  }
  if (fs.existsSync(jsPath)) {
    const js = fs.readFileSync(jsPath, 'utf8');
    const swCleanup = 'if(window.navigator&&navigator.serviceWorker){navigator.serviceWorker.getRegistrations().then(function(r){r.forEach(function(reg){reg.unregister();});}).catch(function(){});}';
    html = html.replace('<script src="/app.js"></script>', () => `<script>${swCleanup}</script>\n<script>\n${js}\n</script>`);
  }

  const buf = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  res.end(buf);
}

function createDashboardServer(client) {
  return http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || 'localhost';
      const urlObj = new URL(req.url || '/', `http://${host}`);
      const pathname = urlObj.pathname;

      // OAuth2 Routes
      if (pathname === '/auth/login' && req.method === 'GET') {
        return await handleLogin(req, res, client);
      }
      if (pathname === '/auth/callback' && req.method === 'GET') {
        return await handleCallback(req, res, client, urlObj);
      }
      if (pathname === '/auth/logout' && req.method === 'POST') {
        return handleLogout(req, res);
      }

      // REST API Bridge
      if (pathname.startsWith('/api/')) {
        const handled = await handleApiRequest(req, res, client, urlObj);
        if (handled === false) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unknown API route' }));
        }
        return;
      }

      // Static Assets & SPA Routes
      if (pathname === '/docs' || pathname === '/docs/' || pathname.startsWith('/docs/')) {
        return sendStatic(res, path.join(PUBLIC_DIR, 'docs.html'));
      }
      if (pathname === '/' || pathname === '/dashboard' || pathname === '/index.html') {
        return sendIndexHtml(res);
      }

      const relPath = pathname.replace(/^\/+/, '');
      const assetPath = path.join(PUBLIC_DIR, relPath);
      if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
        return sendStatic(res, assetPath);
      }

      // SPA Fallback
      return sendIndexHtml(res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message || 'Internal server error' }));
      }
    }
  });
}

function startDashboardServer(client, { port = Number(process.env.DASHBOARD_PORT || process.env.PORT || 2903), host = process.env.DASHBOARD_HOST || undefined } = {}) {
  if (process.env.DASHBOARD_ENABLED === '0') return null;

  const server = createDashboardServer(client);
  const onListen = () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`${ANSI.green}[PeaceX] [Web] ✓ 3D Dashboard listening on http://localhost:${boundPort}${ANSI.reset}`);
  };
  if (host) server.listen(port, host, onListen);
  else server.listen(port, onListen);
  server.on('error', (err) => {
    console.error(`[PeaceX] [Web] Dashboard server error (${err.code}): ${err.message}`);
  });
  return server;
}

module.exports = { createDashboardServer, startDashboardServer };
