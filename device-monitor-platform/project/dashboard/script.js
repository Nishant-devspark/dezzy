/**
 * ============================================================
 * DevMonitor Dashboard — script.js
 * Real-Time Device Monitoring Dashboard
 * EDUCATIONAL USE ONLY
 * ============================================================
 */

'use strict';

// ─── Configuration ────────────────────────────────────────────────────────────
let CONFIG = {
  serverUrl: localStorage.getItem('serverUrl') || 'http://localhost:8080',
  wsUrl: localStorage.getItem('wsUrl') || 'ws://localhost:8080/ws',
  apiKey: localStorage.getItem('apiKey') || 'your-dashboard-api-key',
};

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
  ws: null,
  connected: false,
  clients: new Map(),       // clientId → clientData
  selectedClientId: null,
  cpuHistory: {},           // clientId → [values]
  eventCount: 0,
  wsToken: null,
};

// ─── DOM References ───────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const el = {
  statusDot: $('statusDot'),
  statusText: $('statusText'),
  onlineCount: $('onlineCount'),
  serverUptime: $('serverUptime'),
  deviceList: $('deviceList'),
  emptyState: $('emptyState'),
  totalDevices: $('totalDevices'),
  avgCpu: $('avgCpu'),
  avgRam: $('avgRam'),
  totalEvents: $('totalEvents'),
  panelPlaceholder: $('panelPlaceholder'),
  panelContent: $('panelContent'),
  panelDeviceName: $('panelDeviceName'),
  panelDeviceOS: $('panelDeviceOS'),
  panelIp: $('panelIp'),
  panelConnected: $('panelConnected'),
  panelLastSeen: $('panelLastSeen'),
  gaugeCpuArc: $('gaugeCpuArc'),
  gaugeRamArc: $('gaugeRamArc'),
  gaugeCpuValue: $('gaugeCpuValue'),
  gaugeRamValue: $('gaugeRamValue'),
  panelUptime: $('panelUptime'),
  cpuCanvas: $('cpuCanvas'),
  sysInfoPanel: $('sysInfoPanel'),
  sysInfoGrid: $('sysInfoGrid'),
  screenshotPanel: $('screenshotPanel'),
  screenshotImg: $('screenshotImg'),
  screenshotTime: $('screenshotTime'),
  activityLog: $('activityLog'),
  searchInput: $('searchInput'),
  notifyModal: $('notifyModal'),
  notifyMessage: $('notifyMessage'),
  settingsModal: $('settingsModal'),
  toastContainer: $('toastContainer'),
};

// ─── Gauge Circumference ──────────────────────────────────────────────────────
const GAUGE_CIRC = 314; // 2 * π * 50

// ═════════════════════════════════════════════════════════════════════════════
// WEBSOCKET CONNECTION
// ═════════════════════════════════════════════════════════════════════════════

function connectWebSocket() {
  if (state.ws) {
    try { state.ws.close(); } catch(e) {}
  }

  addLog('info', `Connecting to ${CONFIG.wsUrl}...`);

  try {
    state.ws = new WebSocket(CONFIG.wsUrl);
  } catch (err) {
    addLog('error', `WebSocket error: ${err.message}`);
    scheduleReconnect();
    return;
  }

  state.ws.onopen = () => {
    addLog('success', 'WebSocket connected. Authenticating as dashboard...');
    // Dashboard authenticates with a special group token
    // In production, this would be a real JWT. For demo, we send the API key.
    state.ws.send(JSON.stringify({
      type: 'auth',
      token: generateDashboardToken(),
      timestamp: new Date().toISOString(),
    }));
  };

  state.ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleWsMessage(msg);
    } catch (e) {
      console.error('WS parse error:', e);
    }
  };

  state.ws.onerror = (err) => {
    addLog('error', 'WebSocket connection error');
    setConnectionStatus(false);
  };

  state.ws.onclose = (event) => {
    addLog('warning', `WebSocket closed (code: ${event.code})`);
    setConnectionStatus(false);
    scheduleReconnect();
  };
}

function generateDashboardToken() {
  // For demo purposes — in production, get a real signed JWT from your auth system
  // This is a base64-encoded payload (not cryptographically signed for demo)
  const payload = {
    deviceName: 'Dashboard',
    os: 'Browser',
    hostname: 'dashboard',
    group: 'dashboard',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 86400 * 365,
  };
  // For local demo, use pre-signed token from config
  return CONFIG.demoToken || btoa(JSON.stringify(payload));
}

let reconnectTimeout = null;
let reconnectDelay = 3000;

function scheduleReconnect() {
  clearTimeout(reconnectTimeout);
  reconnectTimeout = setTimeout(() => {
    addLog('info', `Reconnecting in ${reconnectDelay / 1000}s...`);
    connectWebSocket();
    reconnectDelay = Math.min(reconnectDelay * 1.5, 30000);
  }, reconnectDelay);
}

function handleWsMessage(msg) {
  switch (msg.type) {
    case 'auth_success':
      state.connected = true;
      reconnectDelay = 3000;
      setConnectionStatus(true);
      addLog('success', 'Dashboard authenticated with server');
      loadClientsFromApi();
      break;
    case 'auth_failure':
      addLog('error', `Auth failed: ${msg.payload?.message}`);
      break;
    case 'client_connected':
      handleClientConnected(msg.payload);
      break;
    case 'client_disconnected':
      handleClientDisconnected(msg.payload.clientId);
      break;
    case 'client_timeout':
      handleClientDisconnected(msg.payload.clientId, true);
      break;
    case 'telemetry_update':
      handleTelemetryUpdate(msg.payload);
      break;
    case 'screenshot_response':
      handleScreenshotResponse(msg.payload);
      break;
    case 'system_info_response':
      handleSystemInfoResponse(msg.payload);
      break;
    default:
      console.log('Unknown WS message:', msg.type);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// API CALLS
// ═════════════════════════════════════════════════════════════════════════════

async function apiCall(endpoint, method = 'GET', body = null) {
  try {
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': CONFIG.apiKey,
      },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${CONFIG.serverUrl}/api${endpoint}`, opts);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    addLog('error', `API error [${endpoint}]: ${err.message}`);
    return null;
  }
}

async function loadClientsFromApi() {
  const data = await apiCall('/clients');
  if (data?.clients) {
    data.clients.forEach(c => {
      state.clients.set(c.id, c);
    });
    renderDeviceList();
    updateStats();
    addLog('info', `Loaded ${data.clients.length} connected device(s)`);
  }
  // Also refresh server stats
  refreshServerStats();
}

async function refreshServerStats() {
  const data = await apiCall('/stats');
  if (data?.stats) {
    el.serverUptime.textContent = formatUptime(data.stats.serverUptime);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// CLIENT EVENT HANDLERS
// ═════════════════════════════════════════════════════════════════════════════

function handleClientConnected(clientData) {
  state.clients.set(clientData.id, clientData);
  state.eventCount++;
  renderDeviceList();
  updateStats();
  addLog('success', `Device connected: ${clientData.deviceName} (${clientData.os})`);
  showToast(`🟢 ${clientData.deviceName} connected`, 'success');
}

function handleClientDisconnected(clientId, timeout = false) {
  const client = state.clients.get(clientId);
  const name = client?.deviceName || clientId;
  state.clients.delete(clientId);
  delete state.cpuHistory[clientId];
  state.eventCount++;

  if (state.selectedClientId === clientId) {
    state.selectedClientId = null;
    el.panelPlaceholder.classList.remove('hidden');
    el.panelContent.classList.add('hidden');
  }

  renderDeviceList();
  updateStats();
  addLog('warning', `Device ${timeout ? 'timed out' : 'disconnected'}: ${name}`);
  showToast(`🔴 ${name} ${timeout ? 'timed out' : 'disconnected'}`, 'warning');
}

function handleTelemetryUpdate(payload) {
  const { clientId, ...data } = payload;
  if (!state.clients.has(clientId)) return;

  const client = state.clients.get(clientId);
  Object.assign(client, data);
  state.eventCount++;

  // Update CPU history
  if (!state.cpuHistory[clientId]) state.cpuHistory[clientId] = [];
  state.cpuHistory[clientId].push(data.cpuUsage || 0);
  if (state.cpuHistory[clientId].length > 60) {
    state.cpuHistory[clientId].shift();
  }

  // Update sidebar card
  updateDeviceCard(clientId);
  updateStats();

  // Update panel if this device is selected
  if (state.selectedClientId === clientId) {
    updatePanel(client);
  }
}

function handleScreenshotResponse(payload) {
  const { clientId, approved, data, timestamp } = payload;
  state.eventCount++;
  if (!approved) {
    addLog('warning', `Screenshot denied by user on device: ${getClientName(clientId)}`);
    showToast('Screenshot denied by user', 'warning');
    return;
  }
  if (data) {
    el.screenshotImg.src = `data:image/jpeg;base64,${data}`;
    el.screenshotTime.textContent = timestamp ? new Date(timestamp).toLocaleTimeString() : '—';
    el.screenshotPanel.classList.remove('hidden');
    addLog('success', `Screenshot received from ${getClientName(clientId)}`);
    showToast('Screenshot received!', 'success');
  }
}

function handleSystemInfoResponse(payload) {
  const { clientId, ...info } = payload;
  state.eventCount++;
  el.sysInfoGrid.innerHTML = '';
  Object.entries(info).forEach(([key, val]) => {
    const item = document.createElement('div');
    item.className = 'info-item fade-in';
    item.innerHTML = `
      <div class="info-key">${escapeHtml(key.toUpperCase())}</div>
      <div class="info-val">${escapeHtml(String(val))}</div>
    `;
    el.sysInfoGrid.appendChild(item);
  });
  el.sysInfoPanel.classList.remove('hidden');
  addLog('success', `System info received from ${getClientName(clientId)}`);
}

// ═════════════════════════════════════════════════════════════════════════════
// RENDER FUNCTIONS
// ═════════════════════════════════════════════════════════════════════════════

function renderDeviceList() {
  const query = el.searchInput.value.toLowerCase();
  const clients = Array.from(state.clients.values())
    .filter(c => c.deviceName.toLowerCase().includes(query) ||
                 c.os?.toLowerCase().includes(query) ||
                 c.ip?.includes(query));

  el.onlineCount.textContent = state.clients.size;

  if (clients.length === 0) {
    el.emptyState.style.display = 'flex';
    // Remove all device cards
    Array.from(el.deviceList.children).forEach(c => {
      if (c !== el.emptyState) c.remove();
    });
    return;
  }
  el.emptyState.style.display = 'none';

  // Build a set of current IDs in DOM
  const existing = new Set(
    Array.from(el.deviceList.querySelectorAll('.device-card')).map(c => c.dataset.id)
  );

  // Add new cards
  clients.forEach(client => {
    if (!existing.has(client.id)) {
      const card = createDeviceCard(client);
      el.deviceList.appendChild(card);
    } else {
      // Update existing
      updateDeviceCard(client.id);
    }
    existing.delete(client.id);
  });

  // Remove disconnected cards
  existing.forEach(id => {
    const card = el.deviceList.querySelector(`[data-id="${id}"]`);
    if (card) card.remove();
  });
}

function createDeviceCard(client) {
  const card = document.createElement('div');
  card.className = 'device-card online fade-in';
  card.dataset.id = client.id;
  card.addEventListener('click', () => selectClient(client.id));
  updateCardContent(card, client);
  return card;
}

function updateDeviceCard(clientId) {
  const card = el.deviceList.querySelector(`[data-id="${clientId}"]`);
  const client = state.clients.get(clientId);
  if (card && client) updateCardContent(card, client);
}

function updateCardContent(card, client) {
  const cpu = client.cpuUsage || 0;
  const ram = client.ramUsage || 0;
  const isSelected = state.selectedClientId === client.id;
  card.className = `device-card online${isSelected ? ' selected' : ''}`;
  card.innerHTML = `
    <div class="dc-name">${escapeHtml(client.deviceName)}</div>
    <div class="dc-meta">
      <span>${escapeHtml(client.os || '—')}</span>
      <span>${escapeHtml(client.ip || '—')}</span>
    </div>
    <div class="dc-bars">
      <div class="dc-bar-wrap">
        <div class="dc-bar-label">CPU ${cpu}%</div>
        <div class="dc-bar-bg"><div class="dc-bar-fill cpu" style="width:${cpu}%"></div></div>
      </div>
      <div class="dc-bar-wrap">
        <div class="dc-bar-label">RAM ${ram}%</div>
        <div class="dc-bar-bg"><div class="dc-bar-fill ram" style="width:${ram}%"></div></div>
      </div>
    </div>
  `;
}

function selectClient(clientId) {
  state.selectedClientId = clientId;
  // Update sidebar selections
  el.deviceList.querySelectorAll('.device-card').forEach(c => {
    c.classList.toggle('selected', c.dataset.id === clientId);
  });

  const client = state.clients.get(clientId);
  if (!client) return;

  // Show panel
  el.panelPlaceholder.classList.add('hidden');
  el.panelContent.classList.remove('hidden');
  el.sysInfoPanel.classList.add('hidden');
  el.screenshotPanel.classList.add('hidden');

  // Initialize CPU history
  if (!state.cpuHistory[clientId]) state.cpuHistory[clientId] = [];

  updatePanel(client);
  addLog('info', `Selected device: ${client.deviceName}`);
}

function updatePanel(client) {
  el.panelDeviceName.textContent = client.deviceName;
  el.panelDeviceOS.textContent = client.os || '—';
  el.panelIp.textContent = client.ip || '—';
  el.panelConnected.textContent = client.connectedAt
    ? new Date(client.connectedAt).toLocaleTimeString() : '—';
  el.panelLastSeen.textContent = client.lastHeartbeat
    ? timeSince(new Date(client.lastHeartbeat)) : '—';
  el.panelUptime.textContent = formatUptime(client.uptime || 0);

  // Update gauges
  const cpu = client.cpuUsage || 0;
  const ram = client.ramUsage || 0;
  setGauge(el.gaugeCpuArc, cpu);
  setGauge(el.gaugeRamArc, ram);
  el.gaugeCpuValue.textContent = `${cpu}%`;
  el.gaugeRamValue.textContent = `${ram}%`;

  // Draw CPU history graph
  drawCpuGraph(client.id);
}

function setGauge(arc, percent) {
  const offset = GAUGE_CIRC - (GAUGE_CIRC * Math.min(100, Math.max(0, percent)) / 100);
  arc.style.strokeDashoffset = offset;
}

function drawCpuGraph(clientId) {
  const canvas = el.cpuCanvas;
  const ctx = canvas.getContext('2d');
  const history = state.cpuHistory[clientId] || [];
  const W = canvas.offsetWidth || 600;
  const H = 80;
  canvas.width = W;
  canvas.height = H;

  ctx.clearRect(0, 0, W, H);

  if (history.length < 2) return;

  const points = history.slice(-60);
  const step = W / (points.length - 1);

  // Grid lines
  ctx.strokeStyle = 'rgba(0,180,255,0.06)';
  ctx.lineWidth = 1;
  [25, 50, 75].forEach(pct => {
    const y = H - (pct / 100) * H;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.fillStyle = 'rgba(0,180,255,0.3)';
    ctx.font = '9px Share Tech Mono';
    ctx.fillText(`${pct}%`, 4, y - 2);
  });

  // Gradient fill
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,123,0,0.3)');
  grad.addColorStop(1, 'rgba(255,123,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  points.forEach((val, i) => {
    const x = i * step;
    const y = H - (val / 100) * H;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.lineTo((points.length - 1) * step, H);
  ctx.closePath();
  ctx.fill();

  // Line
  ctx.strokeStyle = '#ff7b00';
  ctx.lineWidth = 2;
  ctx.shadowColor = '#ff7b00';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  points.forEach((val, i) => {
    const x = i * step;
    const y = H - (val / 100) * H;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function updateStats() {
  const clients = Array.from(state.clients.values());
  el.totalDevices.textContent = clients.length;
  el.totalEvents.textContent = state.eventCount;

  if (clients.length === 0) {
    el.avgCpu.textContent = '0%';
    el.avgRam.textContent = '0%';
    return;
  }

  const avgCpu = clients.reduce((s, c) => s + (c.cpuUsage || 0), 0) / clients.length;
  const avgRam = clients.reduce((s, c) => s + (c.ramUsage || 0), 0) / clients.length;
  el.avgCpu.textContent = `${avgCpu.toFixed(1)}%`;
  el.avgRam.textContent = `${avgRam.toFixed(1)}%`;
}

// ═════════════════════════════════════════════════════════════════════════════
// CONNECTION STATUS
// ═════════════════════════════════════════════════════════════════════════════

function setConnectionStatus(connected) {
  state.connected = connected;
  el.statusDot.className = 'status-dot ' + (connected ? 'connected' : 'disconnected');
  el.statusText.textContent = connected ? 'LIVE' : 'OFFLINE';
}

// ═════════════════════════════════════════════════════════════════════════════
// ACTIONS
// ═════════════════════════════════════════════════════════════════════════════

async function requestScreenshot() {
  const id = state.selectedClientId;
  if (!id) { showToast('No device selected', 'error'); return; }
  addLog('info', `Requesting screenshot from ${getClientName(id)}...`);
  showToast('Screenshot request sent. Awaiting user permission.', 'info');
  const res = await apiCall('/request-screenshot', 'POST', { clientId: id });
  if (res?.success) {
    addLog('info', 'Screenshot request delivered. User will be prompted.');
  }
}

async function requestSystemInfo() {
  const id = state.selectedClientId;
  if (!id) { showToast('No device selected', 'error'); return; }
  addLog('info', `Requesting system info from ${getClientName(id)}...`);
  const res = await apiCall('/request-system-info', 'POST', { clientId: id });
  if (res?.success) {
    addLog('info', 'System info request sent');
    showToast('System info requested', 'info');
  }
}

async function sendNotification() {
  const id = state.selectedClientId;
  const message = el.notifyMessage.value.trim();
  if (!id) { showToast('No device selected', 'error'); return; }
  if (!message) { showToast('Message cannot be empty', 'error'); return; }

  const res = await apiCall('/send-message', 'POST', { clientId: id, message });
  closeModal('notifyModal');
  el.notifyMessage.value = '';

  if (res?.success) {
    addLog('success', `Notification sent to ${getClientName(id)}: "${message}"`);
    showToast('Notification sent!', 'success');
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// ACTIVITY LOG
// ═════════════════════════════════════════════════════════════════════════════

function addLog(type, message) {
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  const t = new Date().toLocaleTimeString();
  entry.innerHTML = `<span class="log-time">${t}</span><span class="log-msg">${escapeHtml(message)}</span>`;
  el.activityLog.insertBefore(entry, el.activityLog.firstChild);

  // Keep max 100 entries
  while (el.activityLog.children.length > 100) {
    el.activityLog.removeChild(el.activityLog.lastChild);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// TOAST NOTIFICATIONS
// ═════════════════════════════════════════════════════════════════════════════

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'toastOut 0.2s ease forwards';
    setTimeout(() => toast.remove(), 200);
  }, 3000);
}

// ═════════════════════════════════════════════════════════════════════════════
// MODALS
// ═════════════════════════════════════════════════════════════════════════════

function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getClientName(id) {
  return state.clients.get(id)?.deviceName || id;
}

function formatUptime(seconds) {
  if (!seconds) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  return `${h}h ${m}m`;
}

function timeSince(date) {
  const sec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  return `${Math.floor(sec / 3600)}h ago`;
}

// ═════════════════════════════════════════════════════════════════════════════
// EVENT LISTENERS
// ═════════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
  // Buttons
  $('btnScreenshot').addEventListener('click', requestScreenshot);
  $('btnSysInfo').addEventListener('click', requestSystemInfo);
  $('btnNotify').addEventListener('click', () => {
    if (!state.selectedClientId) { showToast('No device selected', 'error'); return; }
    openModal('notifyModal');
  });
  $('btnRefresh').addEventListener('click', () => {
    loadClientsFromApi();
    showToast('Refreshed', 'info');
    $('btnRefresh').style.transform = 'rotate(360deg)';
    $('btnRefresh').style.transition = 'transform 0.5s';
    setTimeout(() => { $('btnRefresh').style.transform = ''; }, 500);
  });
  $('btnSettings').addEventListener('click', () => {
    $('settingServerUrl').value = CONFIG.serverUrl;
    $('settingApiKey').value = CONFIG.apiKey;
    $('settingWsUrl').value = CONFIG.wsUrl;
    openModal('settingsModal');
  });
  $('btnCloseScreenshot').addEventListener('click', () => {
    el.screenshotPanel.classList.add('hidden');
  });
  $('btnClearLog').addEventListener('click', () => {
    el.activityLog.innerHTML = '';
    addLog('info', 'Log cleared');
  });

  // Notify modal
  $('btnCancelNotify').addEventListener('click', () => closeModal('notifyModal'));
  $('btnSendNotify').addEventListener('click', sendNotification);

  // Settings modal
  $('btnCancelSettings').addEventListener('click', () => closeModal('settingsModal'));
  $('btnSaveSettings').addEventListener('click', () => {
    CONFIG.serverUrl = $('settingServerUrl').value.trim();
    CONFIG.apiKey = $('settingApiKey').value.trim();
    CONFIG.wsUrl = $('settingWsUrl').value.trim();
    localStorage.setItem('serverUrl', CONFIG.serverUrl);
    localStorage.setItem('apiKey', CONFIG.apiKey);
    localStorage.setItem('wsUrl', CONFIG.wsUrl);
    closeModal('settingsModal');
    showToast('Settings saved. Reconnecting...', 'success');
    state.clients.clear();
    renderDeviceList();
    connectWebSocket();
  });

  // Close modals on overlay click
  $('notifyModal').addEventListener('click', e => {
    if (e.target === $('notifyModal')) closeModal('notifyModal');
  });
  $('settingsModal').addEventListener('click', e => {
    if (e.target === $('settingsModal')) closeModal('settingsModal');
  });

  // Search
  el.searchInput.addEventListener('input', renderDeviceList);

  // Init
  connectWebSocket();

  // Periodic last-seen refresh
  setInterval(() => {
    if (state.selectedClientId) {
      const client = state.clients.get(state.selectedClientId);
      if (client?.lastHeartbeat) {
        el.panelLastSeen.textContent = timeSince(new Date(client.lastHeartbeat));
      }
    }
    refreshServerStats();
  }, 5000);

  addLog('info', 'Dashboard initialized. Connecting to server...');
});
