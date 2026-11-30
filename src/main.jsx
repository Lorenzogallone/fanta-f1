/**
 * @file main.jsx
 * @description Application entry point - initializes React root and renders App component
 */

import "bootstrap/dist/css/bootstrap.min.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
// Mobile/PWA base rules, after the app styles so they win (safe area, 16px inputs, touch)
import "./styles/mobile.css";
import { installSwUpdateReload } from "./utils/swUpdate";

// Reload when a new version takes over (after deploy), but not while the user
// is filling in a lineup or another form: see utils/swUpdate.js
installSwUpdateReload();

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
