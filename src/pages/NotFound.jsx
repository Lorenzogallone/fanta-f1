/**
 * @file NotFound.jsx
 * @description Page for unknown addresses, with a way back to the Home.
 */
import React from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../hooks/useLanguage";
import "../styles/cards.css";

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <div className="fx d-flex justify-content-center py-4">
      <div className="fx-card text-center p-4" style={{ maxWidth: 420, width: "100%" }}>
        <h1 style={{ fontSize: "var(--fs-20)", fontWeight: 700 }}>{t("settings.notFoundTitle")}</h1>
        <p style={{ color: "var(--text-secondary)" }}>{t("settings.notFoundText")}</p>
        <Link to="/" className="btn btn-danger" style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>
          {t("settings.notFoundHome")}
        </Link>
      </div>
    </div>
  );
}
