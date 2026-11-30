/**
 * @file MotionLab.jsx
 * @description PROTOTYPE, DEV ONLY (never in the production bundle): a small
 * floating panel to compare the motion prototypes on the emulator.
 * - tab switch: "F1" (push + speed streaks) or "classic" (today's slide)
 * - force the path of browsers without the View Transitions API
 * - replay the launch, the last race recap, the lineup moment
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import LastRaceFlag from "../components/LastRaceFlag";
import { LineupLockedIn } from "../components/Celebration";

const KEY = "fx-lab";

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};

/** Applies the switches on <html> (read by motion.css and utils/viewTransition.js) */
function apply({ tab, noVt }) {
  const root = document.documentElement;
  if (tab === "classic") root.dataset.fxTab = "classic";
  else delete root.dataset.fxTab;
  if (noVt) root.dataset.fxNoVt = "";
  else delete root.dataset.fxNoVt;
}

/** Shows the real launch splash again (markup taken from index.html), then lets it go */
async function replayLaunch(holdMs) {
  const html = await fetch("/", { headers: { accept: "text/html" } }).then((r) => r.text());
  const doc = new DOMParser().parseFromString(html, "text/html");
  const splash = doc.getElementById("global-splash");
  if (!splash) return;
  const el = document.importNode(splash, true);
  document.body.appendChild(el);
  setTimeout(() => {
    el.classList.remove("active");
    setTimeout(() => el.remove(), 700);
  }, holdMs);
}

const box = {
  position: "fixed",
  left: 8,
  top: 76,
  zIndex: 2100,
  fontSize: 13,
};

const btn = {
  display: "block",
  width: "100%",
  margin: "4px 0",
  padding: "6px 8px",
  border: "1px solid #ccc",
  borderRadius: 8,
  background: "#fff",
  color: "#111",
  textAlign: "left",
};

export default function MotionLab() {
  const [open, setOpen] = useState(false);
  const [cfg, setCfg] = useState(read);
  const [show, setShow] = useState(null); // "recap" | "lineup"

  useEffect(() => {
    apply(cfg);
    localStorage.setItem(KEY, JSON.stringify(cfg));
  }, [cfg]);

  const set = (patch) => setCfg((c) => ({ ...c, ...patch }));

  return createPortal(
    <>
      <div style={box}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{ ...btn, width: "auto", background: "#111", color: "#fff", borderColor: "#111" }}
          aria-expanded={open}
        >
          🧪 Prototipi
        </button>
        {open && (
          <div style={{ width: 230, padding: 8, borderRadius: 12, background: "#f4f4f6", color: "#111", boxShadow: "0 8px 30px rgba(0,0,0,.25)" }}>
            <b>Cambio scheda</b>
            <button type="button" style={{ ...btn, fontWeight: cfg.tab !== "classic" ? 700 : 400 }} onClick={() => set({ tab: "f1" })}>
              {cfg.tab !== "classic" ? "● " : "○ "}F1: spinta + scie
            </button>
            <button type="button" style={{ ...btn, fontWeight: cfg.tab === "classic" ? 700 : 400 }} onClick={() => set({ tab: "classic" })}>
              {cfg.tab === "classic" ? "● " : "○ "}Classico (oggi)
            </button>
            <button type="button" style={btn} onClick={() => set({ noVt: !cfg.noVt })}>
              {cfg.noVt ? "☑ " : "☐ "}Simula iPhone vecchio (senza View Transitions)
            </button>
            <b>Momenti</b>
            <button type="button" style={btn} onClick={() => { setOpen(false); replayLaunch(1600); }}>▶ Apertura app</button>
            <button type="button" style={btn} onClick={() => { setOpen(false); setShow("recap"); }}>▶ Recap ultima gara</button>
            <button type="button" style={btn} onClick={() => { setOpen(false); setShow("lineup"); }}>▶ Formazione schierata (oggi)</button>
          </div>
        )}
      </div>

      {show === "recap" && (
        <div
          onClick={() => setShow(null)}
          style={{ position: "fixed", inset: 0, zIndex: 1900, background: "rgba(0,0,0,.35)", display: "flex", alignItems: "center", padding: 12 }}
        >
          <div style={{ width: "100%" }}>
            <LastRaceFlag
              round="R24"
              raceName="Abu Dhabi GP"
              podium={["Andrea Kimi Antonelli", "George Russell", "Oscar Piastri"]}
              hits={[false, true, false]}
              points={10}
              position={6}
              moved={2}
            />
          </div>
        </div>
      )}

      <LineupLockedIn
        open={show === "lineup"}
        picks={["Andrea Kimi Antonelli", "Carlos Sainz Jr.", "Oscar Piastri"]}
        title="Formazione schierata!"
        subtitle="Abu Dhabi GP"
        hint="Tocca per chiudere"
        onClose={() => setShow(null)}
      />
    </>,
    document.body
  );
}
