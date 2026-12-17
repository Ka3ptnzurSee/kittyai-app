// Web-tauglicher Ersatz fuer expo-secure-store.
//
// expo-secure-store gibt es nur auf iOS/Android; im Web-Export (Expo Web) fehlt es und
// der Aufruf wirft — dadurch blieb /kittyai/web/app/ leer (gemessen 17.12.2026).
// Auf Web liegt der Wert in localStorage (gleiche Origin, klar); native bleibt es beim
// Keychain/Keystore. Nur die hier genutzten drei Funktionen + die eine Konstante.
import { Platform } from "react-native";
import * as Native from "expo-secure-store";

export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: string =
  (Native as unknown as { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY?: string }).AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY ??
  "afterFirstUnlockThisDeviceOnly";

const istWeb = Platform.OS === "web";
const PREFIX = "kitty-secure:";

function webStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | null {
  try {
    const ls = (globalThis as unknown as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } }).localStorage;
    return ls || null;
  } catch {
    return null;
  }
}

export async function getItemAsync(key: string): Promise<string | null> {
  if (istWeb) return webStorage()?.getItem(PREFIX + key) ?? null;
  return Native.getItemAsync(key);
}

export async function setItemAsync(key: string, value: string, opts?: { keychainAccessible?: string }): Promise<void> {
  if (istWeb) {
    webStorage()?.setItem(PREFIX + key, value);
    return;
  }
  return Native.setItemAsync(key, value, opts as never);
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (istWeb) {
    webStorage()?.removeItem(PREFIX + key);
    return;
  }
  return Native.deleteItemAsync(key);
}
