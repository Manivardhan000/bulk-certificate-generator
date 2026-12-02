const envBase = import.meta.env.VITE_API_URL || "http://localhost:8000";
const DEFAULT_TIMEOUT_MS = 30000;

export function normalizeBase(value) {
  let candidate = (value ?? "").trim() || envBase;
  if (!/^https?:\/\//i.test(candidate)) candidate = `http://${candidate}`;
  return candidate.replace(/\/+$/, "");
}

function formatDetail(detail) {
  if (!detail) return null;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((entry) => {
      if (!entry || typeof entry !== "object") return String(entry);
      const field = Array.isArray(entry.loc) ? entry.loc.filter((part) => part !== "body").join(".") : "";
      return field ? `${field}: ${entry.msg}` : entry.msg;
    }).filter(Boolean);
    return parts.length ? parts.join("; ") : null;
  }
  return typeof detail === "object" ? JSON.stringify(detail) : String(detail);
}

async function request(base, path, options = {}) {
  const { timeout = DEFAULT_TIMEOUT_MS, ...init } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  let response;

  try {
    response = await fetch(`${normalizeBase(base)}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers
      }
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("The API request timed out. Check that the backend is running and try again.");
    }
    throw new Error("Cannot reach the API. Check that your FastAPI backend is running and the API URL is correct.");
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      message = formatDetail(data.detail) || formatDetail(data.message) || message;
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return response;
}

export async function checkHealth(base) {
  const response = await request(base, "/health", { timeout: 8000 });
  const data = await response.json();
  if (data.status !== "ok") {
    throw new Error("The API is reachable but its database is unavailable.");
  }
  return data;
}

export async function createJob(base, payload) {
  const response = await request(base, "/api/jobs", {
    method: "POST",
    body: JSON.stringify(payload),
    timeout: 60000
  });
  return response.json();
}

export async function getJob(base, jobId) {
  const response = await request(base, `/api/jobs/${encodeURIComponent(jobId)}`);
  return response.json();
}

export async function getJobCertificates(base, jobId) {
  const response = await request(base, `/api/jobs/${encodeURIComponent(jobId)}/certificates`);
  return response.json();
}

export async function fetchCertificateBlob(base, certificateId) {
  const response = await request(base, `/api/certificates/${encodeURIComponent(certificateId)}`, {
    timeout: 60000
  });
  return response.blob();
}
