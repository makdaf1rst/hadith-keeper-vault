import { Capacitor } from "@capacitor/core";
import type { AnyRouter } from "@tanstack/react-router";

const ENABLED_KEY = "jami-daily-hadith-enabled";
const TIME_KEY = "jami-daily-hadith-time";
const NOTIFICATION_ID = 20_000;

export function hasDailyNotifications() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("LocalNotifications");
}

export function dailyNotificationSettings() {
  if (typeof localStorage === "undefined") return { enabled: false, time: "08:00" };
  return {
    enabled: localStorage.getItem(ENABLED_KEY) === "1",
    time: localStorage.getItem(TIME_KEY) || "08:00",
  };
}

async function cancelScheduled() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  await LocalNotifications.cancel({ notifications: [{ id: NOTIFICATION_ID }] });
}

async function schedule(time: string) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const [hour, minute] = time.split(":").map(Number);
  const bn = localStorage.getItem("jami-content-language") === "bn";
  await cancelScheduled();
  await LocalNotifications.schedule({
    notifications: [
      {
        id: NOTIFICATION_ID,
        title: bn ? "আজকের পাঠ" : "Today’s reading",
        body: bn ? "আজকের জন্য কয়েকটি হাদিস" : "A few hadiths for today",
        schedule: {
          on: { hour: hour || 0, minute: minute || 0 },
          repeats: true,
          allowWhileIdle: true,
        },
        isExactNotification: false,
        extra: { path: "/" },
      },
    ],
  });
}

export async function setDailyNotifications(enabled: boolean, time: string) {
  if (!enabled) {
    localStorage.removeItem(ENABLED_KEY);
    localStorage.setItem(TIME_KEY, time);
    await cancelScheduled();
    return { ok: true };
  }
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const permission = await LocalNotifications.requestPermissions();
  if (permission.display !== "granted") return { ok: false };
  await schedule(time);
  localStorage.setItem(ENABLED_KEY, "1");
  localStorage.setItem(TIME_KEY, time);
  return { ok: true };
}

export async function initializeDailyNotifications(router: AnyRouter) {
  if (!hasDailyNotifications()) return;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  await LocalNotifications.addListener("localNotificationActionPerformed", ({ notification }) => {
    const path = typeof notification.extra?.path === "string" ? notification.extra.path : "/";
    router.history.push(path);
  });
  const settings = dailyNotificationSettings();
  if (settings.enabled) await schedule(settings.time).catch(() => undefined);
}
