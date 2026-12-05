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
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  fs.createReadStream(resolved).pipe(res);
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
      if (pathname === '/' || pathname === '/dashboard' || pathname === '/index.html') {
        return sendStatic(res, path.join(PUBLIC_DIR, 'index.html'));
      }

      const relPath = pathname.replace(/^\/+/, '');
      const assetPath = path.join(PUBLIC_DIR, relPath);
      if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
        return sendStatic(res, assetPath);
      }

      // SPA Fallback
      return sendStatic(res, path.join(PUBLIC_DIR, 'index.html'));
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message || 'Internal server error' }));
      }
    }
  });
}

function startDashboardServer(client, { port = Number(process.env.DASHBOARD_PORT || process.env.PORT || 3000), host = '0.0.0.0' } = {}) {
  if (process.env.DASHBOARD_ENABLED === '0') return null;

  const server = createDashboardServer(client);
  server.listen(port, host, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`${ANSI.green}[PeaceX] [Web] ✓ 3D Dashboard listening on http://localhost:${boundPort}${ANSI.reset}`);
  });
  server.on('error', (err) => {
    console.error(`[PeaceX] [Web] Dashboard server error (${err.code}): ${err.message}`);
  });
  return server;
}

module.exports = { createDashboardServer, startDashboardServer };
