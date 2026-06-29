// Run once: node patch-auth.js
// Patches server.js to fix auth: adds Set-Cookie on login + cookie reading in getUser
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, 'server.js');
let src = fs.readFileSync(file, 'utf8');

let changed = 0;

// 1. Add Set-Cookie to login response
const OLD_LOGIN = `db.saveSession({ token, user_id: user.id, expires_at });
  res.json({ token, user: publicUser(user) });`;
const NEW_LOGIN = `db.saveSession({ token, user_id: user.id, expires_at });
  res.setHeader('Set-Cookie', 'ra_fsp_token=' + token + '; Path=/; Max-Age=28800; SameSite=Lax');
  res.json({ token, user: publicUser(user) });`;
if (src.includes(OLD_LOGIN)) { src = src.replace(OLD_LOGIN, NEW_LOGIN); changed++; console.log('✅ Patched login Set-Cookie'); }
else console.log('⚠️  Login already patched or not found');

// 2. Add cookie reading to getUser (if not already present)
if (!src.includes('ra_fsp_token=')) {
  const OLD_AUTH = `const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return null;`;
  const NEW_AUTH = `let token = req.headers['x-api-token'] || (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) { const m = (req.headers.cookie||'').match(/ra_fsp_token=([^;]+)/); if(m) token = decodeURIComponent(m[1]); }
  if (!token) return null;`;
  if (src.includes(OLD_AUTH)) { src = src.replace(OLD_AUTH, NEW_AUTH); changed++; console.log('✅ Patched getUser cookie reading'); }
  else console.log('⚠️  getUser already patched or not found');
} else { console.log('ℹ️  Cookie reading already present'); changed++; }

if (changed > 0) {
  fs.writeFileSync(file, src);
  console.log('\n✅ server.js patched — restart node server.js');
} else {
  console.log('\n❌ No changes made — check manually');
}
