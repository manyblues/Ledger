# Ledger — Expense Tracker

A full-stack expense tracker with user login and persistent data stored in SQLite.

---

## Tech Stack

| Layer    | Technology                  |
|----------|-----------------------------|
| Frontend | HTML + CSS + Vanilla JS      |
| Backend  | Node.js + Express            |
| Database | SQLite (via `better-sqlite3`)|
| Auth     | JWT + bcrypt                 |

---

## Setup (first time)

### 1. Install Node.js
Download from https://nodejs.org (version 18 or higher recommended).

### 2. Install dependencies
Open a terminal inside this folder and run:

```bash
npm install
```

### 3. Start the server

```bash
npm start
```

Or, for auto-restart on file changes during development:

```bash
npm run dev
```

### 4. Open the app
Visit **http://localhost:3000** in your browser.

---

## How it works

- **Register** with a username and password — your account is stored in `ledger.db` (SQLite file created automatically).
- **Login** — the server issues a 30-day JWT token stored in your browser's localStorage.
- **Auto sign-in** — if you reload the page, the token is verified and you go straight to the app.
- **All expense data** is stored in the SQLite database, scoped to your account. No data is lost between sessions.

---

## API Endpoints

| Method | Path                  | Auth | Description               |
|--------|-----------------------|------|---------------------------|
| POST   | /api/auth/register    | —    | Create a new account      |
| POST   | /api/auth/login       | —    | Sign in, receive JWT      |
| POST   | /api/auth/verify      | JWT  | Verify token on page load |
| GET    | /api/expenses         | JWT  | Get all user expenses     |
| GET    | /api/expenses?year=&month= | JWT | Get expenses for a month |
| POST   | /api/expenses         | JWT  | Add a new expense         |
| DELETE | /api/expenses/:id     | JWT  | Delete an expense         |

---

## Production Tips

- Set a strong `JWT_SECRET` environment variable:
  ```bash
  JWT_SECRET=your_long_random_secret node server.js
  ```
- The `ledger.db` file contains all user and expense data. Back it up regularly.
- To run on a different port: `PORT=8080 node server.js`
