/**
 * @file AdminRoute.jsx
 * @description Route guard that redirects non-admin users to home
 */

import React from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import LogoLoader from "./LogoLoader";
import { markSignedIn, loginRedirectState } from "../utils/loginRedirect";

export default function AdminRoute({ children }) {
  const { user, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="d-flex justify-content-center align-items-center" style={{ minHeight: "60vh" }}>
        <LogoLoader />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={loginRedirectState(location)} replace />;
  }

  markSignedIn();

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
}
