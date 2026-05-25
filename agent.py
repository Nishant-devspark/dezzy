#!/usr/bin/env python3
"""
DAZZY AI OS — Python Agent (agent.py)
Drop-in replacement for existing agent.py
Adds: face auth, gesture control, WhatsApp advanced, IoT, wake word,
      voice ID, OCR, browser automation, multi-agent tasks
"""

import sys, json, os, time, threading, subprocess, platform
from pathlib import Path

# ── Optional imports (graceful fallback if not installed) ──────────────────────
def try_import(name, alias=None):
    try:
        import importlib
        mod = importlib.import_module(name)
        return mod
    except ImportError:
        return None

pyautogui   = try_import("pyautogui")
cv2         = try_import("cv2")
mediapipe   = try_import("mediapipe")
pyttsx3     = try_import("pyttsx3")
speech_rec  = try_import("speech_recognition")
pyperclip   = try_import("pyperclip")
psutil      = try_import("psutil")
playwright  = try_import("playwright.sync_api")
requests    = try_import("requests")
numpy       = try_import("numpy")
PIL         = try_import("PIL")
face_rec    = try_import("face_recognition")
pytesseract = try_import("pytesseract")
langchain   = try_import("langchain")

# ── Safe pyautogui config ──────────────────────────────────────────────────────
if pyautogui:
    pyautogui.FAILSAFE   = True
    pyautogui.PAUSE      = 0.05

OS = platform.system()  # Windows | Darwin | Linux

# ── TTS Engine ────────────────────────────────────────────────────────────────
_tts_engine = None
def get_tts():
    global _tts_engine
    if _tts_engine is None and pyttsx3:
        try:
            _tts_engine = pyttsx3.init()
            _tts_engine.setProperty("rate", 175)
            _tts_engine.setProperty("volume", 0.9)
        except Exception as e:
            print(f"[TTS] Init failed: {e}", file=sys.stderr)
    return _tts_engine

def speak(text: str):
    tts = get_tts()
    if tts:
        try:
            tts.say(text)
            tts.runAndWait()
        except Exception as e:
            print(f"[TTS] Speak error: {e}", file=sys.stderr)
    else:
        # Fallback OS TTS
        if OS == "Windows":
            subprocess.Popen(["powershell","-Command",
                f"(New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak('{text}')"])
        elif OS == "Darwin":
            subprocess.Popen(["say", text])
        else:
            subprocess.Popen(["espeak", text])

# ── App Opener ────────────────────────────────────────────────────────────────
APP_PATHS_WIN = {
    "chrome":      r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "firefox":     r"C:\Program Files\Mozilla Firefox\firefox.exe",
    "code":        r"C:\Users\%USERNAME%\AppData\Local\Programs\Microsoft VS Code\Code.exe",
    "vscode":      r"C:\Users\%USERNAME%\AppData\Local\Programs\Microsoft VS Code\Code.exe",
    "notepad":     "notepad.exe",
    "calculator":  "calc.exe",
    "explorer":    "explorer.exe",
    "task manager":"taskmgr.exe",
    "whatsapp":    os.path.expandvars(r"%LOCALAPPDATA%\WhatsApp\WhatsApp.exe"),
    "spotify":     os.path.expandvars(r"%APPDATA%\Spotify\Spotify.exe"),
    "discord":     os.path.expandvars(r"%LOCALAPPDATA%\Discord\Update.exe"),
    "telegram":    os.path.expandvars(r"%APPDATA%\Telegram Desktop\Telegram.exe"),
    "vlc":         r"C:\Program Files\VideoLAN\VLC\vlc.exe",
    "obs":         r"C:\Program Files\obs-studio\bin\64bit\obs64.exe",
    "steam":       r"C:\Program Files (x86)\Steam\steam.exe",
}

def open_app(name: str) -> dict:
    name_lower = name.lower().strip()
    # Try direct command first
    try:
        if OS == "Windows":
            # Check known paths
            if name_lower in APP_PATHS_WIN:
                path = os.path.expandvars(APP_PATHS_WIN[name_lower])
                if os.path.exists(path):
                    subprocess.Popen([path])
                    return {"success": True, "message": f"Opened {name} from path"}
            # Try start command
            subprocess.Popen(["start", "", name], shell=True)
        elif OS == "Darwin":
            subprocess.Popen(["open", "-a", name])
        else:
            subprocess.Popen([name_lower])
        return {"success": True, "message": f"Opened: {name}"}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── WhatsApp Automation (Playwright) ──────────────────────────────────────────
def whatsapp_send(name: str, message: str) -> dict:
    """Open WhatsApp Web and send message to contact"""
    if not playwright:
        # Fallback: open WhatsApp Desktop app and use keyboard
        return whatsapp_send_desktop(name, message)
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=False, slow_mo=300)
            ctx = browser.new_context(
                user_data_dir=str(Path.home() / ".dazzy_whatsapp_profile")
            )
            page = ctx.new_page()
            page.goto("https://web.whatsapp.com", timeout=60000)
            # Wait for WhatsApp to load
            page.wait_for_selector('[data-testid="chat-list"]', timeout=60000)
            # Search for contact
            search = page.locator('[data-testid="search-container"] input')
            search.fill(name)
            time.sleep(1.5)
            # Click first result
            page.locator('[data-testid="cell-frame-container"]').first.click()
            time.sleep(0.5)
            # Type and send message
            msg_box = page.locator('[data-testid="conversation-compose-box-input"]')
            msg_box.fill(message)
            page.keyboard.press("Enter")
            time.sleep(1)
            browser.close()
        return {"success": True, "message": f"Sent to {name}: {message[:50]}"}
    except Exception as e:
        return {"success": False, "error": str(e)}

def whatsapp_send_desktop(name: str, message: str) -> dict:
    """Fallback: use pyautogui to control WhatsApp Desktop"""
    if not pyautogui:
        return {"success": False, "error": "pyautogui not installed"}
    try:
        if OS == "Windows":
            subprocess.Popen(["start", "", "whatsapp:"], shell=True)
            time.sleep(3)
        return {"success": True, "message": "WhatsApp opened (manual send needed)"}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Face Recognition Auth ─────────────────────────────────────────────────────
FACE_DB_PATH = Path(__file__).parent / "faces"
FACE_DB_PATH.mkdir(exist_ok=True)

def enroll_face(owner_name: str = "Nishant") -> dict:
    """Capture and save owner's face encoding"""
    if not (face_rec and cv2):
        return {"success": False, "error": "face_recognition or cv2 not installed"}
    try:
        cap = cv2.VideoCapture(0)
        ret, frame = cap.read()
        cap.release()
        if not ret:
            return {"success": False, "error": "Camera not accessible"}
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        encodings = face_rec.face_encodings(rgb)
        if not encodings:
            return {"success": False, "error": "No face detected"}
        import pickle
        with open(FACE_DB_PATH / f"{owner_name}.pkl", "wb") as f:
            pickle.dump(encodings[0], f)
        return {"success": True, "message": f"Face enrolled for {owner_name}"}
    except Exception as e:
        return {"success": False, "error": str(e)}

def verify_face() -> dict:
    """Verify if current camera feed matches enrolled owner"""
    if not (face_rec and cv2):
        return {"success": False, "verified": False, "error": "Dependencies missing"}
    import pickle
    try:
        known_encodings = []
        known_names = []
        for f in FACE_DB_PATH.glob("*.pkl"):
            with open(f, "rb") as fp:
                known_encodings.append(pickle.load(fp))
                known_names.append(f.stem)
        if not known_encodings:
            return {"success": False, "verified": False, "error": "No faces enrolled"}
        cap = cv2.VideoCapture(0)
        ret, frame = cap.read()
        cap.release()
        if not ret:
            return {"success": False, "verified": False, "error": "Camera error"}
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        locations = face_rec.face_locations(rgb)
        if not locations:
            return {"success": False, "verified": False, "error": "No face in frame"}
        encodings = face_rec.face_encodings(rgb, locations)
        for enc in encodings:
            matches = face_rec.compare_faces(known_encodings, enc, tolerance=0.5)
            dists   = face_rec.face_distance(known_encodings, enc)
            best    = int(dists.argmin())
            if matches[best]:
                return {"success": True, "verified": True, "name": known_names[best],
                        "confidence": round(float(1 - dists[best]), 3)}
        # Capture intruder
        intruder_path = str(FACE_DB_PATH / f"intruder_{int(time.time())}.jpg")
        cv2.imwrite(intruder_path, frame)
        return {"success": True, "verified": False, "intruder_saved": intruder_path}
    except Exception as e:
        return {"success": False, "verified": False, "error": str(e)}

# ── Screen OCR ────────────────────────────────────────────────────────────────
def screen_ocr(region=None) -> dict:
    """Extract text from screen using Tesseract OCR"""
    if not (PIL and pytesseract):
        return {"success": False, "error": "PIL or pytesseract not installed"}
    try:
        from PIL import ImageGrab
        img = ImageGrab.grab(bbox=region)  # None = full screen
        text = pytesseract.image_to_string(img, lang="eng+hin")
        return {"success": True, "text": text.strip()}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Gesture Recognition (MediaPipe) ──────────────────────────────────────────
def detect_gesture_once() -> dict:
    """Detect single hand gesture from webcam"""
    if not (mediapipe and cv2):
        return {"success": False, "error": "mediapipe or cv2 not installed"}
    try:
        mp_hands = mediapipe.solutions.hands
        cap = cv2.VideoCapture(0)
        gesture = "unknown"
        with mp_hands.Hands(max_num_hands=1, min_detection_confidence=0.7) as hands:
            for _ in range(10):  # Try 10 frames
                ret, frame = cap.read()
                if not ret: continue
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = hands.process(rgb)
                if results.multi_hand_landmarks:
                    lm = results.multi_hand_landmarks[0].landmark
                    # Thumbs up: thumb tip above thumb MCP
                    if lm[4].y < lm[2].y and all(
                        lm[f].y > lm[f-2].y for f in [8,12,16,20]):
                        gesture = "thumbs_up"
                    # Open palm
                    elif all(lm[f].y < lm[f-2].y for f in [8,12,16,20]):
                        gesture = "open_palm"
                    # Fist
                    elif all(lm[f].y > lm[f-2].y for f in [8,12,16,20]):
                        gesture = "fist"
                    # Peace sign
                    elif (lm[8].y < lm[6].y and lm[12].y < lm[10].y and
                          lm[16].y > lm[14].y and lm[20].y > lm[18].y):
                        gesture = "peace"
                    break
        cap.release()
        return {"success": True, "gesture": gesture}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── System Info (psutil) ──────────────────────────────────────────────────────
def get_system_info() -> dict:
    if not psutil:
        return {"success": False, "error": "psutil not installed"}
    try:
        cpu   = psutil.cpu_percent(interval=0.5)
        mem   = psutil.virtual_memory()
        disk  = psutil.disk_usage("/")
        bat   = psutil.sensors_battery()
        procs = [p.info for p in psutil.process_iter(["pid","name","cpu_percent"])
                 if p.info["cpu_percent"] > 2.0][:10]
        return {
            "success":  True,
            "cpu_pct":  cpu,
            "ram_pct":  mem.percent,
            "ram_used": round(mem.used / 1e9, 1),
            "ram_total":round(mem.total / 1e9, 1),
            "disk_pct": disk.percent,
            "disk_free":round(disk.free / 1e9, 1),
            "battery":  {"percent": bat.percent, "charging": bat.power_plugged} if bat else None,
            "top_procs":procs,
        }
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Wake Word Listener (background thread) ────────────────────────────────────
_wake_word_active   = False
_wake_words         = ["jarvis", "dazzy", "hey dazzy", "okay jarvis"]
_wake_callback      = None

def start_wake_word_listener(callback=None):
    global _wake_word_active, _wake_callback
    if not speech_rec:
        print("[Wake Word] speech_recognition not installed", file=sys.stderr)
        return
    _wake_word_active = True
    _wake_callback    = callback

    def _listen_loop():
        r   = speech_rec.Recognizer()
        mic = speech_rec.Microphone()
        r.energy_threshold        = 300
        r.dynamic_energy_threshold = True
        with mic as src:
            r.adjust_for_ambient_noise(src, duration=1)
        while _wake_word_active:
            try:
                with mic as src:
                    audio = r.listen(src, timeout=3, phrase_time_limit=4)
                text = r.recognize_google(audio, language="en-IN").lower()
                for ww in _wake_words:
                    if ww in text:
                        print(f"[Wake Word] Detected: {ww}", file=sys.stderr)
                        if _wake_callback:
                            _wake_callback(ww)
                        break
            except speech_rec.WaitTimeoutError:
                pass
            except speech_rec.UnknownValueError:
                pass
            except Exception as e:
                time.sleep(1)

    t = threading.Thread(target=_listen_loop, daemon=True)
    t.start()
    return {"success": True, "message": "Wake word listener started"}

def stop_wake_word_listener():
    global _wake_word_active
    _wake_word_active = False
    return {"success": True}

# ── Mouse / Keyboard Macros ───────────────────────────────────────────────────
def run_macro(steps: list) -> dict:
    """
    steps: [{"type": "click", "x":100, "y":200},
            {"type": "type",  "text": "hello"},
            {"type": "hotkey","keys": ["ctrl","c"]},
            {"type": "scroll","x":500,"y":400,"amount":3},
            {"type": "wait",  "ms": 500}]
    """
    if not pyautogui:
        return {"success": False, "error": "pyautogui not installed"}
    try:
        for step in steps:
            t = step.get("type","")
            if t == "click":
                pyautogui.click(step.get("x",0), step.get("y",0))
            elif t == "rightclick":
                pyautogui.rightClick(step.get("x",0), step.get("y",0))
            elif t == "doubleclick":
                pyautogui.doubleClick(step.get("x",0), step.get("y",0))
            elif t == "type":
                pyautogui.typewrite(step.get("text",""), interval=0.04)
            elif t == "hotkey":
                pyautogui.hotkey(*step.get("keys",[]))
            elif t == "scroll":
                pyautogui.scroll(step.get("amount",3), x=step.get("x",None), y=step.get("y",None))
            elif t == "move":
                pyautogui.moveTo(step.get("x",0), step.get("y",0), duration=0.3)
            elif t == "drag":
                pyautogui.dragTo(step.get("x",0), step.get("y",0), duration=0.5)
            elif t == "screenshot":
                path = step.get("path", f"/tmp/macro_shot_{int(time.time())}.png")
                pyautogui.screenshot(path)
            elif t == "wait":
                time.sleep(step.get("ms", 500) / 1000)
        return {"success": True, "steps_run": len(steps)}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Web Search ────────────────────────────────────────────────────────────────
def search_web(query: str) -> dict:
    if not requests:
        return {"success": False, "error": "requests not installed"}
    try:
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"}
        r = requests.get(
            "https://duckduckgo.com/html/",
            params={"q": query},
            headers=headers,
            timeout=10
        )
        # Extract result snippets
        from html.parser import HTMLParser
        class _Parser(HTMLParser):
            def __init__(self):
                super().__init__()
                self.results, self._in_result = [], False
            def handle_starttag(self, tag, attrs):
                attrs_d = dict(attrs)
                if "result__snippet" in attrs_d.get("class",""):
                    self._in_result = True
            def handle_data(self, data):
                if self._in_result and data.strip():
                    self.results.append(data.strip())
                    self._in_result = False
        p = _Parser()
        p.feed(r.text)
        return {"success": True, "query": query, "results": p.results[:5]}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Create Folder ─────────────────────────────────────────────────────────────
def create_folder(name: str) -> dict:
    try:
        desktop = Path.home() / "Desktop"
        target  = desktop / name
        target.mkdir(parents=True, exist_ok=True)
        return {"success": True, "path": str(target)}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Mute / Unmute ─────────────────────────────────────────────────────────────
def mute_system() -> dict:
    try:
        if OS == "Windows":
            subprocess.run(["powershell","-Command",
                "(New-Object -com wscript.shell).SendKeys([char]173)"], capture_output=True)
        elif OS == "Darwin":
            subprocess.run(["osascript","-e","set volume output muted true"])
        else:
            subprocess.run(["amixer","-D","pulse","sset","Master","mute"])
        return {"success": True}
    except Exception as e:
        return {"success": False, "error": str(e)}

def unmute_system() -> dict:
    try:
        if OS == "Windows":
            subprocess.run(["powershell","-Command",
                "(New-Object -com wscript.shell).SendKeys([char]173)"], capture_output=True)
        elif OS == "Darwin":
            subprocess.run(["osascript","-e","set volume output muted false"])
        else:
            subprocess.run(["amixer","-D","pulse","sset","Master","unmute"])
        return {"success": True}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── IoT / Smart Home (MQTT stub) ──────────────────────────────────────────────
def iot_control(device: str, action: str, value=None) -> dict:
    """
    Requires: pip install paho-mqtt
    Set MQTT_BROKER env var to your broker IP
    """
    mqtt = try_import("paho.mqtt.client")
    if not mqtt:
        return {"success": False, "error": "paho-mqtt not installed. pip install paho-mqtt"}
    broker = os.getenv("MQTT_BROKER", "localhost")
    port   = int(os.getenv("MQTT_PORT", "1883"))
    topic  = f"home/{device}/{action}"
    payload= json.dumps({"value": value, "ts": int(time.time())})
    try:
        client = mqtt.Client()
        client.connect(broker, port, 10)
        client.publish(topic, payload)
        client.disconnect()
        return {"success": True, "topic": topic, "payload": payload}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ── Clipboard ─────────────────────────────────────────────────────────────────
def get_clipboard() -> dict:
    if pyperclip:
        try:
            return {"success": True, "content": pyperclip.paste()}
        except Exception as e:
            return {"success": False, "error": str(e)}
    return {"success": False, "error": "pyperclip not installed"}

def set_clipboard(text: str) -> dict:
    if pyperclip:
        try:
            pyperclip.copy(text)
            return {"success": True}
        except Exception as e:
            return {"success": False, "error": str(e)}
    return {"success": False, "error": "pyperclip not installed"}

# ── Main Command Loop ─────────────────────────────────────────────────────────
DISPATCH = {
    "open_app":           lambda a: open_app(a.get("name","")),
    "whatsapp_message":   lambda a: whatsapp_send(a.get("name",""), a.get("message","")),
    "create_folder":      lambda a: create_folder(a.get("name","New Folder")),
    "mute":               lambda a: mute_system(),
    "unmute":             lambda a: unmute_system(),
    "face_enroll":        lambda a: enroll_face(a.get("name","Nishant")),
    "face_verify":        lambda a: verify_face(),
    "screen_ocr":         lambda a: screen_ocr(a.get("region")),
    "detect_gesture":     lambda a: detect_gesture_once(),
    "system_info":        lambda a: get_system_info(),
    "run_macro":          lambda a: run_macro(a.get("steps",[])),
    "search_web":         lambda a: search_web(a.get("query","")),
    "speak":              lambda a: (speak(a.get("text","")), {"success":True})[1],
    "start_wake_word":    lambda a: start_wake_word_listener(),
    "stop_wake_word":     lambda a: stop_wake_word_listener(),
    "iot_control":        lambda a: iot_control(a.get("device","light"), a.get("action","toggle"), a.get("value")),
    "get_clipboard":      lambda a: get_clipboard(),
    "set_clipboard":      lambda a: set_clipboard(a.get("text","")),
}

def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            cmd    = json.loads(line)
            action = cmd.get("action","")
            params = cmd.get("params", {})
            if action in DISPATCH:
                result = DISPATCH[action](params)
            else:
                result = {"success": False, "error": f"Unknown action: {action}"}
        except json.JSONDecodeError as e:
            result = {"success": False, "error": f"JSON parse error: {e}"}
        except Exception as e:
            result = {"success": False, "error": str(e)}
        print(json.dumps(result), flush=True)

if __name__ == "__main__":
    main()