import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Icon from "@/components/general-components/Icon";
import { errorMessage } from "../../comercial/-shared/commercial";
import { BotAvatar } from "../-shared/avatar";
import { Bot, Conversation, aiApi } from "../-shared/bots";

interface RouteResult { botId: number; key: string; persona: string; confidence: number; reason: string; via: string }
export interface SentOrder { botId: number; conversationId: number; runId: number }

const SUGGESTIONS = ["Resumo do meu dia", "Contas a pagar desta semana", "Turmas com vagas abertas", "Propostas paradas há mais de 7 dias", "Documentos de funcionários vencendo"];

/**
 * Barra de pedidos do escritório: escreve, o sistema mostra para quem vai
 * ("→ Lia") e deixa trocar antes de enviar. Vai para a mesma conversa contínua
 * do bot (a da janela rápida), marcada como vinda do Escritório.
 */
export function OrderBar({ bots, onSent, compact }: { bots: Bot[]; onSent: (order: SentOrder) => void; compact: boolean }) {
  const [text, setText] = useState("");
  const [routed, setRouted] = useState<RouteResult | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const asked = useRef("");

  // para quem vai: pergunta depois que a pessoa para de digitar
  useEffect(() => {
    const value = text.trim();
    if (value.length < 6) { setRouted(null); return; }
    const timer = setTimeout(() => {
      asked.current = value;
      aiApi.post<RouteResult>("route", { texto: value }).then((out) => { if (asked.current === value) setRouted(out); }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [text]);

  const target = bots.find((bot) => bot.id === (chosen ?? routed?.botId));

  const send = useMutation({
    mutationFn: async () => {
      const message = text.trim();
      const botId = chosen ?? routed?.botId ?? (await aiApi.post<RouteResult>("route", { texto: message })).botId;
      const list = await aiApi.get<Conversation[]>(`bots/${botId}/conversations`);
      const conversationId = list[0]?.id ?? (await aiApi.post<Conversation>(`bots/${botId}/conversations`)).id;
      const form = new FormData();
      form.append("text", message);
      form.append("page", JSON.stringify({ label: "Escritório", path: "/bots/escritorio" }));
      const { data } = await api.post<{ runId: number }>(`ai/conversations/${conversationId}/messages`, form);
      return { botId, conversationId, runId: data.runId };
    },
    onSuccess: (order) => {
      setText(""); setRouted(null); setChosen(null);
      onSent(order);
    },
    onError: (error) => toast({ title: "Não foi possível enviar", description: errorMessage(error), variant: "destructive" }),
  });

  const submit = () => { if (text.trim() && !send.isPending) send.mutate(); };

  return (
    <div className="pointer-events-auto rounded-xl border bg-background/95 p-2 shadow-lg backdrop-blur">
      {!text && !compact && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => setText(suggestion)} className="cursor-pointer rounded-full border bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              {suggestion}
            </button>
          ))}
        </div>
      )}
      <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Input value={text} maxLength={2000} onChange={(event) => { setText(event.target.value); if (!event.target.value) setChosen(null); }} placeholder="Peça algo à equipe…" aria-label="Pedido para a equipe" className="h-9 flex-1" />
        {(target || routed) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium hover:bg-muted" aria-label="Trocar para quem vai">
                <span className="text-muted-foreground">→</span>
                {target && <BotAvatar look={target.avatar} size={20} still />}
                <span className="max-sm:hidden">{target?.persona ?? routed?.persona}</span>
                <Icon name="chevron-down" className="h-3 w-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {bots.map((bot) => (
                <DropdownMenuItem key={bot.id} onSelect={() => setChosen(bot.id)} className="gap-2">
                  <BotAvatar look={bot.avatar} size={20} still /> {bot.persona} <span className="text-xs text-muted-foreground">{bot.role}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button type="submit" size="sm" className="h-9" disabled={!text.trim() || send.isPending} aria-label="Enviar pedido">
          {send.isPending ? <Icon name="loader-circle" className="h-4 w-4 animate-spin" /> : <Icon name="send" className="h-4 w-4" />}
        </Button>
      </form>
    </div>
  );
}

/** Balão que acompanha o bot na tela com a resposta (ou "trabalhando…"). */
export function ReplyBubble({ anchor, persona, text, working, onOpen, onClose }: { anchor: () => { x: number; y: number } | null; persona: string; text: string | null; working: boolean; onOpen: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const at = anchor();
      const el = box.current;
      if (!el) return;
      if (!at) { el.style.opacity = "0"; return; }
      const parent = el.parentElement?.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      const x = Math.max(8, Math.min((parent?.width ?? 800) - w - 8, at.x - w / 2));
      const y = Math.max(8, at.y - h - 12);
      el.style.opacity = "1";
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [anchor]);
  return (
    <div ref={box} className="absolute left-0 top-0 z-[5] w-[min(20rem,calc(100%-1rem))] rounded-xl border bg-background p-3 text-sm opacity-0 shadow-xl transition-opacity" role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-primary">{persona}</span>
        <button type="button" onClick={onClose} aria-label="Fechar resposta" className="ml-auto grid h-6 w-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted"><Icon name="x" className="h-3.5 w-3.5" /></button>
      </div>
      {working ? (
        <p className="mt-1 flex items-center gap-1.5 text-muted-foreground"><Icon name="loader-circle" className="h-3.5 w-3.5 animate-spin" />Trabalhando no seu pedido…</p>
      ) : (
        <p className="mt-1 line-clamp-6 whitespace-pre-wrap">{text || "Terminei. Abra a conversa para ver."}</p>
      )}
      <button type="button" onClick={onOpen} className="mt-2 cursor-pointer text-xs font-medium text-primary underline-offset-2 hover:underline">Abrir completa</button>
    </div>
  );
}
