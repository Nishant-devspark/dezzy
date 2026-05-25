"""
=============================================================
Real-Time Device Monitoring & Remote Support Platform
Python Desktop Client - agent.py

EDUCATIONAL USE ONLY - Authorized Lab Environments
=============================================================

SAFETY GUARANTEES:
  - Application is fully visible (no stealth/hidden mode)
  - Screenshot requires explicit user confirmation every time
  - User can disconnect at any time (Ctrl+C)
  - No keylogging, credential theft, or webcam access
  - No persistence or autostart installation
  - All activity is logged visibly in the console
"""

import os
import sys
import json
import time
import socket
import logging
import platform
import threading
import traceback
from datetime import datetime
from typing import Optional, Dict, Any

# ── Third-party imports (install via requirements.txt) ────────────────────────
try:
    import psutil
    import websocket
    import jwt
    from mss import mss
    import base64
    from io import BytesIO
    from PIL import Image
except ImportError as e:
    print(f"[ERROR] Missing dependency: {e}")
    print("Run: pip install -r requirements.txt")
    sys.exit(1)

# ── Configuration ─────────────────────────────────────────────────────────────
CONFIG_FILE = os.path.join(os.path.dirname(__file__), "config.json")

DEFAULT_CONFIG = {
    "server_url": "ws://localhost:8080/ws",
    "jwt_secret": "your-super-secret-jwt-key-change-in-production-min-32-chars",
    "device_name": socket.gethostname(),
    "group": "default",
    "reconnect_interval": 5,
    "max_reconnect_attempts": 10,
    "telemetry_interval": 10,
    "log_level": "INFO",
    "screenshot_quality": 75,
}

# ── Logging Setup ─────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("agent.log", encoding="utf-8"),
    ],
)
log = logging.getLogger("DeviceMonitorAgent")


# ═════════════════════════════════════════════════════════════════════════════
# CONFIG LOADER
# ═════════════════════════════════════════════════════════════════════════════

def load_config() -> Dict[str, Any]:
    """Load config from config.json, fall back to defaults."""
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r") as f:
                user_config = json.load(f)
            config = {**DEFAULT_CONFIG, **user_config}
            log.info("Config loaded from config.json")
            return config
        except Exception as e:
            log.warning(f"Could not load config.json: {e}. Using defaults.")
    else:
        log.info("config.json not found. Using default config.")
    return DEFAULT_CONFIG.copy()


# ═════════════════════════════════════════════════════════════════════════════
# SYSTEM INFO MODULE
# ═════════════════════════════════════════════════════════════════════════════

def get_system_info() -> Dict[str, Any]:
    """
    Collect safe, non-sensitive system diagnostics.
    NO passwords, credentials, browser data, or personal files.
    """
    try:
        cpu = psutil.cpu_percent(interval=1)
        ram = psutil.virtual_memory()
        boot_time = psutil.boot_time()
        uptime_seconds = time.time() - boot_time

        return {
            "hostname": socket.gethostname(),
            "os": f"{platform.system()} {platform.release()}",
            "os_version": platform.version(),
            "architecture": platform.machine(),
            "processor": platform.processor(),
            "cpu_usage": round(cpu, 1),
            "cpu_count": psutil.cpu_count(),
            "ram_usage": round(ram.percent, 1),
            "ram_total_gb": round(ram.total / (1024 ** 3), 2),
            "ram_used_gb": round(ram.used / (1024 ** 3), 2),
            "uptime_seconds": int(uptime_seconds),
            "uptime_human": format_uptime(int(uptime_seconds)),
            "python_version": platform.python_version(),
            "timestamp": datetime.utcnow().isoformat(),
        }
    except Exception as e:
        log.error(f"Error collecting system info: {e}")
        return {"error": str(e)}


def get_telemetry() -> Dict[str, Any]:
    """Lightweight telemetry for periodic updates."""
    try:
        cpu = psutil.cpu_percent(interval=0.5)
        ram = psutil.virtual_memory()
        uptime = int(time.time() - psutil.boot_time())
        return {
            "cpuUsage": round(cpu, 1),
            "ramUsage": round(ram.percent, 1),
            "ramTotal": round(ram.total / (1024 ** 3), 2),
            "uptime": uptime,
            "hostname": socket.gethostname(),
            "os": f"{platform.system()} {platform.release()}",
            "deviceName": socket.gethostname(),
        }
    except Exception as e:
        return {"cpuUsage": 0, "ramUsage": 0, "ramTotal": 0, "uptime": 0}


def format_uptime(seconds: int) -> str:
    days = seconds // 86400
    hours = (seconds % 86400) // 3600
    minutes = (seconds % 3600) // 60
    return f"{days}d {hours}h {minutes}m"


# ═════════════════════════════════════════════════════════════════════════════
# SCREENSHOT MODULE (CONSENT-BASED)
# ═════════════════════════════════════════════════════════════════════════════

def capture_screenshot_with_permission(quality: int = 75) -> Optional[str]:
    """
    Capture screenshot ONLY after explicit user confirmation.
    
    SAFETY: This function ALWAYS asks for permission.
    It NEVER runs silently or captures without user knowledge.
    """
    print("\n" + "=" * 60)
    print("  ⚠️  SCREENSHOT REQUEST FROM SUPPORT DASHBOARD")
    print("=" * 60)
    print("  The monitoring dashboard has requested a screenshot")
    print("  of your screen for remote support purposes.")
    print()
    print("  Do you want to allow this screenshot?")
    print("  Type 'yes' to allow, anything else to deny.")
    print("=" * 60)

    try:
        # Timeout input using threading
        user_input = [None]

        def get_input():
            user_input[0] = input("  Your choice: ").strip().lower()

        t = threading.Thread(target=get_input, daemon=True)
        t.start()
        t.join(timeout=30)  # 30 second timeout

        if user_input[0] is None:
            print("  [DENIED] Request timed out. Screenshot NOT captured.")
            log.info("Screenshot request timed out — denied")
            return None

        if user_input[0] != 'yes':
            print("  [DENIED] Screenshot denied by user.")
            log.info(f"Screenshot denied by user (input: '{user_input[0]}')")
            return None

        print("  [ALLOWED] Capturing screenshot...")
        log.info("Screenshot approved by user — capturing")

        # Capture screen
        with mss() as sct:
            monitor = sct.monitors[0]  # Full screen (all monitors)
            sct_img = sct.grab(monitor)

            # Convert to PIL Image and compress
            img = Image.frombytes("RGB", sct_img.size, sct_img.bgra, "raw", "BGRX")
            buffer = BytesIO()
            img.save(buffer, format="JPEG", quality=quality)
            b64_data = base64.b64encode(buffer.getvalue()).decode("utf-8")

        print("  [OK] Screenshot captured and sent to dashboard.")
        return b64_data

    except Exception as e:
        log.error(f"Screenshot error: {e}")
        return None


# ═════════════════════════════════════════════════════════════════════════════
# NOTIFICATION MODULE
# ═════════════════════════════════════════════════════════════════════════════

def show_notification(message: str) -> None:
    """Display a visible notification from the dashboard."""
    print("\n" + "╔" + "═" * 58 + "╗")
    print("║  📢  MESSAGE FROM SUPPORT DASHBOARD" + " " * 22 + "║")
    print("╠" + "═" * 58 + "╣")
    # Word wrap message
    words = message.split()
    lines = []
    current = ""
    for word in words:
        if len(current) + len(word) + 1 <= 56:
            current = (current + " " + word).strip()
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)

    for line in lines:
        print(f"║  {line:<56}║")
    print("╚" + "═" * 58 + "╝\n")
    log.info(f"Notification received: {message}")


# ═════════════════════════════════════════════════════════════════════════════
# JWT TOKEN GENERATION
# ═════════════════════════════════════════════════════════════════════════════

def generate_token(config: Dict[str, Any]) -> str:
    """Generate JWT token for server authentication."""
    payload = {
        "deviceName": config["device_name"],
        "os": f"{platform.system()} {platform.release()}",
        "hostname": socket.gethostname(),
        "group": config.get("group", "default"),
        "iat": int(time.time()),
        "exp": int(time.time()) + 86400 * 365,  # 1 year expiry for lab use
    }
    token = jwt.encode(payload, config["jwt_secret"], algorithm="HS256")
    return token if isinstance(token, str) else token.decode("utf-8")


# ═════════════════════════════════════════════════════════════════════════════
# MAIN AGENT CLASS
# ═════════════════════════════════════════════════════════════════════════════

class DeviceMonitorAgent:
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.ws: Optional[websocket.WebSocketApp] = None
        self.connected = False
        self.reconnect_count = 0
        self.running = True
        self.telemetry_thread: Optional[threading.Thread] = None
        self.token = generate_token(config)

    def connection_status(self) -> str:
        """Return human-readable connection status."""
        if self.connected:
            return "🟢 CONNECTED"
        return "🔴 DISCONNECTED"

    # ── WebSocket Callbacks ───────────────────────────────────────────────────

    def on_open(self, ws):
        """Called when WebSocket connection is established."""
        self.connected = True
        self.reconnect_count = 0
        log.info(f"Connected to server: {self.config['server_url']}")
        self.print_status_banner()

        # Send authentication
        self.send_message({"type": "auth", "token": self.token})

        # Start telemetry thread
        self.start_telemetry_loop()

    def on_message(self, ws, message: str):
        """Route incoming messages from server."""
        try:
            data = json.loads(message)
            msg_type = data.get("type", "")
            payload = data.get("payload", {})

            log.debug(f"Received: {msg_type}")

            handlers = {
                "auth_success": self._handle_auth_success,
                "auth_failure": self._handle_auth_failure,
                "heartbeat_ack": self._handle_heartbeat_ack,
                "screenshot_request": self._handle_screenshot_request,
                "system_info": self._handle_system_info_request,
                "notification": self._handle_notification,
                "error": self._handle_server_error,
            }

            handler = handlers.get(msg_type)
            if handler:
                handler(payload)
            else:
                log.warning(f"Unknown message type: {msg_type}")

        except json.JSONDecodeError:
            log.error("Received invalid JSON from server")
        except Exception as e:
            log.error(f"Error handling message: {e}")
            traceback.print_exc()

    def on_error(self, ws, error):
        """Called on WebSocket error."""
        log.error(f"WebSocket error: {error}")
        self.connected = False

    def on_close(self, ws, close_status_code, close_msg):
        """Called when connection closes."""
        self.connected = False
        log.warning(f"Connection closed (code={close_status_code}): {close_msg}")
        self.print_disconnected_banner()

    # ── Message Handlers ──────────────────────────────────────────────────────

    def _handle_auth_success(self, payload: dict):
        client_id = payload.get("clientId", "unknown")
        log.info(f"✅ Authentication successful! Client ID: {client_id}")
        print(f"\n  ✅ Authenticated with server. Client ID: {client_id}")

    def _handle_auth_failure(self, payload: dict):
        log.error(f"❌ Authentication failed: {payload.get('message')}")
        print(f"\n  ❌ Auth failed: {payload.get('message')}")
        self.running = False

    def _handle_heartbeat_ack(self, payload: dict):
        log.debug("Heartbeat acknowledged")

    def _handle_screenshot_request(self, payload: dict):
        """Handle screenshot request — ALWAYS asks user permission."""
        log.info("Screenshot request received from dashboard")
        # Run in separate thread to avoid blocking WS loop
        threading.Thread(
            target=self._process_screenshot_request,
            daemon=True
        ).start()

    def _process_screenshot_request(self):
        screenshot_b64 = capture_screenshot_with_permission(
            self.config.get("screenshot_quality", 75)
        )
        if screenshot_b64:
            self.send_message({
                "type": "screenshot_response",
                "payload": {
                    "approved": True,
                    "data": screenshot_b64,
                    "format": "jpeg",
                    "timestamp": datetime.utcnow().isoformat(),
                }
            })
        else:
            self.send_message({
                "type": "screenshot_response",
                "payload": {"approved": False, "reason": "User denied permission"}
            })

    def _handle_system_info_request(self, payload: dict):
        """Send system info to server."""
        log.info("System info requested by dashboard")
        info = get_system_info()
        self.send_message({
            "type": "system_info_response",
            "payload": info
        })

    def _handle_notification(self, payload: dict):
        """Display notification from dashboard."""
        message = payload.get("message", "")
        if message:
            show_notification(message)
            self.send_message({"type": "notification_ack", "payload": {}})

    def _handle_server_error(self, payload: dict):
        log.error(f"Server error: {payload.get('message')}")

    # ── Telemetry Loop ────────────────────────────────────────────────────────

    def start_telemetry_loop(self):
        """Sends heartbeat + telemetry at regular intervals."""
        def loop():
            interval = self.config.get("telemetry_interval", 10)
            while self.running and self.connected:
                try:
                    # Send heartbeat
                    self.send_message({"type": "heartbeat"})
                    # Send telemetry
                    self.send_message({
                        "type": "telemetry",
                        "payload": get_telemetry()
                    })
                    log.debug("Telemetry sent")
                except Exception as e:
                    log.error(f"Telemetry error: {e}")
                time.sleep(interval)

        self.telemetry_thread = threading.Thread(target=loop, daemon=True)
        self.telemetry_thread.start()

    # ── Send Message ──────────────────────────────────────────────────────────

    def send_message(self, data: dict):
        """Send JSON message to server."""
        if self.ws and self.connected:
            try:
                self.ws.send(json.dumps({
                    **data,
                    "timestamp": datetime.utcnow().isoformat()
                }))
            except Exception as e:
                log.error(f"Send error: {e}")
                self.connected = False

    # ── Connection Management ─────────────────────────────────────────────────

    def connect(self):
        """Connect to WebSocket server with auto-reconnect."""
        max_attempts = self.config.get("max_reconnect_attempts", 10)

        while self.running and self.reconnect_count < max_attempts:
            try:
                log.info(f"Connecting to {self.config['server_url']} "
                         f"(attempt {self.reconnect_count + 1}/{max_attempts})")

                self.ws = websocket.WebSocketApp(
                    self.config["server_url"],
                    on_open=self.on_open,
                    on_message=self.on_message,
                    on_error=self.on_error,
                    on_close=self.on_close,
                )
                self.ws.run_forever(ping_interval=20, ping_timeout=10)

            except Exception as e:
                log.error(f"Connection error: {e}")

            if not self.running:
                break

            self.reconnect_count += 1
            wait = min(self.config.get("reconnect_interval", 5) * self.reconnect_count, 60)
            log.info(f"Reconnecting in {wait}s...")
            time.sleep(wait)

        if self.reconnect_count >= max_attempts:
            log.error("Max reconnect attempts reached. Exiting.")

    def stop(self):
        """Gracefully stop the agent."""
        self.running = False
        if self.ws:
            self.ws.close()
        log.info("Agent stopped.")

    # ── UI Banners ────────────────────────────────────────────────────────────

    def print_status_banner(self):
        print("\n" + "═" * 60)
        print("  🟢 DEVICE MONITOR AGENT — CONNECTED")
        print("═" * 60)
        print(f"  Device : {self.config['device_name']}")
        print(f"  Server : {self.config['server_url']}")
        print(f"  Group  : {self.config.get('group', 'default')}")
        print(f"  OS     : {platform.system()} {platform.release()}")
        print("  Press Ctrl+C at any time to disconnect.")
        print("═" * 60 + "\n")

    def print_disconnected_banner(self):
        print("\n" + "═" * 60)
        print("  🔴 DEVICE MONITOR AGENT — DISCONNECTED")
        print("═" * 60 + "\n")


# ═════════════════════════════════════════════════════════════════════════════
# ENTRY POINT
# ═════════════════════════════════════════════════════════════════════════════

def main():
    print("\n" + "█" * 60)
    print("█  DEVICE MONITOR AGENT v1.0.0                        █")
    print("█  EDUCATIONAL / AUTHORIZED LAB USE ONLY              █")
    print("█" * 60)
    print()

    config = load_config()
    log.setLevel(config.get("log_level", "INFO"))

    agent = DeviceMonitorAgent(config)

    try:
        agent.connect()
    except KeyboardInterrupt:
        print("\n  User requested disconnect (Ctrl+C)")
        agent.stop()
        print("  Agent terminated cleanly. Goodbye.\n")


if __name__ == "__main__":
    main()
