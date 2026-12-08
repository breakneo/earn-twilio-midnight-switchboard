import fs from "node:fs";
import path from "node:path";
import type { SessionState } from "../../shared/types.js";

/**
 * 判断 callerId 是否为真实外部来电标识（如 E.164 手机号）。
 * 本地浏览器伴随台占位符或 web: 前缀不进入全局 callerIndex，防止不同网页访客串线污染。
 */
export function isExternalCallerId(callerId?: string | null): boolean {
  if (!callerId) return false;
  const trimmed = callerId.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower === "local-operator" ||
    lower === "station9-desk" ||
    lower === "station9-console" ||
    lower.startsWith("web:")
  ) {
    return false;
  }
  return true;
}

/**
 * 轻量级持久化会话存储：
 * 内存 Map + 原子写入本地 JSON 文件，零原生编译依赖，确保跨通电话记忆与回拨状态持久化。
 */
export class SessionStore {
  private readonly filePath: string | null;
  private readonly sessions = new Map<string, SessionState>();
  private readonly callerIndex = new Map<string, string>();

  constructor(filePath?: string | null) {
    this.filePath = filePath ? path.resolve(filePath) : null;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      return;
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as {
        sessions?: Record<string, SessionState>;
        callerIndex?: Record<string, string>;
      };
      if (parsed.sessions) {
        for (const [id, session] of Object.entries(parsed.sessions)) {
          this.sessions.set(id, session);
        }
      }
      if (parsed.callerIndex) {
        for (const [caller, sessionId] of Object.entries(parsed.callerIndex)) {
          if (isExternalCallerId(caller)) {
            this.callerIndex.set(caller, sessionId);
          }
        }
      }
    } catch {
      // 文件损坏或为空时从干净状态启动，避免阻塞服务
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const payload = JSON.stringify(
      {
        sessions: Object.fromEntries(this.sessions.entries()),
        callerIndex: Object.fromEntries(this.callerIndex.entries()),
      },
      null,
      2
    );
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, payload, "utf-8");
    fs.renameSync(tmpPath, this.filePath);
  }

  get(sessionId: string): SessionState | undefined {
    return this.sessions.get(sessionId);
  }

  getByCallerId(callerId: string): SessionState | undefined {
    if (!isExternalCallerId(callerId)) return undefined;
    const mappedId = this.callerIndex.get(callerId);
    if (!mappedId) return undefined;
    return this.sessions.get(mappedId);
  }

  save(session: SessionState): SessionState {
    session.updatedAt = new Date().toISOString();
    this.sessions.set(session.sessionId, session);
    if (isExternalCallerId(session.callerId)) {
      this.callerIndex.set(session.callerId, session.sessionId);
    }
    this.persistToDisk();
    return session;
  }

  delete(sessionId: string): boolean {
    const existing = this.sessions.get(sessionId);
    if (!existing) return false;
    this.sessions.delete(sessionId);
    if (existing.callerId && this.callerIndex.get(existing.callerId) === sessionId) {
      this.callerIndex.delete(existing.callerId);
    }
    this.persistToDisk();
    return true;
  }

  list(): SessionState[] {
    return Array.from(this.sessions.values());
  }
}
