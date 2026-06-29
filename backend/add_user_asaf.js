'use strict';
// ─────────────────────────────────────────────────────────────────────────────
//  add_user_asaf.js
//  Run ONCE on the remote server to add asaf.vadai.ks@renesas.com
//  without touching any other data in ra_fsp_db.json.
//
//  Usage:
//    cd backend
//    node add_user_asaf.js
// ─────────────────────────────────────────────────────────────────────────────
const fs   = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'ra_fsp_db.json');

// Password hash for "Renesas01" (bcrypt cost 10) — same as all other default users
const RENESAS01_HASH = '$2a$10$qJrD6FtDVwZnelkqtIE3Xu7IhozMYrg.uCgiEtTR7/l8E4DO5R7Pa';

const NEW_USER = {
  email              : 'asaf.vadai.ks@renesas.com',
  password_hash      : RENESAS01_HASH,
  name               : 'Asaf Vadai',
  role               : 'group_leader',   // sees all users / teams / progress
  team_id            : null,             // not counted in any team
  must_change_password: false,
};

// ── Load ──────────────────────────────────────────────────────────────────────
if (!fs.existsSync(DB_FILE)) {
  console.error('ERROR: ra_fsp_db.json not found at', DB_FILE);
  process.exit(1);
}

let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch (e) {
  console.error('ERROR: could not parse ra_fsp_db.json —', e.message);
  process.exit(1);
}

// ── Check ─────────────────────────────────────────────────────────────────────
const existing = db.users.find(u => u.email.toLowerCase() === NEW_USER.email.toLowerCase());
if (existing) {
  console.log(`✅  User "${NEW_USER.email}" already exists (id ${existing.id}). Nothing changed.`);
  process.exit(0);
}

// ── Assign next id ────────────────────────────────────────────────────────────
const nextId = db.users.length ? Math.max(...db.users.map(u => u.id)) + 1 : 1;
const userToAdd = { id: nextId, ...NEW_USER };

// ── Backup original ──────────────────────────────────────────────────────────
const backupPath = DB_FILE + '.bak-before-asaf';
fs.writeFileSync(backupPath, fs.readFileSync(DB_FILE));
console.log(`📦  Backup saved → ${backupPath}`);

// ── Add & save ────────────────────────────────────────────────────────────────
db.users.push(userToAdd);
fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

console.log(`✅  Added user "${NEW_USER.email}" with id ${nextId}`);
console.log(`    role: ${NEW_USER.role} | team_id: ${NEW_USER.team_id} | password: Renesas01`);
console.log('    Restart server (node server.js) to pick up the change.');
