// Run with: node reset-pw.js
// Resets all user passwords to Renesas01, Ilan to Bracha01
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'ra_fsp_db.json');
const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));

(async () => {
  const defaultHash = await bcrypt.hash('Renesas01', 10);
  const ilanHash   = await bcrypt.hash('Bracha01', 10);

  for (const u of db.users) {
    u.password_hash = (u.email === 'ilan.braha.ks@renesas.com') ? ilanHash : defaultHash;
    console.log(`✅ ${u.email}`);
  }

  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
  console.log('\nDone — restart node server.js');
})();
