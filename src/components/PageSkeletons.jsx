/**
 * @file PageSkeletons.jsx
 * @description Loading placeholders for whole pages, laid out like the real
 * page (same columns and card heights) so nothing jumps when data arrives.
 */
import React from "react";
import { Row, Col } from "react-bootstrap";
import Skeleton, { SkeletonBlock, SkeletonCard, SkeletonRows } from "./Skeleton";
import "../styles/cards.css";

/** Home: summary card, links (desktop) and the leaderboard */
export function HomeSkeleton() {
  return (
    <Skeleton className="fx home-page">
      <Row className="g-3 g-lg-4 justify-content-center">
        <Col xs={12} lg={6} xl={5}>
          <div className="d-flex flex-column gap-3">
            <SkeletonCard title={false} height={64} />
            <SkeletonCard title={false} height={160} className="d-none d-lg-block" />
          </div>
        </Col>
        <Col xs={12} lg={6} xl={5}>
          <SkeletonCard rows={8} />
        </Col>
      </Row>
    </Skeleton>
  );
}

/** Leaderboard body (inside its own card) */
export function LeaderboardSkeleton() {
  return (
    <Skeleton className="sk-inset">
      <SkeletonRows rows={8} />
    </Skeleton>
  );
}

/** Race detail: hero, sessions, lineup card */
export function RaceDetailSkeleton() {
  return (
    <Skeleton className="fx race-page d-flex flex-column gap-3">
      <SkeletonCard title={false} height={150} />
      <SkeletonCard rows={4} />
      <SkeletonCard height={72} />
    </Skeleton>
  );
}

/** Player page (Io): profile card, tab strip, race rows */
export function PlayerSkeleton() {
  return (
    <Skeleton className="fx player-view d-flex flex-column gap-3">
      <div className="fx-card sk-card">
        <div className="d-flex align-items-center gap-3 mb-3">
          <SkeletonBlock width={56} height={56} circle />
          <div className="flex-grow-1">
            <SkeletonBlock width="45%" height={20} className="mb-2" />
            <SkeletonBlock width="30%" height={14} />
          </div>
        </div>
        <SkeletonBlock width="60%" height={32} className="mb-3" />
        <SkeletonBlock width="80%" height={24} />
      </div>
      <SkeletonBlock height={50} style={{ borderRadius: "var(--radius-card)" }} />
      <SkeletonCard title={false} rows={6} />
    </Skeleton>
  );
}

/** Fanta (History): segmented control, race select, race card */
export function HistorySkeleton() {
  return (
    <Skeleton className="fx d-flex flex-column gap-3">
      <SkeletonBlock height={50} style={{ borderRadius: "var(--radius-card)", maxWidth: 420, margin: "0 auto" }} />
      <div>
        <SkeletonBlock width={110} height={12} className="mb-2" />
        <SkeletonBlock height={44} />
      </div>
      <SkeletonCard rows={5} />
    </Skeleton>
  );
}
