# TOI Course — RA FSP Training

Interactive HTML-based training course with a Node.js backend for user authentication and progress tracking.

---

## Project Structure

```
toi_course/
├── toi_training.html       # Main training course (open in browser)
├── backend/
│   ├── server.js           # Express backend server
│   ├── seed.js             # Initialize the database with all users & teams
│   ├── ra_fsp_db.json      # JSON database (users, teams, sessions, progress)
│   ├── backup/             # Auto-created progress backups (up to 50 snapshots)
│   ├── reset-pw.js         # Reset all user passwords to defaults
│   ├── add_user_asaf.js    # One-time script to add a specific user
│   ├── patch-auth.js       # Auth patch utility
│   ├── set-must-change.js  # Force password-change flag for users
│   └── package.json
└── media/                  # Course media assets
```

---

## Prerequisites

- [Node.js](https://nodejs.org/) (v16 or later recommended)
- npm (bundled with Node.js)

---

## Starting the Backend Server

### 1. Install dependencies (first time only)

```powershell
cd C:\Users\a5133422\devbox\703_innovation\toi_course\backend
npm install
```

### 2. Initialize the database (first time only)

```powershell
node seed.js
```

This creates `ra_fsp_db.json` with all users and teams.  
**Default password for all users: `Renesas01`**

### 3. Start the server

```powershell
node server.js
```

The server starts on **http://localhost:3000** by default.  
To use a different port, set the `PORT` environment variable:

```powershell
$env:PORT = "4000"; node server.js
```

### 4. Open the training course

Open `toi_training.html` in your browser. It connects to the backend at `http://localhost:3000`.

---

## Utility Scripts

All scripts are run from the `backend/` directory.

| Script | Command | Description |
|---|---|---|
| Seed database | `node seed.js` | Creates all users & teams. Safe to re-run — skips existing entries. |
| Reset passwords | `node reset-pw.js` | Resets all users to `Renesas01` (Ilan Braha → `Bracha01`). Restart server after. |
| Add user (Asaf) | `node add_user_asaf.js` | Adds `asaf.vadai.ks@renesas.com` as group_leader. Run once on remote server. |

---

## User Roles

| Role | Description |
|---|---|
| `employee` | Regular trainee — sees own progress only |
| `team_leader` | Sees their team's progress |
| `group_leader` | Sees all users, teams, and progress |

---

## Database & Backups

- **Database file:** `backend/ra_fsp_db.json` (JSON, in-memory + persisted on every write)
- **Progress backups:** automatically saved to `backend/backup/` every 5 minutes when progress is written; up to 50 snapshots are retained (oldest are pruned automatically)

---

## Notes

- The server serves `toi_training.html` directly at `/` — no separate web server needed.
- CORS is open (`*`) — safe for local/internal use.
- Sessions are stored in the database and cleaned up on each write.
