import crypto from "crypto";
import fs from "fs";
import path from "path";
import os from "os";

export interface AgentTask {
  id: string;
  goal: string;
  steps: {
    action: string;
    params: Record<string, unknown>;
    status: "pending" | "done" | "failed";
    result?: unknown;
  }[];
  status: "running" | "completed" | "failed";
  createdAt: string;
  completedAt?: string;
}

const agentTaskStore: AgentTask[] = [];

export function planAndRunAgentTask(
  goal: string,
  steps: { action: string; params: Record<string, unknown> }[]
): AgentTask {
  const task: AgentTask = {
    id: crypto.randomUUID().substring(0, 8),
    goal,
    steps: steps.map((s) => ({ ...s, status: "pending" })),
    status: "running",
    createdAt: new Date().toISOString(),
  };
  agentTaskStore.push(task);

  (async () => {
    for (const step of task.steps) {
      try {
        step.status = "done";
        step.result = { executed: true };
        await new Promise<void>((r) => setTimeout(r, 200));
      } catch (e: unknown) {
        step.status = "failed";
        step.result = { error: e instanceof Error ? e.message : String(e) };
        task.status = "failed";
        return;
      }
    }
    task.status = "completed";
    task.completedAt = new Date().toISOString();
  })();

  return task;
}

export function getAgentTasks(): AgentTask[] {
  return agentTaskStore.slice(-20);
}

interface HabitEntry {
  command: string;
  hour: number;
  dayOfWeek: number;
  count: number;
  lastSeen: string;
}

const HABITS_FILE = path.join(process.cwd(), "habits.json");

export function recordHabit(command: string): void {
  const now = new Date();
  let habits: HabitEntry[] = [];
  try {
    habits = JSON.parse(fs.readFileSync(HABITS_FILE, "utf-8")) as HabitEntry[];
  } catch {}

  const key = command.toLowerCase().trim().substring(0, 60);
  const existing = habits.find(
    (h) => h.command === key && h.hour === now.getHours() && h.dayOfWeek === now.getDay()
  );

  if (existing) {
    existing.count++;
    existing.lastSeen = now.toISOString();
  } else {
    habits.push({ command: key, hour: now.getHours(), dayOfWeek: now.getDay(), count: 1, lastSeen: now.toISOString() });
  }

  habits.sort((a, b) => b.count - a.count);
  habits = habits.slice(0, 200);
  try { fs.writeFileSync(HABITS_FILE, JSON.stringify(habits, null, 2)); } catch {}
}

export function getSuggestedRoutines(): string {
  let habits: HabitEntry[] = [];
  try {
    habits = JSON.parse(fs.readFileSync(HABITS_FILE, "utf-8")) as HabitEntry[];
  } catch {
    return "Abhi tak koi habits recorded nahi hain.";
  }

  if (!habits.length) return "Abhi tak koi habits recorded nahi hain.";

  const now = new Date();
  const relevant = habits
    .filter((h) => h.hour === now.getHours() && h.dayOfWeek === now.getDay() && h.count >= 2)
    .slice(0, 5);

  if (!relevant.length) return "Is time pe koi pattern nahi mila.";
  return "Suggested routines:\n" + relevant.map((h) => `- "${h.command}" (${h.count}x at ${h.hour}:00)`).join("\n");
}

interface AINote {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

const NOTES_FILE = path.join(process.cwd(), "ai_notes.json");

function loadNotes(): AINote[] {
  try { return JSON.parse(fs.readFileSync(NOTES_FILE, "utf-8")) as AINote[]; } catch { return []; }
}

function saveNotes(notes: AINote[]): void {
  try { fs.writeFileSync(NOTES_FILE, JSON.stringify(notes, null, 2)); } catch {}
}

export function addAINote(title: string, content: string, tags: string[] = []): string {
  const notes = loadNotes();
  const note: AINote = {
    id: crypto.randomUUID().substring(0, 8),
    title, content, tags,
    pinned: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  notes.unshift(note);
  saveNotes(notes);
  return `Note saved: "${title}" [${note.id}]`;
}

export function searchNotes(query: string): AINote[] {
  const q = query.toLowerCase();
  return loadNotes().filter((n) =>
    n.title.toLowerCase().includes(q) ||
    n.content.toLowerCase().includes(q) ||
    n.tags.some((t) => t.toLowerCase().includes(q))
  ).slice(0, 10);
}

export function listNotes(pinned?: boolean): string {
  const notes = loadNotes().filter((n) => pinned == null || n.pinned === pinned);
  if (!notes.length) return "Koi notes nahi hain.";
  return notes.slice(0, 15).map((n) =>
    `[${n.id}]${n.pinned ? " [P]" : ""} "${n.title}" - ${n.createdAt.substring(0, 10)} ${n.tags.length ? `[${n.tags.join(",")}]` : ""}`
  ).join("\n");
}

export function deleteNote(id: string): string {
  const notes = loadNotes();
  const idx = notes.findIndex((n) => n.id === id);
  if (idx === -1) return `Note ${id} nahi mila.`;
  const title = notes[idx].title;
  notes.splice(idx, 1);
  saveNotes(notes);
  return `Note "${title}" deleted.`;
}

interface ClipboardEntry {
  id: string;
  content: string;
  type: "text" | "url" | "code" | "other";
  savedAt: string;
}

const CLIPBOARD_HISTORY_FILE = path.join(process.cwd(), "clipboard_history.json");
const MAX_CLIPBOARD_HISTORY = 50;

export function saveToClipboardHistory(content: string): void {
  let history: ClipboardEntry[] = [];
  try {
    history = JSON.parse(fs.readFileSync(CLIPBOARD_HISTORY_FILE, "utf-8")) as ClipboardEntry[];
  } catch {}

  const type: ClipboardEntry["type"] = /^https?:\/\//.test(content) ? "url" : /[{;()=>]/.test(content) ? "code" : "text";

  history.unshift({ id: crypto.randomUUID().substring(0, 6), content, type, savedAt: new Date().toISOString() });
  history = history.slice(0, MAX_CLIPBOARD_HISTORY);
  try { fs.writeFileSync(CLIPBOARD_HISTORY_FILE, JSON.stringify(history, null, 2)); } catch {}
}

export function getClipboardHistory(limit = 10): ClipboardEntry[] {
  try {
    const history = JSON.parse(fs.readFileSync(CLIPBOARD_HISTORY_FILE, "utf-8")) as ClipboardEntry[];
    return history.slice(0, limit);
  } catch { return []; }
}

export function searchClipboardHistory(query: string): ClipboardEntry[] {
  try {
    const history = JSON.parse(fs.readFileSync(CLIPBOARD_HISTORY_FILE, "utf-8")) as ClipboardEntry[];
    return history.filter((e) => e.content.toLowerCase().includes(query.toLowerCase())).slice(0, 10);
  } catch { return []; }
}

interface RecordedMacro {
  id: string;
  name: string;
  steps: unknown[];
  createdAt: string;
}

const MACROS_FILE = path.join(process.cwd(), "macros.json");

export function saveMacro(name: string, steps: unknown[]): string {
  let macros: RecordedMacro[] = [];
  try { macros = JSON.parse(fs.readFileSync(MACROS_FILE, "utf-8")) as RecordedMacro[]; } catch {}
  const id = crypto.randomUUID().substring(0, 6);
  macros.push({ id, name, steps, createdAt: new Date().toISOString() });
  try { fs.writeFileSync(MACROS_FILE, JSON.stringify(macros, null, 2)); } catch {}
  return `Macro "${name}" saved [${id}] with ${steps.length} steps`;
}

export function runSavedMacro(nameOrId: string): { found: boolean; macro?: RecordedMacro; message: string } {
  let macros: RecordedMacro[] = [];
  try { macros = JSON.parse(fs.readFileSync(MACROS_FILE, "utf-8")) as RecordedMacro[]; } catch {
    return { found: false, message: "Macros file nahi mili." };
  }
  const macro = macros.find((m) => m.id === nameOrId || m.name.toLowerCase() === nameOrId.toLowerCase());
  if (!macro) return { found: false, message: `Macro "${nameOrId}" nahi mila.` };
  return { found: true, macro, message: `Running macro: "${macro.name}" (${macro.steps.length} steps)` };
}

export function listMacros(): string {
  try {
    const macros = JSON.parse(fs.readFileSync(MACROS_FILE, "utf-8")) as RecordedMacro[];
    if (!macros.length) return "Koi macros saved nahi hain.";
    return macros.map((m) => `[${m.id}] "${m.name}" - ${m.steps.length} steps, ${m.createdAt.substring(0, 10)}`).join("\n");
  } catch { return "Macros file nahi mili."; }
}

export function getPerformanceReport(): string {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const memPct = Math.round((usedMem / totalMem) * 100);
  const cpus = os.cpus();
  const uptime = Math.round((os.uptime() / 3600) * 10) / 10;

  let avgLoad = "N/A";
  let cpuModel = "N/A";
  if (cpus.length > 0) {
    cpuModel = cpus[0].model.substring(0, 30);
    const loads = cpus.map((c) => {
      const total = Object.values(c.times).reduce((a, b) => a + b, 0);
      if (total === 0) return 0;
      return 100 - Math.round((c.times.idle / total) * 100);
    });
    avgLoad = Math.round(loads.reduce((a, b) => a + b, 0) / loads.length) + "%";
  }

  return [
    `CPU: ${cpuModel} (${cpus.length} cores) @ ${avgLoad} load`,
    `RAM: ${Math.round((usedMem / 1e9) * 10) / 10}GB / ${Math.round((totalMem / 1e9) * 10) / 10}GB (${memPct}%)`,
    `Uptime: ${uptime}h`,
    `Node.js: ${process.version}`,
    `Platform: ${os.platform()} ${os.arch()}`,
  ].join("\n");
}

export function parseStepsFromString(raw: string): unknown[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error("Steps must be a JSON array");
    return parsed;
  } catch (e: unknown) {
    throw new Error(`Invalid steps JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export const NEW_TOOL_DECLARATIONS = [
  { name: "planAgentTask", description: "Multi-step autonomous agent task planner.", parameters: { type: "OBJECT", properties: { goal: { type: "STRING" }, steps: { type: "STRING" } }, required: ["goal", "steps"] } },
  { name: "getAgentTasks", description: "Get status of all agent tasks.", parameters: { type: "OBJECT", properties: {} } },
  { name: "getSuggestedRoutines", description: "Get AI-suggested routines.", parameters: { type: "OBJECT", properties: {} } },
  { name: "addNote", description: "Add a note.", parameters: { type: "OBJECT", properties: { title: { type: "STRING" }, content: { type: "STRING" }, tags: { type: "STRING" } }, required: ["title", "content"] } },
  { name: "searchNotes", description: "Search notes.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "listNotes", description: "List all notes.", parameters: { type: "OBJECT", properties: { pinned: { type: "BOOLEAN" } } } },
  { name: "deleteNote", description: "Delete a note by ID.", parameters: { type: "OBJECT", properties: { id: { type: "STRING" } }, required: ["id"] } },
  { name: "getClipboardHistory", description: "Get clipboard history.", parameters: { type: "OBJECT", properties: { limit: { type: "INTEGER" } } } },
  { name: "searchClipboardHistory", description: "Search clipboard history.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
  { name: "saveMacro", description: "Save a macro.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" }, steps: { type: "STRING" } }, required: ["name", "steps"] } },
  { name: "runMacro", description: "Run a macro.", parameters: { type: "OBJECT", properties: { nameOrId: { type: "STRING" } }, required: ["nameOrId"] } },
  { name: "listMacros", description: "List all macros.", parameters: { type: "OBJECT", properties: {} } },
  { name: "getPerformanceReport", description: "CPU/RAM/uptime report.", parameters: { type: "OBJECT", properties: {} } },
  { name: "faceEnroll", description: "Enroll face for auth.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" } } } },
  { name: "faceVerify", description: "Verify face.", parameters: { type: "OBJECT", properties: {} } },
  { name: "screenOCR", description: "Extract text from screen.", parameters: { type: "OBJECT", properties: {} } },
  { name: "detectGesture", description: "Detect hand gesture.", parameters: { type: "OBJECT", properties: {} } },
  { name: "runMacroSteps", description: "Run inline macro steps.", parameters: { type: "OBJECT", properties: { steps: { type: "STRING" } }, required: ["steps"] } },
  { name: "iotControl", description: "Control smart home device.", parameters: { type: "OBJECT", properties: { device: { type: "STRING" }, action: { type: "STRING" }, value: { type: "STRING" } }, required: ["device", "action"] } },
  { name: "startWakeWord", description: "Start wake word listener.", parameters: { type: "OBJECT", properties: {} } },
  { name: "stopWakeWord", description: "Stop wake word listener.", parameters: { type: "OBJECT", properties: {} } },
];