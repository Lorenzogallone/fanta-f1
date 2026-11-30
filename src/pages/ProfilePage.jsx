/**
 * @file ProfilePage.jsx
 * @description Settings (/profile), opened from the gear in the top bar: account
 * email, profile (photo, names), preferences (theme, language, time zone),
 * notifications, the guided tour, administration (admins) and logout.
 */
import React, { useState, useRef, useEffect, useCallback } from "react";
import PropTypes from "prop-types";
import { Container, Form, Button, Row, Col, Modal } from "react-bootstrap";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../hooks/useAuth";
import { useTheme } from "../contexts/ThemeContext";
import { useLanguage } from "../hooks/useLanguage";
import { useTimezone, TIMEZONE_OPTIONS } from "../hooks/useTimezone";
import { uploadProfileImage, removeProfileImage, updateProfile } from "../services/profileService";
import UserAvatar from "../components/UserAvatar";
import NotificationSettings from "../components/NotificationSettings";
import LogoLoader from "../components/LogoLoader";
import "../styles/cards.css";
import "../styles/settings.css";

/** Labelled segmented buttons (theme, language) */
function Segmented({ label, options, value, onChange }) {
  return (
    <div className="settings-field">
      <span className="settings-field-label" id={`seg-${label}`}>{label}</span>
      <div className="settings-segmented" role="group" aria-labelledby={`seg-${label}`}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`settings-segment${value === o.value ? " is-active" : ""}`}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

Segmented.propTypes = {
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.string, label: PropTypes.string })).isRequired,
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};

export default function ProfilePage() {
  const { user, userProfile, isAdmin, logout, checkNicknameAvailable, updateUserProfile } = useAuth();
  const { themeMode, setMode } = useTheme();
  const navigate = useNavigate();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const { t, currentLanguage, changeLanguage, availableLanguages } = useLanguage();
  const { timezone, setTimezone } = useTimezone();

  const [nickname, setNickname] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [photoURL, setPhotoURL] = useState("");
  const [previewURL, setPreviewURL] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);

  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [nicknameError, setNicknameError] = useState("");
  const [nicknameChecking, setNicknameChecking] = useState(false);

  const fileInputRef = useRef(null);
  const debounceRef = useRef(null);

  const accentColor = "var(--accent-red)";
  const textColor = "var(--text-primary)";
  const mutedColor = "var(--text-secondary)";

  // Back to where the gear was tapped, or the user's own page when opened directly
  const goBack = () =>
    window.history.state?.idx > 0 ? navigate(-1) : navigate(user ? `/participant/${user.uid}` : "/");

  // After the logout always start from the Home: the route guards stop recording
  // the previous page (utils/loginRedirect.js), so the next user lands on the Home
  const handleLogout = async () => {
    setConfirmLogout(false);
    await logout();
    navigate("/", { replace: true });
  };

  // Initialize form from profile
  useEffect(() => {
    if (userProfile) {
      setNickname(userProfile.nickname || "");
      setFirstName(userProfile.firstName || "");
      setLastName(userProfile.lastName || "");
      setPhotoURL(userProfile.photoURL || "");
    }
  }, [userProfile]);

  // Debounced nickname validation
  const checkNickname = useCallback(
    (value) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!value.trim()) {
        setNicknameError("");
        return;
      }
      if (value.trim() === userProfile?.nickname) {
        setNicknameError("");
        return;
      }
      setNicknameChecking(true);
      debounceRef.current = setTimeout(async () => {
        try {
          const available = await checkNicknameAvailable(value.trim(), user?.uid);
          setNicknameError(available ? "" : t("profile.nicknameTaken"));
        } catch {
          setNicknameError("");
        } finally {
          setNicknameChecking(false);
        }
      }, 500);
    },
    [checkNicknameAvailable, user?.uid, userProfile?.nickname, t]
  );

  const handleNicknameChange = (e) => {
    const val = e.target.value;
    setNickname(val);
    checkNickname(val);
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("profile.imageTooLarge"));
      return;
    }

    setSelectedFile(file);
    setPreviewURL(URL.createObjectURL(file));
  };

  const handleUploadImage = async () => {
    if (!selectedFile || !user?.uid) return;
    setUploadingImage(true);
    try {
      const url = await uploadProfileImage(user.uid, selectedFile);
      setPhotoURL(url);
      setPreviewURL(null);
      setSelectedFile(null);
      updateUserProfile({ photoURL: url });
      toast.success(t("profile.profileUpdated"));
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!user?.uid) return;
    setUploadingImage(true);
    try {
      await removeProfileImage(user.uid);
      setPhotoURL("");
      setPreviewURL(null);
      setSelectedFile(null);
      updateUserProfile({ photoURL: "" });
      toast.success(t("profile.profileUpdated"));
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setUploadingImage(false);
    }
  };

  const cancelPreview = () => {
    setPreviewURL(null);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!nickname.trim() || !firstName.trim() || !lastName.trim()) {
      toast.error(t("auth.allFieldsRequired"));
      return;
    }
    if (nicknameError) return;

    setSaving(true);
    try {
      await updateProfile(user.uid, {
        nickname: nickname.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      updateUserProfile({
        nickname: nickname.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      toast.success(t("profile.profileUpdated"));
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setSaving(false);
    }
  };

  const hasChanges =
    nickname.trim() !== (userProfile?.nickname || "") ||
    firstName.trim() !== (userProfile?.firstName || "") ||
    lastName.trim() !== (userProfile?.lastName || "");

  const memberSince = userProfile?.createdAt
    ? new Date(userProfile.createdAt.seconds * 1000).toLocaleDateString(
        currentLanguage === "en" ? "en-GB" : "it-IT",
        { day: "2-digit", month: "long", year: "numeric", timeZone: timezone }
      )
    : "—";

  const themeOptions = ["light", "auto", "dark"].map((mode) => ({
    value: mode,
    label: t(`profile.${mode}`),
  }));
  const languageOptions = availableLanguages.map((lang) => ({ value: lang.code, label: lang.name }));

  return (
    <Container className="fx settings-page py-2" style={{ maxWidth: 600 }}>
      <div className="settings-header">
        <button type="button" className="settings-back" onClick={goBack} aria-label={t("settings.back")}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <div className="min-w-0">
          <h1 className="settings-title">{t("settings.title")}</h1>
          {user?.email && <div className="settings-email">{user.email}</div>}
        </div>
      </div>

      {/* Profile */}
      <h2 className="settings-section-title">{t("settings.profile")}</h2>
      <div className="fx-card settings-card">
          {/* Avatar Section */}
          <div className="text-center mb-4">
            <div
              style={{ cursor: "pointer", display: "inline-block", position: "relative" }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
              aria-label={t("profile.changePhoto")}
            >
              <UserAvatar
                photoURL={previewURL || photoURL}
                name={nickname}
                size={96}
              />
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  right: 0,
                  backgroundColor: accentColor,
                  color: "#fff",
                  borderRadius: "50%",
                  width: 32,
                  height: 32,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "2px solid var(--bg-primary)",
                }}
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />

            <div className="mt-2 d-flex gap-2 justify-content-center">
              {previewURL && (
                <>
                  <Button
                    size="sm"
                    variant="outline-success"
                    onClick={handleUploadImage}
                    disabled={uploadingImage}
                  >
                    {uploadingImage ? (
                      <LogoLoader size="sm" />
                    ) : (
                      t("common.save")
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline-secondary"
                    onClick={cancelPreview}
                    disabled={uploadingImage}
                  >
                    {t("common.cancel")}
                  </Button>
                </>
              )}
              {!previewURL && photoURL && (
                <Button
                  size="sm"
                  variant="outline-danger"
                  onClick={handleRemoveImage}
                  disabled={uploadingImage}
                >
                  {uploadingImage ? (
                    <LogoLoader size="sm" />
                  ) : (
                    t("profile.removePhoto")
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Personal Info Form */}
          <Form onSubmit={handleSave}>
            <Form.Group className="mb-3">
              <Form.Label style={{ color: textColor, fontSize: "var(--fs-14)" }}>
                {t("profile.nickname")} *
              </Form.Label>
              <div className="position-relative">
                <Form.Control
                  type="text"
                  value={nickname}
                  onChange={handleNicknameChange}
                  required
                  isInvalid={!!nicknameError}
                  style={{ borderColor: accentColor }}
                />
                {nicknameChecking && (
                  <LogoLoader
                    size="sm"
                    style={{
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--text-secondary)",
                    }}
                  />
                )}
                <Form.Control.Feedback type="invalid">
                  {nicknameError}
                </Form.Control.Feedback>
              </div>
            </Form.Group>

            <Row className="g-3 mb-3">
              <Col xs={6}>
                <Form.Group>
                  <Form.Label style={{ color: textColor, fontSize: "var(--fs-14)" }}>
                    {t("profile.firstName")} *
                  </Form.Label>
                  <Form.Control
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </Form.Group>
              </Col>
              <Col xs={6}>
                <Form.Group>
                  <Form.Label style={{ color: textColor, fontSize: "var(--fs-14)" }}>
                    {t("profile.lastName")} *
                  </Form.Label>
                  <Form.Control
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                  />
                </Form.Group>
              </Col>
            </Row>

            <div className="mb-3" style={{ color: mutedColor, fontSize: "var(--fs-12)" }}>
              {t("profile.memberSince")}: {memberSince}
            </div>

            <Button
              variant="danger"
              type="submit"
              className="w-100"
              disabled={saving || !hasChanges || !!nicknameError || nicknameChecking}
              style={{
                backgroundColor: accentColor,
                borderColor: accentColor,
              }}
            >
              {saving ? (
                <>
                  <LogoLoader size="sm" className="me-2" />
                  {t("profile.savingProfile")}
                </>
              ) : (
                t("common.save")
              )}
            </Button>
          </Form>

      </div>

      {/* Preferences */}
      <h2 className="settings-section-title">{t("settings.preferences")}</h2>
      <div className="fx-card settings-card">
        <Segmented label={t("profile.theme")} options={themeOptions} value={themeMode} onChange={setMode} />
        <Segmented label={t("profile.language")} options={languageOptions} value={currentLanguage} onChange={changeLanguage} />
        <div className="settings-field">
          <label className="settings-field-label" htmlFor="settings-timezone">{t("profile.timezone")}</label>
          <Form.Select
            id="settings-timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="settings-select"
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.flag} {tz.label}
              </option>
            ))}
          </Form.Select>
        </div>
      </div>

      {/* Notifications */}
      <h2 className="settings-section-title">{t("settings.notifications")}</h2>
      <div className="fx-card settings-card">
        <NotificationSettings style={{ color: textColor }} />
      </div>

      {/* Guide, administration */}
      <div className="fx-card settings-card settings-rows">
        <button
          type="button"
          className="settings-row"
          onClick={() => window.dispatchEvent(new Event("fantaf1:tour-start"))}
        >
          <span>
            <span className="settings-row-title">{t("tour.replay")}</span>
            <span className="settings-row-text">{t("tour.replayHint")}</span>
          </span>
          <span className="settings-row-chevron" aria-hidden="true">›</span>
        </button>
        {isAdmin && (
          <Link to="/admin" className="settings-row">
            <span>
              <span className="settings-row-title">{t("settings.admin")}</span>
              <span className="settings-row-text">{t("settings.adminHint")}</span>
            </span>
            <span className="settings-row-chevron" aria-hidden="true">›</span>
          </Link>
        )}
      </div>

      {/* Logout, last */}
      <div className="fx-card settings-card settings-rows">
        <button type="button" className="settings-row settings-logout" onClick={() => setConfirmLogout(true)}>
          {t("auth.logout")}
        </button>
      </div>

      <Modal show={confirmLogout} onHide={() => setConfirmLogout(false)} centered size="sm">
        <Modal.Header className="border-0 pb-0">
          <Modal.Title style={{ fontSize: "var(--fs-16)" }}>{t("auth.logout")}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="pt-1" style={{ fontSize: "var(--fs-14)" }}>
          {t("auth.logoutConfirm")}
        </Modal.Body>
        <Modal.Footer className="border-0 pt-0">
          <Button variant="outline-secondary" onClick={() => setConfirmLogout(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" onClick={handleLogout}>
            {t("auth.logout")}
          </Button>
        </Modal.Footer>
      </Modal>
    </Container>
  );
}
