'use strict';
const express = require('express');
const path    = require('path');
const crypto  = require('crypto');
const bcrypt  = require('bcryptjs');
const fs      = require('fs');

const PORT           = process.env.PORT || 3000;
const DB_FILE        = path.join(__dirname, 'ra_fsp_db.json');
const BACKUP_DIR     = path.join(__dirname, 'backup');
const MAX_BACKUPS    = 50;   // oldest files pruned beyond this count
const BACKUP_THROTTLE_MS = 5 * 60 * 1000; // min gap between on-save backups (5 min)
const BACKUP_VERSION = 'v1.2';
const BACKEND_VERSION = 'v1.2';

// ── Backup directory — created once at startup ────────────────────────────────
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });

// ── In-memory database (loaded once, persisted to disk on every write) ───────
function dbLoad() {
  if (!fs.existsSync(DB_FILE)) return { teams: [], users: [], sessions: [], progress: {} };
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return { teams: [], users: [], sessions: [], progress: {} }; }
}
// Single in-memory copy — eliminates concurrent read/write races
let _mem = dbLoad();
function dbSave() {
  fs.writeFileSync(DB_FILE, JSON.stringify(_mem, null, 2));
}

// ── Progress backup ───────────────────────────────────────────────────────────
let _lastBackupMs = 0;

function writeProgressBackup() {
  try {
    const now   = new Date();
    const stamp = now.toISOString().replace(/:/g, '-').replace(/\..+/, ''); // YYYY-MM-DDTHH-MM-SS
    const file  = path.join(BACKUP_DIR, `progress_${stamp}.json`);
    const snapshot = {
      backup_version : BACKUP_VERSION,
      backup_at      : now.toISOString(),
      user_count     : Object.keys(_mem.progress).length,
      progress       : _mem.progress,
    };
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
    _lastBackupMs = Date.now();

    // Prune oldest files beyond MAX_BACKUPS
    const all = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('progress_') && f.endsWith('.json'))
      .map(f => ({ f, ms: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
      .sort((a, b) => b.ms - a.ms);             // newest first
    all.slice(MAX_BACKUPS).forEach(({ f }) => {
      try { fs.unlinkSync(path.join(BACKUP_DIR, f)); } catch { /* ignore */ }
    });
  } catch (err) {
    console.error('[backup] write failed:', err.message);
  }
}

/** Call after saveProgress — skipped if last backup was < BACKUP_THROTTLE_MS ago */
function maybeBackup() {
  if (Date.now() - _lastBackupMs >= BACKUP_THROTTLE_MS) writeProgressBackup();
}
const db = {
  get teams()    { return _mem.teams; },
  get users()    { return _mem.users; },
  get sessions() { return _mem.sessions; },
  get progress() { return _mem.progress; },

  findUser(pred)    { return _mem.users.find(pred) || null; },
  findTeam(pred)    { return _mem.teams.find(pred) || null; },
  findSession(pred) { return _mem.sessions.find(pred) || null; },

  saveUser(user) {
    const idx = _mem.users.findIndex(u => u.id === user.id);
    if (idx >= 0) _mem.users[idx] = user; else _mem.users.push(user);
    dbSave();
  },
  saveTeam(team) {
    const idx = _mem.teams.findIndex(t => t.id === team.id);
    if (idx >= 0) _mem.teams[idx] = team; else _mem.teams.push(team);
    dbSave();
  },
  saveSession(session) {
    _mem.sessions = _mem.sessions.filter(s => s.token !== session.token && new Date(s.expires_at) > new Date());
    _mem.sessions.push(session);
    dbSave();
  },
  deleteSession(token) {
    _mem.sessions = _mem.sessions.filter(s => s.token !== token && new Date(s.expires_at) > new Date());
    dbSave();
  },
  saveProgress(userId, data) {
    _mem.progress[userId] = { data, updated_at: new Date().toISOString() };
    dbSave();
    maybeBackup();
  },
  getProgress(userId) {
    return _mem.progress[userId] || null;
  },
  nextId(arr) { return arr.length ? Math.max(...arr.map(x => x.id)) + 1 : 1; },
};

// ── Heartbeat — in-memory only, not persisted ────────────────────────────────
const _heartbeats = {}; // userId → timestamp (ms)
const LIVE_THRESHOLD_MS = 90_000; // 90 seconds
function isLive(userId) { return Date.now() - (_heartbeats[userId] || 0) < LIVE_THRESHOLD_MS; }

// ── Express ───────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '10mb' }));
// CORS — allow requests from any origin (nginx proxies /api/* so same-origin in prod)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-API-Token');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
// Never cache the course file — always serve the latest version
app.get('/toi_training.html', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Redirect old course versions to toi_training
['RA_FSP_Training_101.html', 'RA_FSP_Training_102.html', 'RA_FSP_Training_103.html', 'RA_FSP_Training_104.html'].forEach(file => {
  app.get('/' + file, (_req, res) => res.redirect(301, '/toi_training.html'));
});

app.use(express.static(path.join(__dirname, '..')));  // serve HTML course

// ── Auth helpers ──────────────────────────────────────────────────────────────
function getUser(req) {
  // Accept token from query param, custom header, Authorization header, or cookie
  let token = req.query._t ||
              req.headers['x-api-token'] ||
              (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) {
    const cookies = req.headers.cookie || '';
    const m = cookies.match(/ra_fsp_token=([^;]+)/);
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) return null;
  const allSessions = _mem.sessions;
  const session = allSessions.find(s => s.token === token && new Date(s.expires_at) > new Date());
  if (!session) return null;
  return db.findUser(u => u.id === session.user_id) || null;
}
function requireAuth(req, res, next) {
  const user = getUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  req.user = user;
  next();
}
function canView(viewer, targetId) {
  if (viewer.id === targetId)         return true;
  if (viewer.role === 'group_leader') return true;
  if (viewer.role === 'team_leader') {
    const team   = db.findTeam(t => t.leader_id === viewer.id);
    const target = db.findUser(u => u.id === targetId);
    return !!(team && target && target.team_id === team.id);
  }
  return false;
}
function publicUser(u) { return { id: u.id, email: u.email, name: u.name, role: u.role, team_id: u.team_id, must_change_password: !!u.must_change_password, is_reset_admin: u.email === 'ilan.braha.ks@renesas.com', show_tour: !!u.show_tour }; }

// ── DEBUG (remove after fixing) ───────────────────────────────────────────────
app.get('/api/debug', (req, res) => {
  res.json({ headers: req.headers, cookies: req.headers.cookie || '' });
});
app.get('/api/sessions', (req, res) => {
  const cookie = (req.headers.cookie || '').match(/ra_fsp_token=([^;]+)/);
  const cookieToken = cookie ? cookie[1] : null;
  res.json({
    total: _mem.sessions.length,
    cookieToken: cookieToken ? cookieToken.slice(0,8)+'…' : null,
    match: cookieToken ? _mem.sessions.some(s => s.token === cookieToken) : false,
    tokens: _mem.sessions.map(s => s.token.slice(0,8)+'…')
  });
});

// ── Force-logout page — clears browser state and redirects to course ─────────
app.get('/api/logout-page', (req, res) => {
  res.setHeader('Set-Cookie', 'ra_fsp_token=; path=/; max-age=0');
  res.send(`<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Signing out…</title></head><body>
<script>
  localStorage.removeItem('ra_fsp_token');
  localStorage.removeItem('ra_fsp_session');
  localStorage.removeItem('ra_fsp_auth');
  document.cookie='ra_fsp_token=; path=/; max-age=0';
  window.location.href='/ra_101/toi_training.html';
</script>
<p>Clearing session… <a href="/ra_101/toi_training.html">click here if not redirected</a></p>
</body></html>`);
});
app.get('/logout', (req, res) => res.redirect('/api/logout-page'));

// ── POST /api/auth/login ──────────────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Missing credentials' });
  const user = db.findUser(u => u.email.toLowerCase() === email.trim().toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Invalid email or password' });

  const token      = crypto.randomBytes(32).toString('hex');
  const expires_at = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  db.saveSession({ token, user_id: user.id, expires_at });
  // Consume show_tour flag — clear it so it only fires once
  if (user.show_tour) db.saveUser({ ...user, show_tour: false });
  // Set cookie so browser sends token automatically — survives Apache header stripping
  res.setHeader('Set-Cookie', `ra_fsp_token=${token}; Path=/; Max-Age=28800; SameSite=Lax`);
  res.json({ token, user: publicUser(user) });
});

// ── POST /api/auth/logout ─────────────────────────────────────────────────────
app.post('/api/auth/logout', requireAuth, (req, res) => {
  const token = req.query._t || req.headers['x-api-token'] ||
                (req.headers.authorization || '').replace('Bearer ', '') ||
                (req.headers.cookie || '').match(/ra_fsp_token=([^;]+)/)?.[1] || '';
  db.deleteSession(token);
  res.setHeader('Set-Cookie', 'ra_fsp_token=; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ── POST /api/admin/reset-password ────────────────────────────────────────────
// Only Ilan (ilan.braha.ks@renesas.com) can reset any user's password to default
app.post('/api/admin/reset-password', requireAuth, (req, res) => {
  if (req.user.email !== 'ilan.braha.ks@renesas.com')
    return res.status(403).json({ error: 'Not authorized' });
  const { user_id } = req.body || {};
  const target = db.findUser(u => u.id === parseInt(user_id));
  if (!target) return res.status(404).json({ error: 'User not found' });
  const updated = { ...target, password_hash: bcrypt.hashSync('Renesas01', 10), must_change_password: true };
  db.saveUser(updated);
  res.json({ ok: true });
});

// ── POST /api/admin/trigger-tour — force site tour on target user's next login ─
app.post('/api/admin/trigger-tour', requireAuth, (req, res) => {
  if (req.user.email !== 'ilan.braha.ks@renesas.com')
    return res.status(403).json({ error: 'Not authorized' });
  const { user_id } = req.body || {};
  const target = db.findUser(u => u.id === parseInt(user_id));
  if (!target) return res.status(404).json({ error: 'User not found' });
  db.saveUser({ ...target, show_tour: true });
  res.json({ ok: true });
});

// ── DELETE /api/admin/progress/:userId ────────────────────────────────────────
// Clear a user's server-side progress so they can re-sync from their browser
app.delete('/api/admin/progress/:userId', requireAuth, (req, res) => {
  if (req.user.email !== 'ilan.braha.ks@renesas.com')
    return res.status(403).json({ error: 'Not authorized' });
  const targetId = parseInt(req.params.userId);
  if (!db.findUser(u => u.id === targetId)) return res.status(404).json({ error: 'User not found' });
  delete _mem.progress[targetId];
  dbSave();
  res.json({ ok: true });
});

// ── PUT /api/auth/password ────────────────────────────────────────────────────
app.put('/api/auth/password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) return res.status(400).json({ error: 'Missing fields' });
  if (new_password.length < 6) return res.status(400).json({ error: 'Password too short (min 6 chars)' });
  if (!bcrypt.compareSync(current_password, req.user.password_hash))
    return res.status(401).json({ error: 'Current password incorrect' });
  const updated = { ...req.user, password_hash: bcrypt.hashSync(new_password, 10), must_change_password: false };
  db.saveUser(updated);
  res.json({ ok: true });
});

// ── GET /api/progress ─────────────────────────────────────────────────────────
app.get('/api/progress', requireAuth, (req, res) => {
  const row = db.getProgress(req.user.id);
  res.json({ data: row?.data || null, updated_at: row?.updated_at || null });
});

// ── PUT /api/progress ─────────────────────────────────────────────────────────
app.put('/api/progress', requireAuth, (req, res) => {
  db.saveProgress(req.user.id, req.body.data || {});
  res.json({ ok: true });
});

// ── GET /api/progress/:userId ─────────────────────────────────────────────────
app.get('/api/progress/:userId', requireAuth, (req, res) => {
  const targetId = parseInt(req.params.userId);
  if (!canView(req.user, targetId)) return res.status(403).json({ error: 'Access denied' });
  const row = db.getProgress(targetId);
  res.json({ data: row?.data || null, updated_at: row?.updated_at || null });
});

// ── GET /api/users ────────────────────────────────────────────────────────────
app.get('/api/users', requireAuth, (req, res) => {
  let users;
  if (req.user.role === 'group_leader') {
    users = db.users.map(publicUser);
  } else if (req.user.role === 'team_leader') {
    const team = db.findTeam(t => t.leader_id === req.user.id);
    const ids  = new Set([req.user.id, ...(team ? db.users.filter(u => u.team_id === team.id).map(u => u.id) : [])]);
    users = db.users.filter(u => ids.has(u.id)).map(publicUser);
  } else {
    users = [publicUser(req.user)];
  }
  res.json({ users });
});

// ── GET /api/teams ────────────────────────────────────────────────────────────
app.get('/api/teams', requireAuth, (req, res) => {
  const allTeams = db.teams.map(t => {
    const leader = db.findUser(u => u.id === t.leader_id);
    const count  = db.users.filter(u => u.team_id === t.id).length;
    return { ...t, leader_name: leader?.name || '—', member_count: count };
  });
  let teams;
  if      (req.user.role === 'group_leader') teams = allTeams;
  else if (req.user.role === 'team_leader')  teams = allTeams.filter(t => t.leader_id === req.user.id);
  else                                        teams = [];
  res.json({ teams });
});

// ── GET /api/team/progress ────────────────────────────────────────────────────
app.get('/api/team/progress', requireAuth, (req, res) => {
  const isIlan = req.user.email === 'ilan.braha.ks@renesas.com';
  if (req.user.role === 'employee' && !isIlan) return res.status(403).json({ error: 'Access denied' });

  let visibleUsers;
  if (req.user.role === 'group_leader' || isIlan) {
    visibleUsers = db.users;
  } else {
    const team = db.findTeam(t => t.leader_id === req.user.id);
    const ids  = new Set([req.user.id, ...(team ? db.users.filter(u => u.team_id === team.id).map(u => u.id) : [])]);
    visibleUsers = db.users.filter(u => ids.has(u.id));
  }

  const members = visibleUsers.map(u => {
    const row  = db.getProgress(u.id);
    const team = u.team_id ? db.findTeam(t => t.id === u.team_id) : null;
    return { user: { ...publicUser(u), team_name: team?.name || '—' }, data: row?.data || null, updated_at: row?.updated_at };
  });
  const live_user_ids = visibleUsers.filter(u => isLive(u.id)).map(u => u.id);
  res.json({ members, live_user_ids });
});

// ── GET /api/leaderboard — all authenticated users can see the global top 5 ───
app.get('/api/leaderboard', requireAuth, (req, res) => {
  const members = db.users.map(u => {
    const row = db.getProgress(u.id);
    // Only expose ra_fsp_course — no quiz scores, notes, or other private data
    const data = row?.data?.ra_fsp_course
      ? { ra_fsp_course: row.data.ra_fsp_course }
      : null;
    return { user: { id: u.id, name: u.name, email: u.email }, data };
  });

  const live_user_ids = db.users.filter(u => isLive(u.id)).map(u => u.id);
  res.json({ members, live_user_ids });
});

// ── POST /api/auth/heartbeat ─ client pings every 30s to signal online ────────
app.post('/api/auth/heartbeat', requireAuth, (req, res) => {
  _heartbeats[req.user.id] = Date.now();
  res.json({ ok: true });
});

// ── GET /api/version ──────────────────────────────────────────────────────────
app.get('/api/version', (_req, res) => res.json({ version: BACKEND_VERSION }));

// ── GET /api/admin/backups — list available progress snapshots ────────────────
app.get('/api/admin/backups', requireAuth, (req, res) => {
  const isAdmin = req.user.email === 'ilan.braha.ks@renesas.com' || req.user.role === 'group_leader';
  if (!isAdmin) return res.status(403).json({ error: 'Not authorized' });

  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('progress_') && f.endsWith('.json'))
      .map(f => {
        const stat = fs.statSync(path.join(BACKUP_DIR, f));
        return {
          filename : f,
          size_kb  : Math.round(stat.size / 102.4) / 10,
          mtime    : stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => new Date(b.mtime) - new Date(a.mtime));
    res.json({ count: files.length, max_kept: MAX_BACKUPS, backups: files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/admin/backups/:filename — download a specific snapshot ───────────
app.get('/api/admin/backups/:filename', requireAuth, (req, res) => {
  const isAdmin = req.user.email === 'ilan.braha.ks@renesas.com' || req.user.role === 'group_leader';
  if (!isAdmin) return res.status(403).json({ error: 'Not authorized' });

  // Prevent path traversal
  const name = path.basename(req.params.filename);
  if (!name.startsWith('progress_') || !name.endsWith('.json'))
    return res.status(400).json({ error: 'Invalid filename' });

  const full = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'Backup not found' });
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.sendFile(full);
});

// ── Hourly scheduled backup — fires regardless of user activity ───────────────
setInterval(writeProgressBackup, 60 * 60 * 1000);

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  const dbExists = fs.existsSync(DB_FILE);
  console.log(`\n✅  RA FSP Training server  →  http://localhost:${PORT}`);
  console.log(`    Course URL:  http://localhost:${PORT}/toi_training.html`);
  if (!dbExists) console.log('\n⚠️  No database found — run: node seed.js\n');
  else           console.log(`    Database:    ${DB_FILE}`);
  console.log(`    Backup dir:  ${BACKUP_DIR}  (hourly + on each save, max ${MAX_BACKUPS} files)\n`);
  // Write an initial backup at startup so there is always at least one snapshot
  writeProgressBackup();
});

