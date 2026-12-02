import { createServer, Server } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

export interface RelayOptions {
  port: number;
  token?: string;
  timeoutMs?: number;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

// Relays tool calls from the MCP client to the browser tab over a WebSocket
// that only listens on the loopback interface and requires a token.
export class Relay {
  readonly token: string;
  private readonly http: Server;
  private readonly wss: WebSocketServer;
  private tab: WebSocket | null = null;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly timeoutMs: number;

  constructor(private readonly opts: RelayOptions) {
    this.token = opts.token || randomBytes(18).toString('base64url');
    this.timeoutMs = opts.timeoutMs ?? 20000;
    this.http = createServer((_req, res) => {
      res.writeHead(404).end();
    });
    this.wss = new WebSocketServer({ noServer: true });
    this.http.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (!this.tokenOk(url.searchParams.get('token') || '')) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onTab(ws));
    });
  }

  private tokenOk(given: string): boolean {
    const a = Buffer.from(given);
    const b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private onTab(ws: WebSocket) {
    // The most recently connected tab is the one that gets driven.
    if (this.tab && this.tab !== ws) this.tab.close(4000, 'replaced');
    this.tab = ws;
    ws.on('message', (data) => {
      let msg: any;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error || 'The tab reported an error'));
    });
    ws.on('close', () => {
      if (this.tab === ws) this.tab = null;
    });
  }

  get connected(): boolean {
    return this.tab?.readyState === WebSocket.OPEN;
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.http.once('error', reject);
      // Loopback only: nothing on the network can reach the relay.
      this.http.listen(this.opts.port, '127.0.0.1', () => {
        const addr = this.http.address();
        resolve(typeof addr === 'object' && addr ? addr.port : this.opts.port);
      });
    });
  }

  close() {
    this.wss.close();
    this.http.close();
  }

  call(tool: string, args: unknown): Promise<unknown> {
    if (!this.connected) {
      return Promise.reject(
        new Error(
          'No FossFLOW tab is connected. Call connection_info and open the URL it returns.'
        )
      );
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('The FossFLOW tab did not answer in time.'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.tab!.send(JSON.stringify({ id, tool, args }));
    });
  }
}
