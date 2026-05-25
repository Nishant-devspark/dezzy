/**
 * DAZZY OS — JarvisHUD.tsx
 * Drop this into your src/components/ folder.
 * Import and render <JarvisHUD /> anywhere in your App.tsx
 * It reads from WebSocket state — no props needed.
 */

import { useEffect, useRef, useState } from "react";

interface SystemState {
  volume?: number;
  brightness?: number;
  focusMode?: boolean;
  wifiEnabled?: boolean;
  muted?: boolean;
  currentSpeaker?: string;
  lastCommand?: string;
  memoryInfo?: { total: string; used: string; free: string };
  uptimeHours?: number;
  lastBatteryInfo?: { percent: number; charging: boolean };
  activeTimers?: { id: string; label: string; endsAt: number }[];
  activeTasks?: { id: string; title: string; priority: string; status: string }[];
  authLocked?: boolean;
  lastVisionModel?: string;
  screenWatchActive?: boolean;
  securityAlerts?: string[];
}

const COLORS = {
  primary:  "#00d4ff",
  accent:   "#7c3aed",
  success:  "#10b981",
  warning:  "#f59e0b",
  danger:   "#ef4444",
  text:     "#e2e8f0",
  muted:    "#64748b",
  bg:       "rgba(8,14,28,0.92)",
  card:     "rgba(15,23,42,0.85)",
  border:   "rgba(0,212,255,0.18)",
};

// ── Mini Arc Gauge ────────────────────────────────────────────────────────────
function ArcGauge({ value, max=100, label, color=COLORS.primary, size=64 }: {
  value: number; max?: number; label: string; color?: string; size?: number;
}) {
  const pct = Math.min(1, value / max);
  const r   = size * 0.38;
  const cx  = size / 2;
  const cy  = size / 2;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ * 0.75; // 270° arc
  const gap  = circ - dash;

  return (
    <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:4 }}>
      <svg width={size} height={size} style={{ transform:"rotate(135deg)" }}>
        {/* Track */}
        <circle cx={cx} cy={cy} r={r} fill="none"
          stroke="rgba(255,255,255,0.08)" strokeWidth={4}
          strokeDasharray={`${circ*0.75} ${circ*0.25}`}
          strokeLinecap="round" />
        {/* Fill */}
        <circle cx={cx} cy={cy} r={r} fill="none"
          stroke={color} strokeWidth={4}
          strokeDasharray={`${dash} ${gap + circ*0.25}`}
          strokeLinecap="round"
          style={{ transition:"stroke-dasharray 0.6s ease" }} />
        {/* Value */}
        <text x={cx} y={cy+1} textAnchor="middle" dominantBaseline="central"
          style={{ fill:COLORS.text, fontSize:14, fontWeight:600,
                   transform:"rotate(-135deg)", transformOrigin:`${cx}px ${cy}px` }}>
          {Math.round(value)}
        </text>
      </svg>
      <span style={{ fontSize:10, color:COLORS.muted, letterSpacing:1, textTransform:"uppercase" }}>
        {label}
      </span>
    </div>
  );
}

// ── Pulse Dot ─────────────────────────────────────────────────────────────────
function PulseDot({ active, color=COLORS.success }: { active: boolean; color?: string }) {
  return (
    <span style={{ position:"relative", display:"inline-flex", width:8, height:8 }}>
      {active && (
        <span style={{
          position:"absolute", inset:0, borderRadius:"50%",
          background:color, opacity:0.4,
          animation:"dazzy-ping 1.2s ease-in-out infinite",
        }} />
      )}
      <span style={{
        position:"relative", width:8, height:8, borderRadius:"50%",
        background: active ? color : COLORS.muted,
      }} />
    </span>
  );
}

// ── Timer Chip ────────────────────────────────────────────────────────────────
function TimerChip({ timer }: { timer: { id:string; label:string; endsAt:number } }) {
  const [rem, setRem] = useState(Math.max(0, Math.round((timer.endsAt - Date.now()) / 1000)));
  useEffect(() => {
    const iv = setInterval(() => setRem(Math.max(0, Math.round((timer.endsAt - Date.now()) / 1000))), 1000);
    return () => clearInterval(iv);
  }, [timer.endsAt]);
  const mm = String(Math.floor(rem/60)).padStart(2,"0");
  const ss = String(rem%60).padStart(2,"0");
  return (
    <div style={{
      display:"flex", alignItems:"center", gap:6, padding:"3px 8px",
      borderRadius:6, background:"rgba(245,158,11,0.12)",
      border:"0.5px solid rgba(245,158,11,0.3)", fontSize:11, color:COLORS.warning,
    }}>
      <span>⏱</span>
      <span style={{ fontFamily:"monospace" }}>{mm}:{ss}</span>
      <span style={{ color:COLORS.muted, maxWidth:80, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
        {timer.label}
      </span>
    </div>
  );
}

// ── Main HUD ──────────────────────────────────────────────────────────────────
export default function JarvisHUD() {
  const [state, setState]   = useState<SystemState>({});
  const [msgs, setMsgs]     = useState<{text:string; ts:number; type:"info"|"warn"|"success"}[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab]       = useState<"status"|"tasks"|"timers"|"log">("status");
  const wsRef               = useRef<WebSocket | null>(null);
  const scanRef             = useRef(0);

  // Scanning animation frame counter
  useEffect(() => {
    const iv = setInterval(() => { scanRef.current = (scanRef.current + 1) % 100; }, 40);
    return () => clearInterval(iv);
  }, []);

  // Connect to existing WebSocket
  useEffect(() => {
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/live-ws`);
      wsRef.current = ws;
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "state")  setState(msg.state);
          if (msg.type === "pulse") {
            setState(prev => ({ ...prev, memoryInfo:msg.memory, uptimeHours:msg.uptime }));
          }
          if (msg.type === "timer_done") {
            addMsg(`Timer done: ${msg.label}`, "success");
          }
          if (msg.type === "screen_watch_update") {
            addMsg("Screen analysed", "info");
          }
          if (msg.type === "session_locked") {
            addMsg("Session locked 🔒", "warn");
          }
        } catch {}
      };
      ws.onclose = () => setTimeout(connect, 3000);
    };
    connect();
    return () => wsRef.current?.close();
  }, []);

  function addMsg(text:string, type:"info"|"warn"|"success"="info") {
    setMsgs(prev => [{text, ts:Date.now(), type}, ...prev].slice(0,30));
  }

  const tasks   = state.activeTasks || [];
  const timers  = state.activeTimers || [];
  const alerts  = state.securityAlerts || [];

  const PRIORITY_COLOR: Record<string,string> = {
    critical: COLORS.danger, high: COLORS.warning,
    medium: COLORS.primary, low: COLORS.muted,
  };

  if (collapsed) {
    return (
      <>
        <style>{`
          @keyframes dazzy-ping { 0%,100%{transform:scale(1);opacity:0.4} 50%{transform:scale(2.2);opacity:0} }
        `}</style>
        <div onClick={() => setCollapsed(false)} style={{
          position:"fixed", bottom:24, right:24, zIndex:9999,
          width:48, height:48, borderRadius:24,
          background: COLORS.bg, border:`1.5px solid ${COLORS.border}`,
          display:"flex", alignItems:"center", justifyContent:"center",
          cursor:"pointer", backdropFilter:"blur(12px)",
        }}>
          <PulseDot active={!state.authLocked} color={state.authLocked?COLORS.danger:COLORS.success} />
        </div>
      </>
    );
  }

  return (
    <>
      <style>{`
        @keyframes dazzy-ping { 0%,100%{transform:scale(1);opacity:0.4} 50%{transform:scale(2.2);opacity:0} }
        @keyframes dazzy-scan { 0%{transform:translateY(-100%)} 100%{transform:translateY(600%)} }
        .dazzy-tab-btn { background:none; border:none; cursor:pointer; padding:6px 12px;
          border-radius:6px; font-size:11px; letter-spacing:0.5px; text-transform:uppercase;
          color:${COLORS.muted}; transition:all 0.2s; }
        .dazzy-tab-btn:hover { background:rgba(0,212,255,0.08); color:${COLORS.primary}; }
        .dazzy-tab-btn.active { background:rgba(0,212,255,0.12); color:${COLORS.primary};
          border-bottom:1.5px solid ${COLORS.primary}; }
        ::-webkit-scrollbar { width:4px; }
        ::-webkit-scrollbar-track { background:transparent; }
        ::-webkit-scrollbar-thumb { background:${COLORS.border}; border-radius:2px; }
      `}</style>

      <div style={{
        position:"fixed", bottom:24, right:24, zIndex:9999,
        width:320, maxHeight:480,
        background:COLORS.bg, border:`1px solid ${COLORS.border}`,
        borderRadius:14, backdropFilter:"blur(16px)",
        fontFamily:'"Segoe UI",system-ui,sans-serif',
        boxShadow:`0 0 40px rgba(0,212,255,0.08), inset 0 1px 0 rgba(255,255,255,0.05)`,
        overflow:"hidden", display:"flex", flexDirection:"column",
      }}>

        {/* Scanning line */}
        <div style={{
          position:"absolute", left:0, right:0, height:1,
          background:`linear-gradient(90deg,transparent,${COLORS.primary},transparent)`,
          opacity:0.3, animation:"dazzy-scan 4s linear infinite", zIndex:1, pointerEvents:"none",
        }} />

        {/* Header */}
        <div style={{
          display:"flex", alignItems:"center", justifyContent:"space-between",
          padding:"10px 14px 0", position:"relative", zIndex:2,
        }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <PulseDot active={!state.authLocked}
              color={state.authLocked ? COLORS.danger : COLORS.success} />
            <span style={{ fontSize:13, fontWeight:600, color:COLORS.primary, letterSpacing:1 }}>
              DAZZY OS
            </span>
            {state.authLocked && (
              <span style={{ fontSize:10, color:COLORS.danger, background:"rgba(239,68,68,0.15)",
                padding:"1px 6px", borderRadius:4 }}>LOCKED</span>
            )}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:6 }}>
            <span style={{ fontSize:10, color:COLORS.muted }}>{state.currentSpeaker || "Nishant"}</span>
            {state.screenWatchActive && (
              <span title="Screen Watch ON" style={{ fontSize:10, color:COLORS.accent,
                background:"rgba(124,58,237,0.15)", padding:"1px 6px", borderRadius:4 }}>👁 WATCH</span>
            )}
            <button onClick={() => setCollapsed(true)}
              style={{ background:"none", border:"none", color:COLORS.muted,
                cursor:"pointer", fontSize:16, lineHeight:1, padding:"0 2px" }}>⟩</button>
          </div>
        </div>

        {/* Gauge Row */}
        <div style={{
          display:"flex", justifyContent:"space-around", padding:"10px 8px 8px",
          borderBottom:`0.5px solid ${COLORS.border}`,
        }}>
          <ArcGauge value={state.volume??70}    label="Vol"    color={COLORS.primary}  />
          <ArcGauge value={state.brightness??80} label="Bright" color={COLORS.accent}   />
          <ArcGauge
            value={parseInt(state.memoryInfo?.used ?? "0")}
            max={parseInt(state.memoryInfo?.total ?? "16")||16}
            label="RAM"
            color={COLORS.success}
          />
          <ArcGauge value={state.lastBatteryInfo?.percent??100} label="Bat"
            color={state.lastBatteryInfo?.charging ? COLORS.success : COLORS.warning} />
        </div>

        {/* Tabs */}
        <div style={{ display:"flex", borderBottom:`0.5px solid ${COLORS.border}`, padding:"0 8px" }}>
          {(["status","tasks","timers","log"] as const).map(t => (
            <button key={t} className={`dazzy-tab-btn${tab===t?" active":""}`}
              onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>

        {/* Content */}
        <div style={{ overflowY:"auto", flex:1, padding:"8px 12px" }}>

          {/* STATUS TAB */}
          {tab === "status" && (
            <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
              {/* Last Command */}
              <div style={{ fontSize:11, color:COLORS.muted, letterSpacing:0.5, marginBottom:2 }}>
                LAST COMMAND
              </div>
              <div style={{
                fontSize:12, color:COLORS.text, padding:"5px 8px",
                background:"rgba(255,255,255,0.04)", borderRadius:6,
                border:`0.5px solid ${COLORS.border}`,
                whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis",
              }}>
                {state.lastCommand || "Standby…"}
              </div>

              {/* Status Pills */}
              <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginTop:4 }}>
                {[
                  { label: state.wifiEnabled?"WiFi ON":"WiFi OFF", color: state.wifiEnabled?COLORS.success:COLORS.danger },
                  { label: state.muted?"Muted":"Sound", color: state.muted?COLORS.warning:COLORS.success },
                  { label: state.focusMode?"Focus":"Normal", color: state.focusMode?COLORS.accent:COLORS.muted },
                  { label: `⏱️ ${state.uptimeHours?.toFixed(1) || "0"}h`, color: COLORS.muted },
                  { label: state.lastVisionModel !== "none" ? `👁 ${state.lastVisionModel?.split("-")[0]}` : "Vision off",
                    color: state.lastVisionModel !== "none" ? COLORS.primary : COLORS.muted },
                ].map(p => (
                  <span key={p.label} style={{
                    fontSize:10, padding:"2px 7px", borderRadius:10,
                    border:`0.5px solid ${p.color}33`,
                    background:`${p.color}14`, color:p.color,
                  }}>{p.label}</span>
                ))}
              </div>

              {/* Security alerts */}
              {alerts.length > 0 && (
                <div style={{ marginTop:4 }}>
                  <div style={{ fontSize:11, color:COLORS.danger, marginBottom:3 }}>⚠️ SECURITY ALERTS</div>
                  {alerts.slice(0,3).map((a,i) => (
                    <div key={i} style={{ fontSize:11, color:COLORS.danger,
                      background:"rgba(239,68,68,0.08)", borderRadius:4, padding:"3px 6px", marginBottom:2 }}>
                      {a}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TASKS TAB */}
          {tab === "tasks" && (
            <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
              {tasks.length === 0
                ? <div style={{ fontSize:12, color:COLORS.muted, textAlign:"center", paddingTop:16 }}>
                    No active tasks
                  </div>
                : tasks.slice(0,10).map(t => (
                  <div key={t.id} style={{
                    display:"flex", alignItems:"center", gap:8, padding:"5px 8px",
                    background:"rgba(255,255,255,0.03)", borderRadius:6,
                    border:`0.5px solid ${COLORS.border}`,
                  }}>
                    <span style={{
                      width:6, height:6, borderRadius:3, flexShrink:0,
                      background: PRIORITY_COLOR[t.priority] || COLORS.muted,
                    }} />
                    <span style={{ fontSize:11, color:COLORS.text, flex:1,
                      overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                      {t.title}
                    </span>
                    <span style={{ fontSize:10, color:COLORS.muted,
                      background:"rgba(255,255,255,0.05)", padding:"1px 5px", borderRadius:4 }}>
                      {t.status}
                    </span>
                  </div>
                ))
              }
            </div>
          )}

          {/* TIMERS TAB */}
          {tab === "timers" && (
            <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
              {timers.length === 0
                ? <div style={{ fontSize:12, color:COLORS.muted, textAlign:"center", paddingTop:16 }}>
                    No active timers
                  </div>
                : timers.map(t => <TimerChip key={t.id} timer={t} />)
              }
            </div>
          )}

          {/* LOG TAB */}
          {tab === "log" && (
            <div style={{ display:"flex", flexDirection:"column", gap:3 }}>
              {msgs.length === 0
                ? <div style={{ fontSize:12, color:COLORS.muted, textAlign:"center", paddingTop:16 }}>
                    No recent events
                  </div>
                : msgs.slice(0,20).map((m,i) => (
                  <div key={i} style={{ display:"flex", gap:6, fontSize:11, alignItems:"flex-start" }}>
                    <span style={{ color:COLORS.muted, flexShrink:0, fontFamily:"monospace" }}>
                      {new Date(m.ts).toLocaleTimeString("en",{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"})}
                    </span>
                    <span style={{
                      color: m.type==="warn"?COLORS.warning:m.type==="success"?COLORS.success:COLORS.text
                    }}>{m.text}</span>
                  </div>
                ))
              }
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding:"6px 12px", borderTop:`0.5px solid ${COLORS.border}`,
          display:"flex", justifyContent:"space-between", alignItems:"center",
        }}>
          <span style={{ fontSize:10, color:COLORS.muted }}>
            Session: {state.authLocked ? "🔒 Locked" : "✅ Active"}
          </span>
          <span style={{ fontSize:10, color:COLORS.muted, fontFamily:"monospace" }}>
            {new Date().toLocaleTimeString("en",{hour12:false})}
          </span>
        </div>

      </div>
    </>
  );
}
