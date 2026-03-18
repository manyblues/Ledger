const express    = require('express');
const Database   = require('better-sqlite3');
const bcrypt     = require('bcryptjs');
const jwt        = require('jsonwebtoken');
const path       = require('path');
const crypto     = require('crypto');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── JWT secret ──────────────────────────────────────────────────
// In production, set this as an environment variable: JWT_SECRET=your_secret
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(64).toString('hex');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Database setup ───────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'ledger.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    created_at    INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id          TEXT    PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    description TEXT    NOT NULL,
    amount      REAL    NOT NULL,
    category    TEXT    NOT NULL,
    date        TEXT    NOT NULL,
    created_at  INTEGER DEFAULT (strftime('%s','now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_expenses_user_date
    ON expenses (user_id, date);
`);

// ── Auth middleware ──────────────────────────────────────────────
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    req.userId   = payload.userId;
    req.username = payload.username;
    next();
  } catch {
    res.status(401).json({ error: 'Token expired or invalid. Please sign in again.' });
  }
}

// ═════════════════════════════════════════════════════════════════
//  AUTH ROUTES
// ═════════════════════════════════════════════════════════════════

// POST /api/auth/register
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body || {};

  if (!username || typeof username !== 'string' || username.trim().length < 2) {
    return res.status(400).json({ error: 'Username must be at least 2 characters.' });
  }
  if (!password || typeof password !== 'string' || password.length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters.' });
  }

  const clean = username.trim().toLowerCase();

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(clean);
  if (existing) {
    return res.status(409).json({ error: 'Username is already taken. Try another.' });
  }

  const hash   = await bcrypt.hash(password, 10);
  const result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(clean, hash);

  const token = jwt.sign({ userId: result.lastInsertRowid, username: clean }, JWT_SECRET, { expiresIn: '30d' });
  res.status(201).json({ token, username: clean });
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const clean = username.trim().toLowerCase();
  const user  = db.prepare('SELECT * FROM users WHERE username = ?').get(clean);

  if (!user) {
    return res.status(401).json({ error: 'No account found with that username.' });
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, username: user.username });
});

// POST /api/auth/verify  — lightweight token check used on page load
app.post('/api/auth/verify', requireAuth, (req, res) => {
  res.json({ valid: true, username: req.username });
});

// ═════════════════════════════════════════════════════════════════
//  EXPENSE ROUTES  (all protected)
// ═════════════════════════════════════════════════════════════════

// GET /api/expenses
// Optional query params: ?year=2024&month=5  (month is 0-indexed, JS convention)
// Returns all expenses if no params, or filtered by month if params provided.
app.get('/api/expenses', requireAuth, (req, res) => {
  const { year, month } = req.query;

  let rows;

  if (year !== undefined && month !== undefined) {
    // month param is 0-indexed (Jan=0). SQLite strftime %m is 01-12.
    const mm = String(parseInt(month, 10) + 1).padStart(2, '0');
    const yy = String(parseInt(year, 10));

    rows = db.prepare(`
      SELECT id, description, amount, category, date
      FROM   expenses
      WHERE  user_id = ?
        AND  strftime('%Y', date) = ?
        AND  strftime('%m', date) = ?
      ORDER  BY date DESC, created_at DESC
    `).all(req.userId, yy, mm);
  } else {
    // Return ALL expenses for this user (used to populate the 12-month chart)
    rows = db.prepare(`
      SELECT id, description, amount, category, date
      FROM   expenses
      WHERE  user_id = ?
      ORDER  BY date DESC, created_at DESC
    `).all(req.userId);
  }

  res.json(rows);
});

// POST /api/expenses
app.post('/api/expenses', requireAuth, (req, res) => {
  const { id, description, amount, category, date } = req.body || {};

  if (!description || amount === undefined || !category || !date) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }
  if (typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({ error: 'Amount must be a positive number.' });
  }

  const expId = id || crypto.randomUUID();

  try {
    db.prepare(`
      INSERT INTO expenses (id, user_id, description, amount, category, date)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(expId, req.userId, description.trim(), amount, category, date);

    res.status(201).json({ id: expId });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return res.status(409).json({ error: 'Duplicate expense ID.' });
    }
    throw err;
  }
});

// DELETE /api/expenses/:id
app.delete('/api/expenses/:id', requireAuth, (req, res) => {
  const result = db.prepare(
    'DELETE FROM expenses WHERE id = ? AND user_id = ?'
  ).run(req.params.id, req.userId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Expense not found.' });
  }

  res.json({ success: true });
});

// ── catch-all: serve index.html for SPA ─────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── global error handler ─────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`\n  🟡  Ledger running →  http://localhost:${PORT}\n`);
});
