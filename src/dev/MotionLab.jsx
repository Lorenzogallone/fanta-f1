/**
 * @file MotionLab.jsx
 * @description DEV ONLY (never in the production bundle, see App.jsx): a small
 * floating panel to replay the motion moments on the emulator.
 * - force the path of browsers without the View Transitions API
 * - replay the launch, the last race recap, the lineup moment
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { LineupLockedIn } from "../components/Celebration";
import StatusGallery from "./StatusGallery";

const KEY = "fx-lab";

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};

/** Applies the switch on <html> (read by utils/viewTransition.js) */
function apply({ noVt }) {
  const root = document.documentElement;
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
  const [show, setShow] = useState(false);
  const [gallery, setGallery] = useState(() => new URLSearchParams(window.location.search).has("statusLab"));
  const navigate = useNavigate();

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
          🧪 Motion
        </button>
        {open && (
          <div style={{ width: 230, padding: 8, borderRadius: 12, background: "#f4f4f6", color: "#111", boxShadow: "0 8px 30px rgba(0,0,0,.25)" }}>
            <b>Cambio scheda</b>
            <button type="button" style={btn} onClick={() => set({ noVt: !cfg.noVt })}>
              {cfg.noVt ? "☑ " : "☐ "}Simula iPhone vecchio (senza View Transitions)
            </button>
            <b>Momenti</b>
            <button type="button" style={btn} onClick={() => { setOpen(false); replayLaunch(1600); }}>▶ Apertura app</button>
            <button type="button" style={btn} onClick={() => { setOpen(false); navigate("/?raceRecap=1"); }}>▶ Recap ultima gara</button>
            <button type="button" style={btn} onClick={() => { setOpen(false); set({ late: false }); setShow(true); }}>▶ Formazione schierata</button>
            <button type="button" style={btn} onClick={() => { setOpen(false); set({ late: true }); setShow(true); }}>▶ Formazione in ritardo</button>
            <b>Stati</b>
            <button type="button" style={btn} onClick={() => { setOpen(false); setGallery(true); }}>▶ Galleria pill, dot, delta</button>
          </div>
        )}
      </div>

      {gallery && <StatusGallery onClose={() => setGallery(false)} />}

      <LineupLockedIn
        open={show}
        picks={["Andrea Kimi Antonelli", "Carlos Sainz Jr.", "Oscar Piastri"]}
        title="Formazione schierata!"
        subtitle={cfg.late ? "Abu Dhabi GP · Consegna in ritardo · Penalità: -3 punti" : "Abu Dhabi GP"}
        hint="Tocca per chiudere"
        onClose={() => setShow(false)}
      />
    </>,
    document.body
  );
}
