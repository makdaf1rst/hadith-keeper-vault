import { Capacitor } from "@capacitor/core";
import type { AnyRouter } from "@tanstack/react-router";

const ENABLED_KEY = "jami-daily-hadith-enabled";
const TIME_KEY = "jami-daily-hadith-time";
const FIRST_ID = 20_000;
// iOS keeps 30 one-shot notifications queued (it has no repeating notification with changing text);
// Android keeps one repeating generic reminder in the first slot.
const COUNT = 30;

type DailyHadith = { n: number; en: string; bn: string };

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
  await LocalNotifications.cancel({
    notifications: Array.from({ length: COUNT }, (_, index) => ({ id: FIRST_ID + index })),
  });
}

async function scheduleGeneric(time: string) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const [hour, minute] = time.split(":").map(Number);
  const bn = localStorage.getItem("jami-content-language") === "bn";
  await cancelScheduled();
  await LocalNotifications.schedule({
    notifications: [
      {
        id: FIRST_ID,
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

async function scheduleHadithPerDay(time: string) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const entries = (await fetch("/daily-hadith.json").then((response) =>
    response.json(),
  )) as DailyHadith[];
  if (entries.length !== 366) throw new Error("Daily hadith data is unavailable");
  await cancelScheduled();
  const [hour, minute] = time.split(":").map(Number);
  const language = localStorage.getItem("jami-content-language") === "bn" ? "bn" : "en";
  const first = new Date();
  first.setHours(hour || 0, minute || 0, 0, 0);
  if (first.getTime() <= Date.now()) first.setDate(first.getDate() + 1);
  const notifications = Array.from({ length: COUNT }, (_, index) => {
    const at = new Date(first);
    at.setDate(first.getDate() + index);
    const start = new Date(at.getFullYear(), 0, 0);
    const day = Math.floor((at.getTime() - start.getTime()) / 86_400_000);
    const entry = entries[(day - 1) % entries.length]!;
    return {
      id: FIRST_ID + index,
      title: language === "bn" ? `হাদিস ${entry.n}` : `Hadith ${entry.n}`,
      body: entry[language],
      schedule: { at, allowWhileIdle: true },
      extra: { hadithNumber: entry.n },
    };
  });
  await LocalNotifications.schedule({ notifications });
}

function schedule(time: string) {
  return Capacitor.getPlatform() === "ios" ? scheduleHadithPerDay(time) : scheduleGeneric(time);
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
    const number = Number(notification.extra?.hadithNumber);
    if (Number.isSafeInteger(number) && number > 0) {
      router.history.push(`/hadith/${number}`);
      return;
    }
    const path = typeof notification.extra?.path === "string" ? notification.extra.path : "/";
    router.history.push(path);
  });
  const settings = dailyNotificationSettings();
  if (settings.enabled) await schedule(settings.time).catch(() => undefined);
}
