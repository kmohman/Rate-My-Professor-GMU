import { Platform } from "react-native";

const rawApiUrl = (process.env.EXPO_PUBLIC_API_URL || "").trim().replace(/\/+$/, "");

/**
 * Resolves the Next.js backend base URL.
 * On Android emulators, "localhost" refers to the emulator itself, so 10.0.2.2 maps to the host machine.
 */
export function getApiBaseUrl() {
  if (!rawApiUrl) {
    return Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://localhost:3000";
  }

  if (Platform.OS === "android" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawApiUrl)) {
    return rawApiUrl.replace(/localhost|127\.0\.0\.1/i, "10.0.2.2");
  }

  return rawApiUrl;
}

export const CLERK_PUBLISHABLE_KEY = (
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY || ""
).trim();

export const HAS_VALID_CLERK_KEY =
  CLERK_PUBLISHABLE_KEY.startsWith("pk_") && !CLERK_PUBLISHABLE_KEY.includes("replace_me");
