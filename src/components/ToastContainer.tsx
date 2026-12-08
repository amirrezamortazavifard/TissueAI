import { useNotification } from "../contexts/NotificationContext";
import { useInterfaceSettings } from "../hooks/useInterfaceSettings";
import Toast from "./Toast";

export default function ToastContainer() {
  const { notifications, removeNotification } = useNotification();
  const notificationPosition = useInterfaceSettings((s) => s.notificationPosition);

  if (notifications.length === 0) return null;

  const isTop = notificationPosition.startsWith("top");
  const isLeft = notificationPosition.endsWith("left");

  return (
    <div
      className="toast-container"
      style={{
        position: "fixed",
        top: isTop ? 56 : undefined,
        bottom: isTop ? undefined : 38,
        left: isLeft ? 20 : undefined,
        right: isLeft ? undefined : 20,
        zIndex: 9999,
        display: "flex",
        flexDirection: isTop ? "column" : "column-reverse",
        gap: 10,
        pointerEvents: "none",
      }}
    >
      {notifications.map((notif) => (
        <div key={notif.id} style={{ pointerEvents: "auto" }}>
          <Toast
            notification={notif}
            side={isLeft ? "left" : "right"}
            onRemove={removeNotification}
          />
        </div>
      ))}
    </div>
  );
}
