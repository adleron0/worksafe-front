import { useEffect, useRef, useState } from "react";
import { aiApi } from "../-shared/bots";

/**
 * Tempo real do escritório (SSE /ai/stream): o bot começou, deu um passo,
 * terminou; ação criada, decidida ou feita sozinha; colega mudou de sala.
 * O texto do passo só vem para quem fez o pedido. Se o fluxo cair, a tela
 * continua pelo polling (mais frequente enquanto estiver sem tempo real).
 */

export type AiLiveEvent =
  | { type: "run"; botId: number; runId: number; phase: "started" | "step" | "finished"; mine: boolean; tool: string | null; colleague?: string | null; label?: string | null; status?: string | null }
  | { type: "action"; botId: number | null; id: number | null; phase: "created" | "decided" | "auto"; decision: "confirmed" | "cancelled" | "failed" | null; summary: string | null }
  | { type: "presence"; userId: number };

const streamUrl = (ticket: string) => `${String(import.meta.env.VITE_BASE_URL ?? "").replace(/\/+$/, "")}/ai/stream?ticket=${ticket}`;

export function useAiLive(enabled: boolean, onEvent: (event: AiLiveEvent) => void) {
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | null = null;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let wait = 3000;

    const connect = async () => {
      if (stopped) return;
      try {
        const { ticket } = await aiApi.post<{ ticket: string }>("stream/ticket");
        if (stopped) return;
        source = new EventSource(streamUrl(ticket));
        source.addEventListener("ready", () => { wait = 3000; setLive(true); });
        source.addEventListener("ai", ((raw: MessageEvent) => {
          try { handler.current(JSON.parse(raw.data)); } catch { /* evento inválido */ }
        }) as EventListener);
        source.onerror = () => {
          // o ticket vale uma vez: fecha e pede outro
          source?.close();
          source = null;
          setLive(false);
          schedule();
        };
      } catch {
        setLive(false);
        schedule();
      }
    };
    const schedule = () => {
      if (stopped || retry) return;
      retry = setTimeout(() => { retry = null; void connect(); }, wait);
      wait = Math.min(wait * 2, 60000);
    };
    const onVisible = () => { if (document.visibilityState === "visible" && !source && !retry) void connect(); };

    void connect();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (retry) clearTimeout(retry);
      source?.close();
      setLive(false);
    };
  }, [enabled]);

  return live;
}
