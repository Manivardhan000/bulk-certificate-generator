// CSV reader that handles quoted values, escaped quotes, and newlines inside quotes.
function parseRecords(text) {
  const records = [];
  let record = [];
  let value = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      record.push(value.trim());
      value = "";
    } else if (char === "\n") {
      record.push(value.trim());
      records.push(record);
      record = [];
      value = "";
    } else if (char !== "\r") {
      value += char;
    }
  }

  if (value.trim() || record.length) {
    record.push(value.trim());
    records.push(record);
  }

  return records.filter((row) => row.some((cell) => cell));
}

const NAME_HEADERS = ["name", "full name", "participant", "participant name", "recipient", "student name"];
const EMAIL_HEADERS = ["email", "email address", "e-mail", "e-mail address", "mail"];

function findColumn(headers, candidates) {
  return headers.findIndex((header) => candidates.includes(header));
}

export function parseRecipientsCsv(text) {
  const records = parseRecords(text);
  if (records.length < 2) throw new Error("The CSV must contain a header and at least one participant.");

  const headers = records[0].map((header) => header.toLowerCase());
  const nameIndex = findColumn(headers, NAME_HEADERS);
  const emailIndex = findColumn(headers, EMAIL_HEADERS);

  if (nameIndex < 0 || emailIndex < 0) {
    throw new Error('CSV headers must include "name" and "email" columns.');
  }

  const recipients = records.slice(1).map((cells) => ({
    name: (cells[nameIndex] || "").trim(),
    email: (cells[emailIndex] || "").trim()
  })).filter((recipient) => recipient.name || recipient.email);

  if (!recipients.length) throw new Error("No participant rows were found in the CSV.");
  return recipients;
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function downloadSampleCsv() {
  const rows = [
    ["name", "email"],
    ["Aarav Sharma", "aarav@example.com"],
    ["Diya Reddy", "diya@example.com"]
  ];
  const content = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "participants-template.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
