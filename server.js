#!/usr/bin/env node
'use strict';
/*
 * A9 Restaurant - order server
 * No dependencies. Serves docs/ (also the GitHub Pages web root) and writes one
 * text file per order into orders/.
 *   node server.js            -> http://localhost:5173
 *   PORT=8080 node server.js
 */
const http = require('node:http');
const fs   = require('node:fs');
const fsp  = require('node:fs/promises');
const path = require('node:path');

const ROOT     = __dirname;
const PUBLIC   = path.join(ROOT, 'docs');   // also the GitHub Pages web root
const ORDERS   = path.join(ROOT, 'orders');
const PORT     = Number(process.env.PORT) || 5173;
const MAX_BODY = 64 * 1024;
const WIDTH    = 52;

const TYPES = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.ico':'image/x-icon', '.txt':'text/plain; charset=utf-8'
};

fs.mkdirSync(ORDERS, { recursive: true });

/* ---------- helpers ---------- */

function istParts(d) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  const o = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  if (o.hour === '24') o.hour = '00';
  return o;
}

function istPretty(d) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short',
    year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
  }).format(d) + ' IST';
}

function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function rupees(n) { return 'Rs ' + Number(n).toLocaleString('en-IN'); }

function slug(s) {
  return String(s).normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, '')
    .trim().replace(/\s+/g, '-').slice(0, 28) || 'guest';
}

async function nextOrderNo(datestamp) {
  const files = await fsp.readdir(ORDERS).catch(() => []);
  const prefix = 'A9-' + datestamp + '-';
  let max = 0;
  for (const f of files) {
    if (f.startsWith(prefix)) {
      const n = parseInt(f.slice(prefix.length, prefix.length + 4), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max + 1;
}

/* ---------- the order slip ---------- */

function renderTicket(o) {
  const L = [];
  const bar = '='.repeat(WIDTH);
  L.push(bar);
  L.push('            A9 RESTAURANT  -  ORDER SLIP');
  L.push('             Ayodhya X Roads, Hyderabad');
  L.push(bar);
  L.push('');
  L.push('Order ID   : ' + o.orderId);
  L.push('Placed at  : ' + o.placedAt);
  L.push('');
  L.push('CUSTOMER');
  L.push('  Name     : ' + o.name);
  L.push('  Phone    : ' + o.phone);
  L.push('');
  L.push('ORDER');
  for (const it of o.items) {
    const left  = '  ' + pad(it.qty + ' x', 5) + it.name;
    const right = rupees(it.price * it.qty);
    const dots  = Math.max(2, WIDTH - left.length - right.length - 2);
    L.push(left + ' ' + '.'.repeat(dots) + ' ' + right);
  }
  L.push('-'.repeat(WIDTH));
  L.push('  ' + pad('Items', 11) + ': ' + o.count);
  L.push('  ' + pad('TOTAL', 11) + ': ' + rupees(o.total));
  L.push(bar);
  L.push('');
  L.push('Thank you. Keep this slip until the order is served.');
  L.push('');
  return L.join('\r\n');
}

/* ---------- validation ---------- */

function validate(body) {
  const errs = [];
  const name  = String((body && body.name) || '').trim().replace(/\s+/g, ' ');
  const phone = String((body && body.phone) || '').trim().replace(/[^\d+ ]/g, '').trim();
  const digits = phone.replace(/\D/g, '');

  if (name.length < 2 || name.length > 60) errs.push('Name must be 2 to 60 characters.');
  else if (!/^[\p{L}\p{M}.'\- ]+$/u.test(name)) errs.push('Name may only hold letters, spaces, apostrophes, dots and hyphens.');
  if (digits.length < 10 || digits.length > 13) errs.push('Phone number must hold 10 to 13 digits.');

  const raw = Array.isArray(body && body.items) ? body.items : [];
  if (raw.length === 0) errs.push('The cart is empty.');
  if (raw.length > 120) errs.push('Too many separate lines in one order.');

  const items = [];
  for (const it of raw) {
    const n = String((it && it.name) || '').trim().slice(0, 44);
    const p = Number(it && it.price);
    const q = Math.floor(Number(it && it.qty));
    if (!n || !Number.isFinite(p) || p < 0 || p > 100000 ||
        !Number.isFinite(q) || q < 1 || q > 99) {
      errs.push('One of the cart lines is not valid.');
      break;
    }
    items.push({ name: n, price: p, qty: q });
  }
  return { errs, name, phone, items };
}

/* ---------- http ---------- */

function sendJSON(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length });
  res.end(b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request body too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function placeOrder(req, res) {
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); }
  catch (e) { return sendJSON(res, 400, { ok: false, errors: ['Could not read the order.'] }); }

  const v = validate(body);
  if (v.errs.length) return sendJSON(res, 400, { ok: false, errors: v.errs });

  const now   = new Date();
  const p     = istParts(now);
  const stamp = p.year + p.month + p.day;
  const seq   = await nextOrderNo(stamp);

  const total = v.items.reduce((s, it) => s + it.price * it.qty, 0);
  const count = v.items.reduce((s, it) => s + it.qty, 0);

  const order = {
    orderId : 'A9-' + stamp + '-' + String(seq).padStart(4, '0'),
    placedAt: istPretty(now),
    name    : v.name,
    phone   : v.phone,
    items   : v.items,
    total, count
  };

  const file = order.orderId + '_' + slug(v.name) + '.txt';
  const full = path.join(ORDERS, file);
  await fsp.writeFile(full, renderTicket(order), 'utf8');

  console.log('[order] ' + order.orderId + '  ' + v.name + '  ' + v.phone +
              '  ' + count + ' item(s)  ' + rupees(total) + '  -> orders/' + file);

  sendJSON(res, 200, {
    ok: true, orderId: order.orderId, placedAt: order.placedAt,
    total, count, file: 'orders/' + file, ticket: renderTicket(order)
  });
}

async function listOrders(req, res) {
  const files = (await fsp.readdir(ORDERS).catch(() => [])).filter(f => f.endsWith('.txt')).sort().reverse();
  const out = [];
  for (const f of files.slice(0, 25)) {
    const st = await fsp.stat(path.join(ORDERS, f)).catch(() => null);
    if (st) out.push({ file: f, bytes: st.size, written: st.mtime.toISOString() });
  }
  sendJSON(res, 200, { ok: true, folder: ORDERS, count: files.length, recent: out });
}

function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath.split('?')[0]); }
  catch (e) { rel = '/'; }
  if (rel === '/' || rel === '') rel = '/index.html';

  const full = path.normalize(path.join(PUBLIC, rel));
  if (full !== PUBLIC && !full.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found: ' + rel);
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(full).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (req.method === 'POST' && url === '/api/order') {
    placeOrder(req, res).catch(e => {
      console.error('[error]', e);
      sendJSON(res, 500, { ok: false, errors: ['The kitchen printer is down: ' + e.message] });
    });
    return;
  }
  if (req.method === 'GET' && url.startsWith('/api/orders')) {
    listOrders(req, res).catch(() => sendJSON(res, 500, { ok: false, errors: ['Could not read the orders folder.'] }));
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url);
  res.writeHead(405, { 'Content-Type': 'text/plain' });
  res.end('Method not allowed');
});

server.listen(PORT, () => {
  console.log('');
  console.log('  A9 Restaurant is open at  http://localhost:' + PORT);
  console.log('  Order slips are written to  ' + ORDERS);
  console.log('  Stop the server with Ctrl+C');
  console.log('');
});
