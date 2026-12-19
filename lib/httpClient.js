/**
 * Safely parses a fetch Response as JSON, turning non-JSON gateway/timeout errors
 * (e.g. Vercel 504 plain-text responses) into readable Error messages.
 */
export async function parseApiJson(res) {
  const text = await res.text().catch(() => "");
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const snippet = text.replace(/\s+/g, " ").trim().slice(0, 140);
      const err = new Error(
        res.ok
          ? "Server returned a non-JSON response."
          : `Server error (${res.status}): ${snippet || "Request timed out or failed."}`
      );
      err.data = null;
      throw err;
    }
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status}).`);
    err.data = data;
    throw err;
  }

  return data || {};
}
