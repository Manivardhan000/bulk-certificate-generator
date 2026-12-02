export function readStoredJobs() {
  try {
    return JSON.parse(localStorage.getItem("certify_recent_jobs") || "[]");
  } catch {
    return [];
  }
}

export function saveStoredJob(job) {
  const current = readStoredJobs().filter((item) => item.id !== job.id);
  const next = [job, ...current].slice(0, 30);
  localStorage.setItem("certify_recent_jobs", JSON.stringify(next));
  return next;
}

export function updateStoredJob(job) {
  const current = readStoredJobs();
  const next = current.map((item) => item.id === job.id ? { ...item, ...job } : item);
  localStorage.setItem("certify_recent_jobs", JSON.stringify(next));
  return next;
}

export function removeStoredJob(jobId) {
  const next = readStoredJobs().filter((item) => item.id !== jobId);
  localStorage.setItem("certify_recent_jobs", JSON.stringify(next));
  return next;
}

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  }).format(date);
}

export function statusLabel(value) {
  return String(value || "UNKNOWN").replaceAll("_", " ").toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
