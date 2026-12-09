import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import { cn } from "@/lib/utils";
import { errorMessage } from "../../../comercial/-shared/commercial";
import { CHAT_KEY, ConversationDetail, chatApi, contactName } from "../../-shared/chat";

interface Template { name: string; language: string; category: string; body: string; params: number; header: string | null; footer: string | null }

/** WhatsApp oficial: depois de 24 h sem o cliente escrever, só sai modelo aprovado pela Meta. */
export default function TemplateDialog({ conv, open, onOpenChange }: { conv: ConversationDetail; open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<Template | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const list = useQuery({ queryKey: [CHAT_KEY, "templates", conv.channel.id], enabled: open, staleTime: 5 * 60000, retry: false, queryFn: () => chatApi.get<{ templates: Template[] }>(`channels/${conv.channel.id}/templates`) });
  const first = (conv.contact.name || conv.contact.pushName || "").split(" ")[0];
  const pick = (t: Template) => { setPicked(t); setParams(Array.from({ length: t.params }, (_, i) => (i === 0 && first && !/^[+\d]/.test(first) ? first : ""))); };
  const send = useMutation({
    mutationFn: () => chatApi.post(`conversations/${conv.id}/template`, { name: picked!.name, language: picked!.language, params }),
    onSuccess: () => { toast({ title: "Modelo enviado", description: "Quando o cliente responder, a conversa volta a ser livre por 24 h.", variant: "success" }); queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }); close(false); },
    onError: (err) => toast({ title: "Não foi enviado", description: errorMessage(err), variant: "destructive" }),
  });
  const close = (value: boolean) => { onOpenChange(value); if (!value) { setPicked(null); setParams([]); } };
  const preview = picked ? picked.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n) => params[Number(n) - 1] || `{{${n}}}`) : "";
  const templates = list.data?.templates ?? [];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{picked ? picked.name.replace(/_/g, " ") : "Retomar com um modelo"}</DialogTitle>
          <DialogDescription>{picked ? `Para ${contactName(conv.contact)}` : "Passaram 24 h desde a última mensagem do cliente. O WhatsApp oficial só deixa mandar modelos aprovados pela Meta."}</DialogDescription>
        </DialogHeader>
        {!picked ? (
          <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto">
            {list.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Buscando os modelos…</p>}
            {list.error && <p className="text-sm text-destructive">{errorMessage(list.error)}</p>}
            {list.data && !templates.length && <p className="py-4 text-sm text-muted-foreground">Nenhum modelo aprovado neste número. Crie no Gerenciador do WhatsApp da Meta e espere a aprovação.</p>}
            {templates.map((t) => (
              <button key={`${t.name}-${t.language}`} type="button" onClick={() => pick(t)} className="cursor-pointer rounded-lg border p-2.5 text-left hover:bg-muted/60">
                <span className="flex items-center gap-2 text-sm font-medium">{t.name.replace(/_/g, " ")}<span className="ml-auto text-[10px] font-normal uppercase text-muted-foreground">{t.language}</span></span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{t.body}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {params.map((value, i) => (
              <div key={i}>
                <Label className="text-xs" htmlFor={`tpl${i}`}>Variável {`{{${i + 1}}}`}</Label>
                <Input id={`tpl${i}`} name={`tpl${i}`} value={value} maxLength={200} className="mt-1" onValueChange={(_, v) => setParams((cur) => cur.map((p, j) => (j === i ? String(v) : p)))} />
              </div>
            ))}
            <div className="chat-wallpaper rounded-xl border p-3">
              <div className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary-soft px-3 py-1.5 text-[13px] leading-snug shadow-xs">
                {picked.header && <b className="block">{picked.header}</b>}{preview}{picked.footer && <span className="mt-1 block text-[11px] text-muted-foreground">{picked.footer}</span>}
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setPicked(null)}><Icon name="arrow-left" className="mr-1.5 h-4 w-4" />Modelos</Button>
              <Button type="button" className={cn("flex-1")} disabled={send.isPending || params.some((p) => !p.trim())} onClick={() => send.mutate()}>{send.isPending ? "Enviando..." : "Enviar modelo"}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
