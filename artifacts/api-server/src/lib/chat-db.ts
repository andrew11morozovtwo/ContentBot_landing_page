import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../data");
const LOG_FILE = path.join(DATA_DIR, "chat_sessions.jsonl");

export interface LogEntry {
  sessionId: string;
  timestamp: string;
  role: "user" | "assistant";
  text: string;
  event?: "reset" | "message" | "handoff_sent";
  handoffFingerprint?: string;
}

function appendLog(entry: LogEntry): boolean {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n", "utf-8");
    return true;
  } catch {
    return false;
  }
}

export function logMessage(entry: LogEntry): void {
  // Conversation logging is non-critical — never crash the app on a write failure.
  appendLog(entry);
}

export function logReset(sessionId: string): void {
  logMessage({ sessionId, timestamp: new Date().toISOString(), role: "assistant", text: "", event: "reset" });
}

export function logHandoffSent(sessionId: string, handoffFingerprint: string): boolean {
  return appendLog({
    sessionId,
    timestamp: new Date().toISOString(),
    role: "assistant",
    text: "",
    event: "handoff_sent",
    handoffFingerprint,
  });
}

export function getSentHandoffFingerprint(sessionId: string): string | undefined {
  try {
    if (!fs.existsSync(LOG_FILE)) return undefined;
    const entries = fs.readFileSync(LOG_FILE, "utf-8").trim().split("\n");
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const line = entries[index];
      if (!line) continue;
      const entry = JSON.parse(line) as LogEntry;
      if (entry.sessionId !== sessionId) continue;
      if (entry.event === "reset") return undefined;
      if (entry.event === "handoff_sent") return entry.handoffFingerprint;
    }
  } catch {
    // A missing or malformed log must not mark an unconfirmed handoff as sent.
  }
  return undefined;
}
