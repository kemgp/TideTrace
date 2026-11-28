import { PAGE_SIZE } from "../../../api/pagination.js";
import EmptyState from "../../../components/EmptyState.jsx";
import React from "react";
import { useApp } from "../../../context/AppContext.jsx";
import AdminIcon from "../../../components/AdminIcon.jsx";
import PageHeader from "../../../components/PageHeader.jsx";
import RemoteState, { Pagination } from "../../../components/RemoteState.jsx";

export default function Notifications() {
  const {
    notifications,
    unreadNotificationCount,
    notificationsLoading,
    notificationsError,
    notificationAction,
    notificationsOffset,
    setNotificationsOffset,
    refreshNotifications,
    markNotificationsRead,
  } = useApp();
  const busy = notificationsLoading || notificationAction?.busy;
  return (
    <>
      <PageHeader
        eyebrow="Notifications"
        title="Stay updated"
        subtitle="Review decisions and feedback on your Traces and reports."
        actions={
          <>
            <button className="btn outline banner-secondary" disabled={busy} onClick={refreshNotifications}>
              Refresh
            </button>
            <button
              className="banner-action"
              disabled={busy || !unreadNotificationCount}
              onClick={() => markNotificationsRead(null)}
            >
              Mark all read
            </button>
          </>
        }
      />
      <div className="page-body notifications-page">
        <RemoteState loading={notificationsLoading} error={notificationsError} retry={refreshNotifications} />
        {notificationAction?.error && <p role="alert">{notificationAction.error}</p>}
        <span className="notification-announcement" role="status">
          {notificationAction?.message || ""}
        </span>
        {!notificationsLoading && !notificationsError && (
          <>
            {!notifications.length && (
              <EmptyState
                title={notificationsOffset ? "No more notifications." : "You're all caught up. No notifications yet."}
                hint={notificationsOffset ? undefined : "Updates about your traces will show up here."}
              />
            )}
            {notifications.map((n) => (
              <div className={`nitem notification-item${n.unread ? " is-unread" : ""}`} key={n.id}>
                <div className="nico" aria-hidden="true">
                  <AdminIcon name="bell" />
                </div>
                <div className="tx">
                  {n.text}
                  <div className="tm">
                    <time dateTime={n.created_at}>{n.when}</time>
                  </div>
                </div>
                <button
                  className="btn ghost sm notification-read-action"
                  disabled={busy || !n.unread}
                  aria-hidden={!n.unread}
                  tabIndex={n.unread ? 0 : -1}
                  onClick={() => markNotificationsRead([n.id])}
                >
                  Mark as read
                </button>
              </div>
            ))}
          </>
        )}
        <Pagination
          offset={notificationsOffset}
          count={notifications.length}
          size={PAGE_SIZE}
          onChange={setNotificationsOffset}
          loading={Boolean(busy)}
        />
      </div>
    </>
  );
}
