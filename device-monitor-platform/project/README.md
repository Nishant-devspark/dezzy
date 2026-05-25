# 🖥️ Real-Time Device Monitoring & Remote Support Platform

> **EDUCATIONAL / AUTHORIZED LAB USE ONLY**
> This system is designed for secure, consent-based device monitoring in lab/educational environments.

---

## 📋 Table of Contents

1. [Architecture Overview](#architecture)
2. [Project Structure](#structure)
3. [Setup Guide](#setup)
4. [Running the System](#running)
5. [Security Model](#security)
6. [WebSocket Event Flow](#events)
7. [API Reference](#api)

---

## 🏗️ Architecture Overview <a name="architecture"></a>

```
┌─────────────────────────────────────────────────────────────┐
│                    SYSTEM ARCHITECTURE                       │
├───────────────┬─────────────────────┬───────────────────────┤
│  Python Agent │    Node.js Server   │   Browser Dashboard   │
│  (Lab Device) │   (Express + WS)    │   (HTML/CSS/JS)       │
│               │                     │                       │
│  agent.py     │  server.ts          │  index.html           │
│  ─────────    │  ──────────         │  styles.css           │
│  psutil       │  WebSocketManager   │  script.js            │
│  websocket    │  ClientStore        │                       │
│  mss (screen) │  AuditLogger        │                       │
│               │  authMiddleware     │                       │
└───────┬───────┴─────────┬───────────┴───────────┬───────────┘
        │                 │                       │
        │◄── WebSocket ──►│◄── WebSocket (WS) ───►│
        │   (wss://...)   │                       │
        │                 │◄── REST API (HTTPS) ──►│
```

**Communication Flow:**
1. Python agent connects to server via WebSocket, authenticates with JWT
2. Agent sends heartbeat + telemetry every 10 seconds
3. Dashboard connects via WebSocket as a "dashboard" group client
4. Dashboard also uses REST API for actions (screenshot, notifications)
5. Server routes all events in real-time, logs everything to audit trail

---

## 📁 Project Structure <a name="structure"></a>

```
/project
├── /server
│   ├── server.ts              # Express + HTTP server entry point
│   ├── tsconfig.json          # TypeScript compiler config
│   ├── package.json           # Node.js dependencies
│   ├── .env                   # Environment variables (CHANGE SECRETS!)
│   ├── /routes
│   │   └── clientRoutes.ts    # REST API routes (/api/*)
│   ├── /websocket
│   │   └── WebSocketManager.ts # WS connection + event routing
│   ├── /services
│   │   ├── ClientStore.ts     # In-memory client registry
│   │   ├── logger.ts          # Winston structured logging
│   │   └── AuditLogger.ts     # Immutable audit trail
│   └── /middleware
│       └── authMiddleware.ts  # JWT/API key validation
│
├── /client
│   ├── agent.py               # Python monitoring agent
│   ├── config.json            # Agent configuration
│   └── requirements.txt       # Python dependencies
│
└── /dashboard
    ├── index.html             # Dashboard UI
    ├── styles.css             # Dark futuristic styling
    └── script.js              # Real-time WebSocket client
```

---

## ⚙️ Setup Guide <a name="setup"></a>

### Prerequisites
- Node.js 18+ and npm
- Python 3.8+
- pip

### 1. Clone / Extract the project

```bash
cd project/
```

### 2. Setup the Server

```bash
cd server/
npm install

# IMPORTANT: Edit .env and change the secrets!
# JWT_SECRET must be at least 32 characters
# API_KEY is used by the dashboard to authenticate REST calls
nano .env
```

### 3. Generate a JWT Token for the Python Agent

You need a signed JWT. Use this Node.js one-liner:

```bash
cd server/
node -e "
const jwt = require('jsonwebtoken');
require('dotenv').config();
const token = jwt.sign(
  { deviceName: 'Lab-PC-01', os: 'Windows 11', hostname: 'lab-pc-01', group: 'default' },
  process.env.JWT_SECRET,
  { expiresIn: '365d' }
);
console.log('TOKEN:', token);
"
```

Copy the output token into `client/config.json` as `jwt_secret` (or use a pre-signed approach).

> ⚠️ **Note:** In production, each client should have its own token. Keep secrets out of version control.

### 4. Setup the Python Agent

```bash
cd client/
pip install -r requirements.txt

# Edit config.json:
# - server_url: your server's WebSocket address
# - jwt_secret: must match the server's JWT_SECRET
# - device_name: human-readable name for this device
nano config.json
```

### 5. Setup the Dashboard

The dashboard is a static HTML/CSS/JS app. No build step needed.

For local use, open `dashboard/index.html` directly in a browser, or serve it with a simple HTTP server:

```bash
cd dashboard/
python3 -m http.server 3000
# Open: http://localhost:3000
```

In the Dashboard Settings (⚙ icon), configure:
- **Server URL**: `http://localhost:8080`
- **WebSocket URL**: `ws://localhost:8080/ws`
- **API Key**: the `API_KEY` from your server `.env`

---

## 🚀 Running the System <a name="running"></a>

### Step 1: Start the Server

```bash
cd server/

# Development mode (ts-node, no compile needed)
npm run dev

# OR production mode (compile first)
npm run build
npm start
```

Server starts on port 8080 (or `PORT` in `.env`).

### Step 2: Start the Python Agent

```bash
cd client/
python agent.py
```

The agent is **fully visible** — it runs in the console and shows all activity.

### Step 3: Open the Dashboard

```bash
cd dashboard/
python3 -m http.server 3000
# Open: http://localhost:3000
```

Or simply open `dashboard/index.html` in your browser.

---

## 🔒 Security Model <a name="security"></a>

### Why This System is Safe (by Design)

| Feature | Implementation |
|---------|---------------|
| **No stealth** | Agent runs visibly in terminal, shows all activity |
| **Screenshot consent** | ALWAYS asks user before capture, 30s timeout |
| **Token auth** | JWT signed with server secret, time-limited |
| **Rate limiting** | 100 req/min per IP on all API endpoints |
| **Input sanitization** | All user input stripped of HTML/script chars |
| **Audit trail** | Every sensitive action logged to `logs/audit.log` |
| **Helmet** | HTTP security headers on all responses |
| **CORS whitelist** | Only allowed origins can call the API |

### Why Stealth Functionality is Dangerous

Stealth monitoring (hidden processes, no user awareness) is:
- **Illegal** in most jurisdictions without explicit consent (GDPR, CFAA, ECPA)
- **Unethical** — violates user privacy and trust
- **Malware behavior** — indistinguishable from spyware/RATs
- **Grounds for criminal prosecution** if misused

This system is designed for **authorized lab environments** where all users know they are being monitored.

### Best Practices for Secure Remote Support

1. Always inform users when monitoring is active
2. Use time-limited tokens, rotate regularly
3. Require user confirmation for intrusive actions (screenshots, file access)
4. Log all remote actions with timestamps and actor identity
5. Use TLS/HTTPS/WSS in production (never plain HTTP)
6. Apply principle of least privilege
7. Regular security audits of the audit log

---

## 📡 WebSocket Event Flow <a name="events"></a>

```
PYTHON AGENT                SERVER              DASHBOARD
    │                          │                    │
    │──── connect (ws://) ────►│                    │
    │──── { type: "auth",      │                    │
    │       token: "JWT..." } ►│                    │
    │                          │── validate JWT     │
    │◄─── { auth_success }    ◄│                    │
    │                          │──── broadcast ────►│  client_connected
    │                          │                    │
    │──── { type: "heartbeat"} │ (every 10s)        │
    │◄─── { heartbeat_ack }   ◄│                    │
    │                          │                    │
    │──── { type: "telemetry", │ (every 10s)        │
    │       payload: {cpu,ram}}│                    │
    │                          │──── broadcast ────►│  telemetry_update
    │                          │                    │
    │                          │◄── REST POST ──────│  /api/request-screenshot
    │◄─── { screenshot_req } ◄─│                    │
    │  [asks user permission]  │                    │
    │──── { screenshot_resp,   │                    │
    │       data: base64 } ───►│                    │
    │                          │──── broadcast ────►│  screenshot_response
    │                          │                    │
    │                          │◄── REST POST ──────│  /api/send-message
    │◄─── { notification }  ◄──│                    │
    │  [shows to user]         │                    │
    │──── { notification_ack}─►│                    │
```

---

## 📖 API Reference <a name="api"></a>

All endpoints require `x-api-key: <your-api-key>` header.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Server health check (no auth) |
| GET | `/api/clients` | List all connected clients |
| GET | `/api/client/:id` | Get specific client details |
| POST | `/api/request-screenshot` | Request screenshot (requires `clientId`) |
| POST | `/api/request-system-info` | Request system info (requires `clientId`) |
| POST | `/api/send-message` | Send notification (requires `clientId`, `message`) |
| GET | `/api/audit-log` | Get recent audit log entries |
| GET | `/api/stats` | Server statistics |

---

## 📦 Dependencies

### Server (Node.js)
- `express` — HTTP server
- `ws` — WebSocket server
- `jsonwebtoken` — JWT auth
- `helmet` — Security headers
- `express-rate-limit` — Rate limiting
- `cors` — CORS handling
- `winston` — Structured logging
- `uuid` — Unique IDs

### Client (Python)
- `psutil` — CPU/RAM/process monitoring
- `websocket-client` — WebSocket connection
- `PyJWT` — JWT token generation
- `mss` — Screen capture
- `Pillow` — Image processing

---

*Built for educational purposes. Use only in authorized environments with user knowledge and consent.*
