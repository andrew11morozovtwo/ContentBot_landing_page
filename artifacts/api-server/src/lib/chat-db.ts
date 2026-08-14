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
  event?: "reset" | "message";
}

export function logMessage(entry: LogEntry): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n", "utf-8");
  } catch {
    // Non-critical — don't crash the app on logging failure
  }
}

export function logReset(sessionId: string): void {
  logMessage({ sessionId, timestamp: new Date().toISOString(), role: "assistant", text: "", event: "reset" });
}
