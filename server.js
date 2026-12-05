const express = require('express');
const fs = require('fs');
const path = require('path');

// Load local .env file when present (never overrides platform Settings > Secrets)
const localEnvPath = path.join(__dirname, '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(localEnvPath)) {
  try {
    process.loadEnvFile(localEnvPath);
  } catch {
    // Ignore malformed optional local .env
  }
}

const { getSummaryConfig, generateClinicalOnePager } = require('./lib/summary-service');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = __dirname;

app.use(express.json({ limit: '64kb' }));

// Prevent serving server/config/library files as static assets
const BLOCKED_PREFIXES = [
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/vercel.json',
  '/metadata.json',
  '/.env',
  '/.env.example',
  '/lib',
  '/node_modules',
  '/tests',
];
app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (BLOCKED_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(prefix + '/'))) {
    return res.status(404).send('Not found');
  }
  next();
});

// Clinical One-Pager AI Configuration (non-secret availability flags only)
app.get('/api/summary-config', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getSummaryConfig());
});

// Clinical One-Pager Summary & Analysis Generation (MedGemma 2 + Gemini 4 Neon / Hydrogen)
app.post('/api/clinical-summary', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { input, engine, medgemmaVariant, geminiVariant } = req.body || {};
    const result = await generateClinicalOnePager({ input, engine, medgemmaVariant, geminiVariant });
    res.json(result);
  } catch (err) {
    const status = Number.isInteger(err && err.statusCode) ? err.statusCode : 500;
    const message = err && typeof err.message === 'string'
      ? err.message
      : 'Unexpected error while generating the clinical one-pager summary.';
    res.status(status).json({
      error: message,
      code: (err && err.code) || 'SUMMARY_GENERATION_FAILED',
    });
  }
});

// Ensure unknown /api routes and JSON parse errors always return JSON (never HTML)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.', code: 'API_NOT_FOUND' });
});

app.use((err, req, res, next) => {
  if (req.path && req.path.startsWith('/api')) {
    const status = Number.isInteger(err && err.status) ? err.status : 400;
    return res.status(status).json({
      error: (err && err.message) || 'Invalid API request payload.',
      code: 'API_REQUEST_ERROR',
    });
  }
  return next(err);
});

// Stub Vercel Web Analytics script so it does not 404 in local/AI Studio preview
app.get('/_vercel/insights/script.js', (_req, res) => {
  res.type('application/javascript').send('// Vercel analytics disabled in preview\n');
});

app.use(
  express.static(ROOT_DIR, {
    index: 'index.html',
    dotfiles: 'ignore',
    extensions: ['html'],
  })
);

app.get('/', (_req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});

