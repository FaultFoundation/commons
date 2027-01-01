import { DurableObject } from "cloudflare:workers";

// D1 remains the queue. Send a wake-up only, never a ticket or credentials.
export class OutboxSignal extends DurableObject {
  async fetch(request) {
    if (request.method === "POST") {
      await this.notify();
      return new Response(null, { status: 204 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    await this.notify();
    return new Response(null, { status: 101, webSocket: client });
  }

  async notify() {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return; // reconnect always drains the backlog
    // Recover a lost notification or a job claimed just before a disconnect.
    if (await this.ctx.storage.getAlarm() === null) {
      await this.ctx.storage.setAlarm(Date.now() + 65_000);
    }
    for (const socket of sockets) socket.send("ready");
  }

  async alarm() {
    const pending = await this.env.DB.prepare(
      "SELECT 1 FROM bot_outbox WHERE status IN ('pending', 'claimed') LIMIT 1"
    ).first();
    if (pending) await this.notify();
  }

  webSocketMessage(socket) { socket.close(1008, "Receive only"); }
  webSocketClose(socket) { socket.close(); }
  webSocketError(socket) { socket.close(1011); }
}
