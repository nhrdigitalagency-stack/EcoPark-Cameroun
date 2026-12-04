import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState';
import { formatDateTime } from '../../lib/format';
import { canAccessSection } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { NavSection } from '../../types/ecopark';

export function NotificationsView({
  onNavigate,
  routeSegments,
  onSubPathChange,
}: {
  onNavigate: (
    section: NavSection,
    payload?: { openModal?: string; searchId?: string; subSegments?: string[] }
  ) => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}) {
  const { state, currentUser, userNotifications, markNotificationRead, markAllNotificationsRead } =
    useParkStore();
  const [onlyUnread, setOnlyUnread] = useState(() => routeSegments?.[0] === 'non-lues');



  const tz = state.settings.timezone;
  const visible = onlyUnread ? userNotifications.filter((n) => !n.isRead) : userNotifications;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
          <button
            type="button"
            onClick={() => setOnlyUnread(false)}
            className={`min-h-[36px] px-3.5 rounded-[8px] text-xs font-semibold cursor-pointer ${
              !onlyUnread ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            Toutes ({userNotifications.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyUnread(true)}
            className={`min-h-[36px] px-3.5 rounded-[8px] text-xs font-semibold cursor-pointer ${
              onlyUnread ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            Non lues ({userNotifications.filter((n) => !n.isRead).length})
          </button>
        </div>

        <button
          type="button"
          onClick={markAllNotificationsRead}
          className="min-h-[40px] px-3.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <CheckCheck className="w-4 h-4 text-[#0E5A33]" />
          <span>Tout marquer comme lu</span>
        </button>
      </div>

      <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden divide-y divide-[#E2E8DF]">
        {visible.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="Aucune notification"
            description="Les alertes de billets déjà utilisés, écarts de caisse, capacité ou demandes de remboursement apparaissent ici."
          />
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.isRead ? 'bg-white' : 'bg-[#E8F5E0]/35'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#14281D]">{n.title}</span>
                  {!n.isRead && (
                    <span className="text-[11px] font-semibold text-[#0E5A33]">· Nouveau</span>
                  )}
                </div>
                <p className="text-xs text-[#5F7367]">{n.body}</p>
                <div className="text-[11px] text-[#5F7367] tabular-nums">
                  {formatDateTime(n.createdAt, tz)} · Réf. {n.entityId}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] bg-white text-xs font-semibold text-[#14281D] cursor-pointer"
                  >
                    Marquer lu
                  </button>
                )}
                {(() => {
                  const target: NavSection =
                    n.entityType === 'ticket'
                      ? 'tickets'
                      : n.entityType === 'reservation'
                      ? 'reservations'
                      : n.entityType === 'payment' || n.entityType === 'cash_session'
                      ? 'cashier'
                      : n.entityType === 'user'
                      ? 'users'
                      : 'visitors';
                  if (!canAccessSection(currentUser, target)) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(n.id);
                        onNavigate(
                          target,
                          n.entityId && target !== 'users' ? { searchId: n.entityId } : undefined
                        );
                      }}
                      className="px-3 py-1.5 rounded-[8px] bg-[#0E5A33] text-white text-xs font-semibold cursor-pointer"
                    >
                      Ouvrir
                    </button>
                  );
                })()}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
