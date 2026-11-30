/**
 * @file PageSkeletons.jsx
 * @description Loading placeholders for whole pages, laid out like the real
 * page (same columns and card heights) so nothing jumps when data arrives.
 */
import React from "react";
import Skeleton, { SkeletonBlock, SkeletonCard, SkeletonRows } from "./Skeleton";
import "../styles/cards.css";

/** Home: the personal summary card (position, points, jolly, last race) */
export function SummarySkeleton() {
  return (
    <Skeleton>
      <SkeletonCard title={false} height={64} />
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

/** Race detail: back row, hero, sessions, lineups (heights measured on the real page at 375px) */
export function RaceDetailSkeleton() {
  return (
    <Skeleton className="fx race-page d-flex flex-column" style={{ gap: 12 }}>
      <div className="d-flex align-items-center gap-2" style={{ height: 42 }}>
        <SkeletonBlock width={42} height={42} circle />
        <SkeletonBlock width={90} height={12} />
      </div>
      <div className="fx-card sk-card" style={{ height: 260 }}>
        <SkeletonBlock width="35%" height={12} className="sk-title" />
        <SkeletonBlock width="60%" height={28} />
      </div>
      <div className="fx-card sk-card" style={{ height: 206 }}>
        <SkeletonBlock width="45%" height={12} className="sk-title" />
        <SkeletonRows rows={3} avatar={false} />
      </div>
      <div className="fx-card sk-card" style={{ height: 157 }}>
        <SkeletonBlock width="40%" height={12} className="sk-title" />
        <SkeletonRows rows={2} avatar={false} />
      </div>
    </Skeleton>
  );
}

/** Player page (Io): profile card, tab strip, race rows (heights measured on the real page at 375px) */
export function PlayerSkeleton() {
  return (
    <Skeleton className="fx player-view d-flex flex-column">
      <div className="fx-card sk-card" style={{ height: 257 }}>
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
      <SkeletonBlock height={52} style={{ borderRadius: "var(--radius-card)", marginTop: 16 }} />
      <div style={{ marginTop: 12 }}>
        <SkeletonCard title={false} rows={6} />
      </div>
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
