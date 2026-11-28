declare global {
  interface Window {
    BeloAndroid?: {
      notifyRoutine?: (routineId: string, title: string, body: string) => void;
    };
  }
}

export function dispatchRoutineNotification(
  routineId: string,
  title: string,
  body: string
): boolean {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.BeloAndroid?.notifyRoutine === "function"
    ) {
      window.BeloAndroid.notifyRoutine(routineId, title, body);
      return true;
    }

    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        new Notification(title, { body, tag: `routine-${routineId}` });
        return true;
      }
      if (Notification.permission === "default") {
        void Notification.requestPermission().then((perm) => {
          if (perm === "granted") {
            new Notification(title, { body, tag: `routine-${routineId}` });
          }
        });
      }
    }
  } catch {
    // Notification delivery is best-effort and never blocks in-app approval
  }
  return false;
}
