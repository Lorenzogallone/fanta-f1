/**
 * @file Footer.jsx
 * @description Footer component with disclaimer and copyright
 */

import React from "react";
import { Container } from "react-bootstrap";
import { useLanguage } from "../hooks/useLanguage";

/**
 * Footer component displaying F1 disclaimer and copyright
 * @returns {JSX.Element} Footer component
 */
export default function Footer() {
  const { t } = useLanguage();
  const currentYear = new Date().getFullYear();

  return (
    <footer className="app-footer mt-4">
      <Container className="py-3 text-center">
        <div className="app-footer-text">
          <div className="mb-1">
            {t("footer.disclaimer.text") ||
              "This is an unofficial fantasy game and is not affiliated with, endorsed by, or connected to Formula 1, Formula One Management, or any of its related entities. All F1-related trademarks, logos, and race data are property of Formula One World Championship Limited."}
          </div>
          <div>
            © {currentYear} {t("footer.copyright") || "Fanta F1 - All rights reserved"}
          </div>
        </div>
      </Container>
    </footer>
  );
}
