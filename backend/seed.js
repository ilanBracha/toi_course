'use strict';
/**
 * seed.js — initialize ra_fsp_db.json with all users and teams.
 * Run once: node seed.js
 * Default password for all users: Renesas01
 */

const path   = require('path');
const bcrypt = require('bcryptjs');
const fs     = require('fs');

const DB_FILE      = path.join(__dirname, 'ra_fsp_db.json');
const DEFAULT_PASS = 'Renesas01';
const hash         = bcrypt.hashSync(DEFAULT_PASS, 10);

let db = { teams: [], users: [], sessions: [], progress: {} };
if (fs.existsSync(DB_FILE)) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch {}
}

let nextTeamId = db.teams.length ? Math.max(...db.teams.map(t => t.id)) + 1 : 1;
let nextUserId = db.users.length ? Math.max(...db.users.map(u => u.id)) + 1 : 1;

function getOrCreateTeam(name) {
  let t = db.teams.find(t => t.name === name);
  if (t) return t.id;
  const id = nextTeamId++;
  db.teams.push({ id, name, leader_id: null });
  return id;
}

function addUser(email, name, role, teamId = null) {
  const existing = db.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  if (existing) { console.log(`  ~ already exists: ${email}`); return existing.id; }
  const id = nextUserId++;
  db.users.push({ id, email, password_hash: hash, name, role, team_id: teamId });
  console.log(`  + added: ${name} (${role})`);
  return id;
}

// ── Teams ─────────────────────────────────────────────────────────────────────
const aviadTeamId = getOrCreateTeam("Aviad's Team");
const meirTeamId  = getOrCreateTeam("Meir's Team");

// ── Group leaders ─────────────────────────────────────────────────────────────
console.log('\nGroup Leaders:');
addUser('rina.zelman.rj@renesas.com', 'Rina Zelman', 'group_leader');
addUser('ilan.braha.ks@renesas.com',  'Ilan Braha',  'group_leader');

// ── Team leaders ──────────────────────────────────────────────────────────────
console.log('\nTeam Leaders:');
const aviadId = addUser('aviad.brikman.px@renesas.com', 'Aviad Brikman', 'team_leader', aviadTeamId);
const meirId  = addUser('meir.berger.rj@renesas.com',  'Meir Berger',   'team_leader', meirTeamId);

// ── Rina's direct reports (no sub-team) ───────────────────────────────────────
console.log("\nRina's Direct Reports:");
addUser('lior.yaron.ks@renesas.com',      'Lior Yaron',    'employee');
addUser('stas.uhman.ks@renesas.com',      'Stas Uhman',    'employee');
addUser('izik.goldraich.bx@renesas.com',  'Izik Goldraich','employee');

// ── Aviad's team ──────────────────────────────────────────────────────────────
console.log("\nAviad's Team:");
addUser('moran.daori.xg@renesas.com',  'Moran Daori',  'employee', aviadTeamId);
addUser('eli.carmi.jz@renesas.com',    'Eli Carmi',    'employee', aviadTeamId);
addUser('elad.timstit.ue@renesas.com', 'Elad Timstit', 'employee', aviadTeamId);
addUser('gal.natan.cp@renesas.com',    'Gal Natan',    'employee', aviadTeamId);
addUser('matan.cohen.yw@renesas.com',  'Matan Cohen',  'employee', aviadTeamId);

// ── Meir's team ───────────────────────────────────────────────────────────────
console.log("\nMeir's Team:");
addUser('dror.pooyae.rj@renesas.com',  'Dror Pooyae',  'employee', meirTeamId);
addUser('itai.rashti.rj@renesas.com',  'Itai Rashti',  'employee', meirTeamId);
addUser('alon.hartal.rj@renesas.com',  'Alon Hartal',  'employee', meirTeamId);
addUser('noa.seneor.xg@renesas.com',   'Noa Seneor',   'employee', meirTeamId);
addUser('gal.gur.jx@renesas.com',      'Gal Gur',      'employee', meirTeamId);
addUser('elina.demyan.xm@renesas.com', 'Elina Demyan', 'employee', meirTeamId);
addUser('tal.amran.cp@renesas.com',    'Tal Amran',    'employee', meirTeamId);

// ── Set team leader_ids ───────────────────────────────────────────────────────
db.teams.find(t => t.id === aviadTeamId).leader_id = aviadId;
db.teams.find(t => t.id === meirTeamId).leader_id  = meirId;

fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

console.log(`\n✅  Done — ${db.users.length} users written to ${DB_FILE}`);
console.log(`    Default password for all users: ${DEFAULT_PASS}`);
console.log('    Users can change their password: Profile → Change Password\n');

