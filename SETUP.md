# DAZZY OS — Upgrade Guide
## Existing code UNCHANGED. Sirf files add karo.

---

## 📁 File Placement

```
your-project/
├── agent.py                    ← REPLACE with python/agent.py
├── server.ts                   ← DO NOT TOUCH (only append)
├── modules/
│   └── server-extensions.ts   ← NEW FILE (add this)
└── src/components/
    └── JarvisHUD.tsx           ← NEW FILE (drop-in HUD)
```

---

## ⚡ Step 1 — Install Python Dependencies

```bash
pip install pyautogui opencv-python mediapipe pyttsx3 SpeechRecognition \
    pyperclip psutil playwright face-recognition pytesseract \
    paho-mqtt requests Pillow numpy langchain openai chromadb
```

For Playwright browsers:
```bash
playwright install chromium
```

For Tesseract OCR (Windows):
Download from: https://github.com/UB-Mannheim/tesseract/wiki
Then set: `pytesseract.pytesseract.tesseract_cmd = r'C:\Program Files\Tesseract-OCR\tesseract.exe'`

---

## ⚡ Step 2 — Add to server.ts

At the top of server.ts, after existing imports, add:

```typescript
import {
  planAndRunAgentTask, getAgentTasks,
  recordHabit, getSuggestedRoutines,
  addAINote, searchNotes, listNotes, deleteNote,
  saveToClipboardHistory, getClipboardHistory, searchClipboardHistory,
  saveMacro, runSavedMacro, listMacros,
  getPerformanceReport,
  NEW_TOOL_DECLARATIONS,
} from "./modules/server-extensions";
```

In `toolDeclarations` array, append `...NEW_TOOL_DECLARATIONS` at the end.

---

## ⚡ Step 3 — Add Tool Handlers

Inside the `for (const call of functionCalls)` loop in server.ts,
add these cases AFTER the existing handlers:

```typescript
// ── NEW HANDLERS ──────────────────────────────────────────────────────────
else if (name === "planAgentTask") {
  let steps = [];
  try { steps = JSON.parse(a.steps); } catch {}
  const task = planAndRunAgentTask(a.goal, steps);
  result = { success: true, taskId: task.id, message: `Agent task started: ${task.goal}` };
}
else if (name === "getAgentTasks") {
  result = { success: true, tasks: getAgentTasks() };
}
else if (name === "getSuggestedRoutines") {
  result = { success: true, routines: getSuggestedRoutines() };
}
else if (name === "addNote") {
  const tags = a.tags ? a.tags.split(",").map((t:string)=>t.trim()) : [];
  result = { success: true, message: addAINote(a.title, a.content, tags) };
}
else if (name === "searchNotes") {
  result = { success: true, notes: searchNotes(a.query) };
}
else if (name === "listNotes") {
  result = { success: true, notes: listNotes(a.pinned) };
}
else if (name === "deleteNote") {
  result = { success: true, message: deleteNote(a.id) };
}
else if (name === "getClipboardHistory") {
  result = { success: true, history: getClipboardHistory(Number(a.limit||10)) };
}
else if (name === "searchClipboardHistory") {
  result = { success: true, history: searchClipboardHistory(a.query) };
}
else if (name === "saveMacro") {
  let steps = [];
  try { steps = JSON.parse(a.steps); } catch {}
  result = { success: true, message: saveMacro(a.name, steps) };
}
else if (name === "runMacro") {
  const res = runSavedMacro(a.nameOrId);
  if (res.found && res.macro) {
    await sendToAgent("run_macro", { steps: res.macro.steps });
  }
  result = { success: res.found, message: res.message };
}
else if (name === "listMacros") {
  result = { success: true, macros: listMacros() };
}
else if (name === "getPerformanceReport") {
  result = { success: true, report: getPerformanceReport() };
}
else if (name === "faceEnroll") {
  result = await sendToAgent("face_enroll", { name: a.name || "Nishant" });
}
else if (name === "faceVerify") {
  result = await sendToAgent("face_verify", {});
}
else if (name === "screenOCR") {
  result = await sendToAgent("screen_ocr", {});
}
else if (name === "detectGesture") {
  result = await sendToAgent("detect_gesture", {});
}
else if (name === "runMacroSteps") {
  let steps = [];
  try { steps = JSON.parse(a.steps); } catch {}
  result = await sendToAgent("run_macro", { steps });
}
else if (name === "iotControl") {
  result = await sendToAgent("iot_control", {
    device: a.device, action: a.action, value: a.value
  });
}
else if (name === "startWakeWord") {
  result = await sendToAgent("start_wake_word", {});
}
else if (name === "stopWakeWord") {
  result = await sendToAgent("stop_wake_word", {});
}
// ── Record habit on every command ─────────────────────────────────────────
// Add this AFTER the tool handler if-else chain:
recordHabit(name);
```

---

## ⚡ Step 4 — Add HUD to Your Frontend

In `src/App.tsx` (or wherever your main component is):

```tsx
import JarvisHUD from "./components/JarvisHUD";

// Inside your JSX:
export default function App() {
  return (
    <div>
      {/* ...existing UI... */}
      <JarvisHUD />   {/* Add this line — renders floating HUD */}
    </div>
  );
}
```

---

## ⚡ Step 5 — Environment Variables (.env)

```env
# Existing
GEMINI_API_KEY=your_key
GEMINI_VISION_KEY=your_key          # optional separate key

# New additions
DAZZY_PIN=your_secure_pin            # default: 1234
MEMORY_SECRET_KEY=32-char-secret     # AES encryption key
WEATHER_API_KEY=openweathermap_key   # optional

# IoT (optional)
MQTT_BROKER=192.168.1.100
MQTT_PORT=1883

# OpenRouter fallback (optional)
OPENROUTER_API_KEY=sk-or-xxxx
```

---

## 🎙️ Voice Commands Now Available

After upgrade, DAZZY can handle:

| Command | What Happens |
|---------|-------------|
| "Mere liye note save karo..." | `addNote` tool |
| "Sabse pehle Chrome kholo, phir WhatsApp" | `planAgentTask` |
| "Aaj ke kaam kya hain?" | `getTasks` |
| "Meri screen ka text padhdo" | `screenOCR` via agent |
| "Mera face enroll karo" | `faceEnroll` → webcam |
| "5 minute ka timer set karo" | `setTimer` (existing) |
| "Light on karo" | `iotControl` via MQTT |
| "Copy history dikhao" | `getClipboardHistory` |
| "Is macro ko save karo" | `saveMacro` |
| "System performance batao" | `getPerformanceReport` |

---

## 📦 What Was NOT Changed

- `server.ts` core logic: untouched
- Existing tool handlers: untouched
- Memory system: untouched (extended)
- Vision cascade: untouched
- WebSocket architecture: untouched
- Python agent (old agent.py): replaced with superset
  (all old actions still work: open_app, whatsapp_message,
   create_folder, mute, unmute, search_web)
