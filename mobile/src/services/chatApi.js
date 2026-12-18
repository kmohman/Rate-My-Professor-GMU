import { fetch } from "expo/fetch";
import { getApiBaseUrl } from "../config";

/**
 * Sends chat history to the Next.js /api/chat endpoint with the user's Clerk bearer token.
 * Streams text chunks when supported, and falls back to JSON responses for greetings or errors.
 */
export async function sendChatMessage({ messages, token, onChunk }) {
  const endpoint = `${getApiBaseUrl()}/api/chat`;
  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      messages: messages.map(({ role, content }) => ({ role, content })),
      stream: true,
    }),
  });

  const contentType = response.headers.get("content-type") || "";

  if (!response.ok) {
    let errorMessage = `Request failed (${response.status}).`;
    if (contentType.includes("application/json")) {
      const errBody = await response.json().catch(() => null);
      if (errBody?.error) errorMessage = errBody.error;
    } else {
      const errText = await response.text().catch(() => "");
      if (errText) errorMessage = errText;
    }
    throw new Error(errorMessage);
  }

  if (contentType.includes("application/json")) {
    const data = await response.json();
    const message = data?.message || data?.error || "No response received.";
    onChunk?.(message);
    return message;
  }

  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          fullText += chunk;
          onChunk?.(fullText);
        }
      }
    }

    const remaining = decoder.decode();
    if (remaining) {
      fullText += remaining;
      onChunk?.(fullText);
    }

    return fullText || "No response received.";
  }

  const text = await response.text();
  onChunk?.(text);
  return text;
}
