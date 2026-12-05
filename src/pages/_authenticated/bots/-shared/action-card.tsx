import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import SlideConfirm from "@/components/general-components/SlideConfirm";
import { errorMessage } from "../../comercial/-shared/commercial";
import { ACTIONS_KEY, PendingAction, STATUS_KEY, aiApi, dateTimeBr } from "./bots";

/** Depois que uma ação confirmada grava, as telas abertas buscam de novo (as consultas dos bots ficam de fora). */
const refreshScreens = (queryClient: ReturnType<typeof useQueryClient>) =>
  queryClient.invalidateQueries({ predicate: (query) => !String(query.queryKey[0] ?? "").startsWith("ai") });

const STATUS_STYLE: Record<PendingAction["status"], { label: string; className: string; icon: string }> = {
  pendente: { label: "Aguardando sua confirmação", className: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40", icon: "shield-alert" },
  confirmada: { label: "Confirmada", className: "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40", icon: "circle-check" },
  cancelada: { label: "Cancelada", className: "border-muted bg-muted/40", icon: "circle-x" },
  expirada: { label: "Expirou", className: "border-muted bg-muted/40", icon: "clock-alert" },
  falhou: { label: "Não foi feita", className: "border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40", icon: "triangle-alert" },
};

/**
 * Cartão de uma ação sensível preparada por um bot. Nada acontece até a
 * pessoa deslizar para confirmar: o modelo não tem como confirmar sozinho.
 */
export function ActionCard({ action, onDone }: { action: PendingAction; onDone?: () => void }) {
  const queryClient = useQueryClient();
  const { can } = useVerify();
  const [adjusting, setAdjusting] = useState(false);
  const [note, setNote] = useState("");
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [ACTIONS_KEY] });
    queryClient.invalidateQueries({ queryKey: [STATUS_KEY] });
    if (action.conversationId) queryClient.invalidateQueries({ queryKey: ["aiConversation", action.conversationId] });
    onDone?.();
  };
  const confirm = useMutation({
    mutationFn: () => aiApi.post<PendingAction & { message: string | null; link: string | null }>(`actions/${action.id}/confirm`),
    onSuccess: (data) => {
      refresh();
      if (data.status === "confirmada") refreshScreens(queryClient);
      if (data.status === "confirmada") toast({ title: "Feito", description: data.message ?? undefined, variant: "success" });
      else toast({ title: "A ação não foi feita", description: data.error ?? undefined, variant: "destructive" });
    },
    onError: (error) => { refresh(); toast({ title: "Não foi possível confirmar", description: errorMessage(error), variant: "destructive" }); },
  });
  const cancel = useMutation({
    mutationFn: () => aiApi.post<PendingAction>(`actions/${action.id}/cancel`),
    onSuccess: () => { refresh(); toast({ title: "Ação cancelada", variant: "success" }); },
    onError: (error) => toast({ title: "Não foi possível cancelar", description: errorMessage(error), variant: "destructive" }),
  });
  // "Ajustar": cancela esta e manda o ajuste na conversa; o bot refaz e prepara outro cartão
  const adjust = useMutation({
    mutationFn: () => aiApi.post<{ runId: number; conversationId: number }>(`actions/${action.id}/adjust`, { texto: note }),
    onSuccess: () => {
      setAdjusting(false);
      setNote("");
      refresh();
      queryClient.invalidateQueries({ queryKey: ["aiTeam"] });
      toast({ title: "Ajuste enviado", description: "O bot vai refazer e preparar um cartão novo.", variant: "success" });
    },
    onError: (error) => toast({ title: "Não foi possível pedir o ajuste", description: errorMessage(error), variant: "destructive" }),
  });
  const style = STATUS_STYLE[action.status];
  const pending = action.status === "pendente";

  return (
    <div className={`rounded-card border bg-card p-3 text-sm ${style.className}`}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon name={style.icon} className="h-4 w-4" />
        <span>{style.label}</span>
        <span className="ml-auto">{pending ? `vale até ${dateTimeBr(action.expiresAt)}` : dateTimeBr(action.createdAt)}</span>
      </div>
      <p className="mt-2 font-medium">{action.summary}</p>
      {action.details.length > 0 && (
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[auto_1fr]">
          {action.details.map((detail) => (
            <div key={detail.label} className="contents">
              <dt className="text-muted-foreground">{detail.label}</dt>
              <dd className="font-medium">{detail.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {action.status === "confirmada" && action.result?.message && (
        <p className="mt-2 text-xs">
          {action.result.message}{" "}
          {action.result.link && <Link to={action.result.link} className="font-medium text-primary underline underline-offset-2">Abrir</Link>}
        </p>
      )}
      {action.status === "falhou" && action.error && <p className="mt-2 text-xs text-destructive">{action.error}</p>}
      {pending && !adjusting && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <SlideConfirm label="Deslize para confirmar" pending={confirm.isPending} disabled={cancel.isPending} onConfirm={() => confirm.mutate()} className="max-w-xs flex-1" />
          {action.conversationId && <Button type="button" variant="outline" size="sm" disabled={confirm.isPending || cancel.isPending} onClick={() => setAdjusting(true)}><Icon name="pencil" className="mr-1 h-3.5 w-3.5" />Ajustar</Button>}
          <Button type="button" variant="ghost" size="sm" disabled={confirm.isPending || cancel.isPending} onClick={() => cancel.mutate()}>Cancelar</Button>
        </div>
      )}
      {pending && adjusting && (
        <div className="mt-3 grid gap-2">
          <Textarea autoFocus rows={3} value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} placeholder="O que mudar? Ex.: use o valor de R$ 1.200 e a data de sexta" aria-label="O que ajustar" />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={adjust.isPending} onClick={() => { setAdjusting(false); setNote(""); }}>Voltar</Button>
            <Button type="button" size="sm" disabled={!note.trim() || adjust.isPending} onClick={() => adjust.mutate()}>{adjust.isPending ? "Enviando…" : "Pedir o ajuste"}</Button>
          </div>
        </div>
      )}
      {pending && action.trustSuggest && can("update_bots") && action.botId && (
        <p className="mt-3 flex items-start gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          <Icon name="sparkles" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Você aprovou as últimas vezes sem mudar nada.{" "}
            <Link to="/bots/confianca" search={{ bot: action.botId, acao: action.tool }} className="font-medium underline underline-offset-2">Deixar o bot fazer isso sozinho, com limite?</Link>
          </span>
        </p>
      )}
    </div>
  );
}
