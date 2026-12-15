import { randomUUID } from "node:crypto";

// Direct messages (between connected people) and advisory session requests.
export function createCollabStore({ messages, sessions }) {
  const now = () => new Date().toISOString();
  const clone = (row) => (row ? { ...row } : null);
  return {
    // --- Messages ---
    async createMessage({ connectionId, fromUserId, toUserId, body }) {
      const row = { id: randomUUID(), connectionId, fromUserId, toUserId, body, createdAt: now(), readAt: null };
      messages.push(row);
      return clone(row);
    },
    async listMessages(connectionId, { limit = 100 } = {}) {
      return messages.filter((m) => m.connectionId === connectionId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .slice(-limit).map(clone);
    },
    async listMessagesForUser(userId) {
      return messages.filter((m) => m.fromUserId === userId || m.toUserId === userId).map(clone);
    },
    async markMessagesRead(connectionId, readerId) {
      const at = now();
      let count = 0;
      for (const m of messages) if (m.connectionId === connectionId && m.toUserId === readerId && !m.readAt) { m.readAt = at; count++; }
      return count;
    },

    // --- Sessions ---
    async createSession({ advisorId, requesterId, startsAt, durationMinutes, topic }) {
      const timestamp = now();
      const row = { id: randomUUID(), advisorId, requesterId, startsAt, durationMinutes, topic, status: "requested", responseNote: "", createdAt: timestamp, updatedAt: timestamp };
      sessions.push(row);
      return clone(row);
    },
    async findSession(id) { return clone(sessions.find((s) => s.id === id)); },
    async listSessionsForUser(userId) {
      return sessions.filter((s) => s.advisorId === userId || s.requesterId === userId)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(clone);
    },
    async listSessionsForAdvisor(advisorId) {
      return sessions.filter((s) => s.advisorId === advisorId).map(clone);
    },
    async updateSession(id, patch) {
      const row = sessions.find((s) => s.id === id);
      if (!row) return null;
      Object.assign(row, patch, { updatedAt: now() });
      return clone(row);
    },
  };
}
