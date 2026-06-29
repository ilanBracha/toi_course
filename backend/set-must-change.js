// Run once: node set-must-change.js
// Adds must_change_password: true to all users
const fs = require('fs'), path = require('path');
const DB = path.join(__dirname, 'ra_fsp_db.json');
const db = JSON.parse(fs.readFileSync(DB, 'utf8'));
db.users.forEach(u => { u.must_change_password = true; });
fs.writeFileSync(DB, JSON.stringify(db, null, 2));
console.log('✅ Done —', db.users.length, 'users updated. Restart node server.js');
