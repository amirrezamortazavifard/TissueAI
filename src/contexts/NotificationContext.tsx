import { createContext, useContext, useState, useCallback, useMemo, ReactNode } from "react";

export type NotificationType = "success" | "error" | "info" | "warning";

export interface NotificationAction {
  label: string;
  onClick: () => void;
}

export interface Notification {
  id: string;
  message: string;
  title?: string;
  description?: string;
  type: NotificationType;
  duration?: number;
  timestamp: number;
  read?: boolean;
  action?: NotificationAction;
}

export interface AddNotificationOptions {
  title?: string;
  description?: string;
  duration?: number;
  action?: NotificationAction;
}

interface NotificationContextType {
  notifications: Notification[];
  history: Notification[];
  unreadCount: number;
  addNotification: (
    message: string,
    type: NotificationType,
    durationOrOptions?: number | AddNotificationOptions
  ) => void;
  removeNotification: (id: string) => void;
  clearAll: () => void;
  markAllAsRead: () => void;
  removeFromHistory: (id: string) => void;
  clearHistory: () => void;
  success: (message: string, durationOrOptions?: number | AddNotificationOptions) => void;
  error: (message: string, durationOrOptions?: number | AddNotificationOptions) => void;
  info: (message: string, durationOrOptions?: number | AddNotificationOptions) => void;
  warning: (message: string, durationOrOptions?: number | AddNotificationOptions) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const MAX_ACTIVE_TOASTS = 5;
const MAX_HISTORY_ITEMS = 50;
const DEDUPE_WINDOW_MS = 1500;

let notifCounter = 0;

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [history, setHistory] = useState<Notification[]>([]);

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const addNotification = useCallback(
    (
      message: string,
      type: NotificationType,
      durationOrOptions: number | AddNotificationOptions = 4000
    ) => {
      const opts: AddNotificationOptions =
        typeof durationOrOptions === "number"
          ? { duration: durationOrOptions }
          : durationOrOptions;

      const duration = opts.duration ?? (type === "error" ? 6000 : 4000);
      const now = Date.now();
      const id = `notif-${++notifCounter}`;

      const notif: Notification = {
        id,
        message,
        title: opts.title,
        description: opts.description,
        type,
        duration,
        timestamp: now,
        read: false,
        action: opts.action,
      };

      setNotifications((prev) => {
        const isDuplicate = prev.some(
          (existing) =>
            existing.type === type &&
            existing.message === message &&
            now - existing.timestamp < DEDUPE_WINDOW_MS
        );
        if (isDuplicate) return prev;
        const next = [...prev, notif];
        return next.length > MAX_ACTIVE_TOASTS ? next.slice(next.length - MAX_ACTIVE_TOASTS) : next;
      });

      setHistory((prev) => {
        const isDuplicate =
          prev.length > 0 &&
          prev[0].type === type &&
          prev[0].message === message &&
          now - prev[0].timestamp < DEDUPE_WINDOW_MS;
        if (isDuplicate) return prev;
        return [notif, ...prev].slice(0, MAX_HISTORY_ITEMS);
      });
    },
    []
  );

  const clearAll = useCallback(() => setNotifications([]), []);

  const markAllAsRead = useCallback(() => {
    setHistory((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
  }, []);

  const removeFromHistory = useCallback((id: string) => {
    setHistory((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setNotifications([]);
  }, []);

  const unreadCount = useMemo(
    () => history.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [history]
  );

  const success = useCallback(
    (msg: string, opts?: number | AddNotificationOptions) => addNotification(msg, "success", opts),
    [addNotification]
  );
  const error = useCallback(
    (msg: string, opts?: number | AddNotificationOptions) =>
      addNotification(msg, "error", typeof opts === "number" ? opts : { duration: 6000, ...opts }),
    [addNotification]
  );
  const info = useCallback(
    (msg: string, opts?: number | AddNotificationOptions) => addNotification(msg, "info", opts),
    [addNotification]
  );
  const warning = useCallback(
    (msg: string, opts?: number | AddNotificationOptions) => addNotification(msg, "warning", opts),
    [addNotification]
  );

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        history,
        unreadCount,
        addNotification,
        removeNotification,
        clearAll,
        markAllAsRead,
        removeFromHistory,
        clearHistory,
        success,
        error,
        info,
        warning,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotification must be used within NotificationProvider");
  return ctx;
}
