import { useCallback, useEffect, useRef, useState } from "react";
import { X, CheckCircle2, AlertCircle, AlertTriangle, Info } from "lucide-react";
import type { Notification } from "../contexts/NotificationContext";

const iconMap = {
  success: <CheckCircle2 size={15} />,
  error: <AlertCircle size={15} />,
  warning: <AlertTriangle size={15} />,
  info: <Info size={15} />,
};

const colorMap = {
  success: {
    bg: "linear-gradient(135deg, rgba(11,18,32,0.94), rgba(20,42,34,0.92))",
    border: "rgba(34,197,94,0.35)",
    text: "#E8EEF8",
    subtext: "rgba(232,238,248,0.75)",
    icon: "#22c55e",
    glow: "rgba(34,197,94,0.18)",
  },
  error: {
    bg: "linear-gradient(135deg, rgba(11,18,32,0.95), rgba(48,20,24,0.92))",
    border: "rgba(239,68,68,0.38)",
    text: "#E8EEF8",
    subtext: "rgba(232,238,248,0.75)",
    icon: "#ef4444",
    glow: "rgba(239,68,68,0.2)",
  },
  warning: {
    bg: "linear-gradient(135deg, rgba(11,18,32,0.94), rgba(48,35,16,0.92))",
    border: "rgba(245,158,11,0.35)",
    text: "#E8EEF8",
    subtext: "rgba(232,238,248,0.75)",
    icon: "#f59e0b",
    glow: "rgba(245,158,11,0.18)",
  },
  info: {
    bg: "linear-gradient(135deg, rgba(11,18,32,0.94), rgba(18,36,56,0.92))",
    border: "rgba(50,213,232,0.32)",
    text: "#E8EEF8",
    subtext: "rgba(232,238,248,0.75)",
    icon: "#32D5E8",
    glow: "rgba(50,213,232,0.18)",
  },
};

interface ToastProps {
  notification: Notification;
  side?: "left" | "right";
  onRemove: (id: string) => void;
}

export default function Toast({ notification, side = "right", onRemove }: ToastProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const colors = colorMap[notification.type];
  const duration = notification.duration ?? 0;

  const dismissTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const remainingRef = useRef<number>(duration);
  const startedAtRef = useRef<number>(Date.now());
  const isExitingRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const triggerExit = useCallback(() => {
    if (isExitingRef.current) return;
    isExitingRef.current = true;
    clearTimers();
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      onRemove(notification.id);
    }, 300);
  }, [clearTimers, notification.id, onRemove]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => setIsVisible(true));
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (duration <= 0) return;

    remainingRef.current = duration;
    startedAtRef.current = Date.now();
    dismissTimerRef.current = window.setTimeout(triggerExit, duration);

    return () => {
      clearTimers();
    };
  }, [duration, triggerExit, clearTimers]);

  const handleMouseEnter = () => {
    if (duration <= 0 || isExitingRef.current) return;
    setIsPaused(true);
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    }
  };

  const handleMouseLeave = () => {
    if (duration <= 0 || isExitingRef.current) return;
    setIsPaused(false);
    startedAtRef.current = Date.now();
    dismissTimerRef.current = window.setTimeout(triggerExit, Math.max(200, remainingRef.current));
  };

  return (
    <div
      role={notification.type === "error" ? "alert" : "status"}
      aria-live={notification.type === "error" ? "assertive" : "polite"}
      data-side={side}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`toast-notification ${isVisible && !isExiting ? "toast-enter" : ""} ${isExiting ? "toast-exit" : ""}`}
      style={{
        width: 348,
        background: colors.bg,
        border: `1px solid ${colors.border}`,
        borderRadius: 14,
        padding: "12px 14px",
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        boxShadow: `0 10px 32px rgba(0,0,0,0.45), 0 0 1px rgba(255,255,255,0.08), 0 0 20px ${colors.glow}`,
        backdropFilter: "blur(20px) saturate(1.3)",
        cursor: "default",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Accent bar */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          background: colors.icon,
          borderRadius: "14px 0 0 14px",
        }}
      />

      {/* Icon */}
      <div style={{ color: colors.icon, marginTop: 1, flexShrink: 0 }}>
        {iconMap[notification.type]}
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {notification.title && (
          <p
            style={{
              color: colors.text,
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.35,
              margin: "0 0 2px 0",
              wordBreak: "break-word",
            }}
          >
            {notification.title}
          </p>
        )}
        <p
          style={{
            color: notification.title ? colors.subtext : colors.text,
            fontSize: 12,
            fontWeight: notification.title ? 400 : 500,
            lineHeight: 1.45,
            margin: 0,
            wordBreak: "break-word",
          }}
        >
          {notification.message}
        </p>
        {notification.description && (
          <p
            style={{
              color: colors.subtext,
              fontSize: 11,
              lineHeight: 1.4,
              margin: "3px 0 0 0",
              wordBreak: "break-word",
            }}
          >
            {notification.description}
          </p>
        )}
        {notification.action && (
          <button
            type="button"
            onClick={() => {
              notification.action?.onClick();
              triggerExit();
            }}
            style={{
              marginTop: 6,
              padding: "3px 8px",
              fontSize: 11,
              fontWeight: 600,
              color: colors.icon,
              background: "rgba(255,255,255,0.06)",
              border: `1px solid ${colors.border}`,
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            {notification.action.label}
          </button>
        )}
      </div>

      {/* Close button */}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={triggerExit}
        style={{
          color: "#8998AE",
          background: "none",
          border: "none",
          padding: 2,
          cursor: "pointer",
          flexShrink: 0,
          borderRadius: 4,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "color 0.15s",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.color = "#E8EEF8")}
        onMouseLeave={(e) => (e.currentTarget.style.color = "#8998AE")}
      >
        <X size={13} />
      </button>

      {/* Progress bar for auto-dismiss */}
      {duration > 0 && (
        <div
          className="toast-progress"
          style={{
            position: "absolute",
            bottom: 0,
            left: 3,
            right: 0,
            height: 2,
            background: `${colors.icon}35`,
            borderRadius: "0 0 0 14px",
            overflow: "hidden",
          }}
        >
          <div
            className="toast-progress-fill"
            style={{
              height: "100%",
              background: colors.icon,
              borderRadius: "0 0 0 14px",
              animation: `toast-progress-shrink ${duration}ms linear forwards`,
              animationPlayState: isPaused ? "paused" : "running",
            }}
          />
        </div>
      )}
    </div>
  );
}
