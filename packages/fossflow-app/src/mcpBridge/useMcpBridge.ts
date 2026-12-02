import { useEffect, useRef } from 'react';
import { runTool, OpError, ModelLike } from './ops';

const STORAGE_KEY = 'fossflow-mcp-connection';
const HISTORY_LIMIT = 50;

interface Connection {
  port: number;
  token: string;
}

// The relay URL and token come in once through the page URL
// (?mcpPort=...&mcpToken=...), are kept for this tab only and removed from the
// address bar. Without them the bridge stays off and nothing is opened.
const readConnection = (): Connection | null => {
  try {
    const params = new URLSearchParams(window.location.search);
    const port = params.get('mcpPort');
    const token = params.get('mcpToken');
    if (port && token) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ port: Number(port), token }));
      params.delete('mcpPort');
      params.delete('mcpToken');
      const qs = params.toString();
      window.history.replaceState(
        null,
        '',
        window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash
      );
    }
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const c = JSON.parse(stored);
    return c?.port && c?.token ? c : null;
  } catch {
    return null;
  }
};

interface Options {
  getModel: () => ModelLike;
  applyModel: (model: ModelLike) => void;
}

export const useMcpBridge = ({ getModel, applyModel }: Options) => {
  const getRef = useRef(getModel);
  const applyRef = useRef(applyModel);
  getRef.current = getModel;
  applyRef.current = applyModel;

  useEffect(() => {
    const conn = readConnection();
    if (!conn) return undefined;

    const undoStack: ModelLike[] = [];
    const redoStack: ModelLike[] = [];
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let delay = 1000;

    const handle = (tool: string, args: any): unknown => {
      if (tool === 'undo' || tool === 'redo') {
        const from = tool === 'undo' ? undoStack : redoStack;
        const to = tool === 'undo' ? redoStack : undoStack;
        const target = from.pop();
        if (!target) throw new OpError(`Nothing to ${tool}.`);
        to.push(getRef.current());
        applyRef.current(target);
        return { done: true, undoDepth: undoStack.length, redoDepth: redoStack.length };
      }
      const before = getRef.current();
      const out = runTool(before, tool, args);
      if (out.mutates) {
        undoStack.push(before);
        if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
        redoStack.length = 0;
        applyRef.current(out.model);
      }
      return out.result;
    };

    const connect = () => {
      if (stopped) return;
      ws = new WebSocket(
        `ws://127.0.0.1:${conn.port}/?token=${encodeURIComponent(conn.token)}`
      );
      ws.onopen = () => {
        delay = 1000;
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        try {
          const result = handle(msg.tool, msg.args);
          ws?.send(JSON.stringify({ id: msg.id, ok: true, result }));
        } catch (e: any) {
          ws?.send(
            JSON.stringify({
              id: msg.id,
              ok: false,
              error: e instanceof OpError ? e.message : `Unexpected error: ${e?.message || e}`
            })
          );
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
    };

    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, []);
};
