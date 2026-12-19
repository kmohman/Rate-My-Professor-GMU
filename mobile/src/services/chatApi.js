import { fetch as expoFetch } from "expo/fetch";
import { Platform } from "react-native";
import { getApiBaseUrl } from "../config";

async function parseApiResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || `Request failed (${response.status}).`);
    }
    return data;
  }

  const text = await response.text().catch(() => "");
  if (!response.ok) {
    throw new Error(text || `Request failed (${response.status}).`);
  }
  return { message: text };
}

function authHeaders(token, extra = {}) {
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Sends chat history to /api/chat for either "professor" or "course" mode.
 */
export async function sendChatMessage({ mode = "professor", courseId, messages, token }) {
  const endpoint = `${getApiBaseUrl()}/api/chat`;
  const response = await expoFetch(endpoint, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      mode,
      courseId: mode === "course" ? courseId : undefined,
      messages: messages.map(({ role, content }) => ({ role, content })),
      structured: true,
    }),
  });

  const data = await parseApiResponse(response);
  return {
    message: data?.message || data?.error || "No response received.",
    sources: Array.isArray(data?.sources) ? data.sources : [],
    followUps: Array.isArray(data?.followUps) ? data.followUps : [],
    insufficientData: Boolean(data?.insufficientData),
    responseType: data?.responseType || "text",
    professorRatings: Array.isArray(data?.professorRatings)
      ? data.professorRatings
      : [],
    professorData: data?.professorData || null,
    comparisonData: data?.comparisonData || null,
    recommendationsData: Array.isArray(data?.recommendationsData)
      ? data.recommendationsData
      : null,
  };
}

export async function fetchCourses(token) {
  const res = await expoFetch(`${getApiBaseUrl()}/api/courses`, {
    method: "GET",
    headers: authHeaders(token),
  });
  const data = await parseApiResponse(res);
  return Array.isArray(data?.courses) ? data.courses : [];
}

export async function createCourse(token, payload) {
  const res = await expoFetch(`${getApiBaseUrl()}/api/courses`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  const data = await parseApiResponse(res);
  return data?.course;
}

export async function updateCourse(token, courseId, payload) {
  const res = await expoFetch(`${getApiBaseUrl()}/api/courses/${courseId}`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  const data = await parseApiResponse(res);
  return data?.course;
}

export async function deleteCourse(token, courseId) {
  const res = await expoFetch(`${getApiBaseUrl()}/api/courses/${courseId}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return parseApiResponse(res);
}

/**
 * Uploads one or more PDF assets (from expo-document-picker) using React Native FormData.
 */
export async function uploadCoursePdfs(token, courseId, assets, replaceDocumentId = "") {
  const formData = new FormData();

  for (const asset of assets) {
    if (Platform.OS === "web" && asset.file) {
      formData.append("files", asset.file, asset.name || "document.pdf");
    } else {
      formData.append("files", {
        uri: asset.uri,
        name: asset.name || "document.pdf",
        type: asset.mimeType || "application/pdf",
      });
    }
  }

  if (replaceDocumentId) {
    formData.append("replaceDocumentId", replaceDocumentId);
  }

  // Use React Native's built-in fetch for multipart file uri uploads on iOS/Android
  const res = await fetch(`${getApiBaseUrl()}/api/courses/${courseId}/documents`, {
    method: "POST",
    headers: authHeaders(token),
    body: formData,
  });

  return parseApiResponse(res);
}

export async function deleteCourseDocument(token, courseId, documentId) {
  const res = await expoFetch(
    `${getApiBaseUrl()}/api/courses/${courseId}/documents/${documentId}`,
    {
      method: "DELETE",
      headers: authHeaders(token),
    }
  );
  return parseApiResponse(res);
}

export async function updateCourseDashboard(token, courseId, payload) {
  const res = await expoFetch(
    `${getApiBaseUrl()}/api/courses/${courseId}/dashboard`,
    {
      method: "PATCH",
      headers: authHeaders(token, { "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    }
  );
  return parseApiResponse(res);
}

export async function fetchCourseIcs(token, courseId) {
  const res = await expoFetch(
    `${getApiBaseUrl()}/api/courses/${courseId}/calendar.ics`,
    {
      method: "GET",
      headers: authHeaders(token),
    }
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(text || `Failed to export calendar (${res.status}).`);
  }
  return text;
}
