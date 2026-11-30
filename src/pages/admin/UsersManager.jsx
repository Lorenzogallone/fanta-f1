/**
 * @file UsersManager.jsx
 * @description Admin view of the registered accounts (users/{uid}) joined with
 * the current season's participants (ranking/{uid}). Safe client actions only:
 * edit nickname/names, add to / remove from the current season.
 * Admin rights (custom claim) and account deletion need the Admin SDK and are
 * deliberately not available here.
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import PropTypes from "prop-types";
import { Button, Form, Alert, Badge, Modal, ListGroup } from "react-bootstrap";
import { collection, getDocs, doc, writeBatch, runTransaction } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { useAuth } from "../../hooks/useAuth";
import { error } from "../../utils/logger";
import { isRankingReset } from "../../services/seasonArchive";
import LogoLoader from "../../components/LogoLoader";

/** New participant: same defaults as AuthContext.jsx (DEFAULT_RANKING) */
const NEW_RANKING = {
  puntiTotali: 0,
  jolly: 0,
  usedLateSubmission: false,
  pointsByRace: {},
  championshipPiloti: [],
  championshipCostruttori: [],
  championshipPts: 0,
};

const providerLabel = (p, t) =>
  p === "google.com" || p === "google" ? "Google" : p === "password" ? t("admin.providerPassword") : p || "—";

export default function UsersManager({ onDataChange }) {
  const { t } = useLanguage();
  const { user: me, isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState(null); // row being edited
  const [form, setForm] = useState({ nickname: "", firstName: "", lastName: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [usersSnap, rankSnap] = await Promise.all([
        getDocs(collection(db, "users")),
        getDocs(collection(db, "ranking")),
      ]);
      const ranking = new Map(rankSnap.docs.map((d) => [d.id, d.data()]));
      const list = usersSnap.docs.map((d) => ({ id: d.id, profile: d.data(), ranking: ranking.get(d.id) || null }));
      // Participants without a users doc (added by hand before accounts existed)
      rankSnap.docs.filter((d) => !usersSnap.docs.some((u) => u.id === d.id))
        .forEach((d) => list.push({ id: d.id, profile: null, ranking: d.data() }));
      list.sort((a, b) => (a.profile?.nickname || a.ranking?.name || a.id).localeCompare(b.profile?.nickname || b.ranking?.name || b.id, "it"));
      setRows(list);
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("common.error")}: ${err.message}` });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.profile?.nickname, r.profile?.email, r.profile?.firstName, r.profile?.lastName, r.ranking?.name]
      .some((v) => v && String(v).toLowerCase().includes(q)));
  }, [rows, filter]);

  const done = async (text) => {
    setMessage({ type: "success", text });
    await load();
    onDataChange?.();
  };
  const fail = (err) => {
    error(err);
    setMessage({ type: "danger", text: `${t("common.error")}: ${err.message}` });
  };

  const openEdit = (r) => {
    setEditing(r);
    setForm({ nickname: r.profile?.nickname || "", firstName: r.profile?.firstName || "", lastName: r.profile?.lastName || "" });
    setMessage(null);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const nickname = form.nickname.trim();
    if (!nickname) return;
    const taken = rows.some((r) => r.id !== editing.id && (r.profile?.nickname || "").toLowerCase() === nickname.toLowerCase());
    if (taken) { setMessage({ type: "warning", text: t("seasons.usersNicknameTaken") }); return; }
    setSaving(true);
    try {
      // users and ranking together; ranking only if the player has one this season
      const b = writeBatch(db);
      b.update(doc(db, "users", editing.id), { nickname, firstName: form.firstName.trim(), lastName: form.lastName.trim() });
      if (editing.ranking) b.update(doc(db, "ranking", editing.id), { name: nickname });
      await b.commit();
      setEditing(null);
      await done(t("seasons.usersSaved"));
    } catch (err) { fail(err); } finally { setSaving(false); }
  };

  const addToSeason = async (r) => {
    setSaving(true); setMessage(null);
    try {
      // never overwrite an entry created meanwhile (e.g. the player signed in)
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "ranking", r.id);
        if ((await tx.get(ref)).exists()) return;
        tx.set(ref, { name: r.profile?.nickname || r.id, ...NEW_RANKING });
      });
      await done(t("seasons.usersAdded", { name: r.profile?.nickname || r.id }));
    } catch (err) { fail(err); } finally { setSaving(false); }
  };

  const removeFromSeason = async (r) => {
    // Only empty entries: a participant with points, jolly or picks keeps them
    if (!isRankingReset(r.ranking)) return;
    if (!window.confirm(t("seasons.usersRemoveConfirm", { name: r.ranking?.name || r.id }))) return;
    setSaving(true); setMessage(null);
    try {
      // re-checked inside the transaction: picks/jolly added meanwhile are kept
      const removed = await runTransaction(db, async (tx) => {
        const ref = doc(db, "ranking", r.id);
        const cur = await tx.get(ref);
        if (!cur.exists() || !isRankingReset(cur.data())) return false;
        tx.delete(ref);
        return true;
      });
      if (!removed) { setMessage({ type: "warning", text: t("seasons.usersRemoveBlocked") }); await load(); return; }
      await done(t("seasons.usersRemoved", { name: r.ranking?.name || r.id }));
    } catch (err) { fail(err); } finally { setSaving(false); }
  };

  if (loading && !rows.length) return <div className="text-center py-4"><LogoLoader /></div>;

  const participants = rows.filter((r) => r.ranking).length;

  return (
    <>
      {message && (
        <Alert variant={message.type} dismissible onClose={() => setMessage(null)} className="py-2 mb-3 small">
          {message.text}
        </Alert>
      )}

      <div className="admin-box small mb-3">
        <div className="mb-1">{t("seasons.usersSummary", { users: String(rows.filter((r) => r.profile).length), participants: String(participants) })}</div>
        <div className="text-muted mb-1">{t("seasons.usersAdminNote")}</div>
        <code className="d-block mb-1">node scripts/setAdminClaim.js &lt;email&gt;</code>
        <div className="text-muted mb-1">{t("seasons.usersDeleteNote")}</div>
        <div className="text-muted">{t("seasons.usersRejoinNote")}</div>
      </div>

      <Form.Control size="sm" className="mb-2" placeholder={t("seasons.usersSearch")} value={filter}
        onChange={(e) => setFilter(e.target.value)} aria-label={t("seasons.usersSearch")} />

      <ListGroup variant="flush" className="admin-list">
        {visible.map((r) => {
          const p = r.profile;
          const created = p?.createdAt?.toDate?.();
          const self = me?.uid === r.id;
          const removable = r.ranking && isRankingReset(r.ranking);
          return (
            <ListGroup.Item key={r.id} className="px-3 py-2">
              <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                <strong>{p?.nickname || r.ranking?.name || r.id}</strong>
                {r.ranking
                  ? <Badge bg="success" style={{ fontSize: "0.6rem" }}>{t("seasons.usersParticipant")}</Badge>
                  : <Badge bg="secondary" style={{ fontSize: "0.6rem" }}>{t("seasons.usersNotParticipant")}</Badge>}
                {!p && <Badge bg="warning" text="dark" style={{ fontSize: "0.6rem" }}>{t("seasons.usersNoProfile")}</Badge>}
                {self && isAdmin && <Badge bg="danger" style={{ fontSize: "0.6rem" }}>admin</Badge>}
              </div>
              <div className="small text-muted mb-2">
                {[p?.firstName, p?.lastName].filter(Boolean).join(" ") || "—"} · {p?.email || "—"} · {providerLabel(p?.provider, t)}
                {created ? ` · ${created.toLocaleDateString()}` : ""}
                {" · "}{t("seasons.usersAdminLabel")}: {self ? (isAdmin ? t("seasons.yes") : t("seasons.no")) : t("seasons.usersAdminUnknown")}
              </div>
              <div className="d-flex flex-wrap gap-1">
                {p && (
                  <Button size="sm" variant="outline-primary" className="py-0 px-2" style={{ fontSize: "0.7rem" }}
                    onClick={() => openEdit(r)} disabled={saving}>
                    {t("common.edit")}
                  </Button>
                )}
                {!r.ranking && p && (
                  <Button size="sm" variant="outline-success" className="py-0 px-2" style={{ fontSize: "0.7rem" }}
                    onClick={() => addToSeason(r)} disabled={saving}>
                    {t("seasons.usersAdd")}
                  </Button>
                )}
                {r.ranking && (
                  <Button size="sm" variant="outline-danger" className="py-0 px-2" style={{ fontSize: "0.7rem" }}
                    onClick={() => removeFromSeason(r)} disabled={saving || !removable}
                    title={removable ? undefined : t("seasons.usersRemoveBlocked")}>
                    {t("seasons.usersRemove")}
                  </Button>
                )}
              </div>
            </ListGroup.Item>
          );
        })}
      </ListGroup>

      <Modal show={!!editing} onHide={() => !saving && setEditing(null)} centered size="sm">
        <Form onSubmit={saveEdit}>
          <Modal.Header closeButton={!saving}>
            <Modal.Title className="fs-6">{t("common.edit")}</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {["nickname", "firstName", "lastName"].map((k) => (
              <Form.Group key={k} className="mb-2" controlId={`user-${k}`}>
                <Form.Label className="small fw-semibold">{t(`seasons.users_${k}`)}</Form.Label>
                <Form.Control size="sm" value={form[k]} required={k === "nickname"} maxLength={40}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })} disabled={saving} />
              </Form.Group>
            ))}
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" size="sm" onClick={() => setEditing(null)} disabled={saving}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving || !form.nickname.trim()}>
              {saving ? <LogoLoader size="sm" /> : t("common.save")}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </>
  );
}

UsersManager.propTypes = {
  onDataChange: PropTypes.func,
};
