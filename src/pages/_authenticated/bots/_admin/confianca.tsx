import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Select from "@/components/general-components/Select";
import PageHeader from "@/components/general-components/PageHeader";
import Icon from "@/components/general-components/Icon";
import { errorMessage } from "../../comercial/-shared/commercial";
import { BotAvatar } from "../-shared/avatar";
import { aiApi } from "../-shared/bots";

// o valor da regra já está em reais (o brl dos bots converte de dólar)
const reais = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface TrustRule { id: number; botId: number; persona: string; avatar: string; tool: string; title: string; maxAmount: number | null; maxPerDay: number | null; usedToday: number; createdAt: string; blocked: boolean }
interface TrustOption { botId: number; persona: string; avatar: string; tools: Array<{ name: string; title: string }> }
interface Search { bot?: number; acao?: string }

export const Route = createFileRoute("/_authenticated/bots/_admin/confianca")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    bot: Number(search.bot) > 0 ? Number(search.bot) : undefined,
    acao: typeof search.acao === "string" && /^[a-z_0-9]{2,80}$/.test(search.acao) ? search.acao : undefined,
  }),
  component: TrustPage,
});

const TRUST_KEY = "aiTrust";
const intOrNull = (value: string) => (value.trim() === "" ? null : Math.floor(Number(value.replace(",", "."))));
const moneyOrNull = (value: string) => (value.trim() === "" ? null : Number(value.replace(/\./g, "").replace(",", ".")));

/**
 * Confiança gradual: deixar um bot fazer sozinho uma ação que hoje pede o
 * clique, dentro de limites. O que fala com cliente, mexe em dinheiro, publica
 * ou emite documento sempre pede a confirmação (nem aparece aqui).
 */
function TrustPage() {
  const { can } = useVerify();
  const enabled = can("update_bots");
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: [TRUST_KEY], enabled, queryFn: () => aiApi.get<TrustRule[]>("trust") });
  const options = useQuery({ queryKey: [TRUST_KEY, "options"], enabled, queryFn: () => aiApi.get<TrustOption[]>("trust/options") });
  const [botId, setBotId] = useState<string>(search.bot ? String(search.bot) : "");
  const [tool, setTool] = useState<string>(search.acao ?? "");
  const [perDay, setPerDay] = useState("5");
  const [amount, setAmount] = useState("");

  // veio da sugestão do cartão: já chega com o bot e a ação escolhidos
  useEffect(() => {
    if (search.bot) setBotId(String(search.bot));
    if (search.acao) setTool(search.acao);
  }, [search.bot, search.acao]);

  const bot = useMemo(() => options.data?.find((item) => String(item.botId) === botId), [options.data, botId]);
  const validTool = !!bot?.tools.some((item) => item.name === tool);

  const create = useMutation({
    mutationFn: () => aiApi.post("trust", { botId: Number(botId), tool, maxPerDay: intOrNull(perDay), maxAmount: moneyOrNull(amount) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [TRUST_KEY] });
      queryClient.invalidateQueries({ queryKey: ["aiActions"] });
      toast({ title: "Pronto", description: `${bot?.persona ?? "O bot"} passa a fazer isso sozinho, dentro do limite.`, variant: "success" });
      setTool("");
      setAmount("");
    },
    onError: (error) => toast({ title: "Não foi possível salvar", description: errorMessage(error), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => aiApi.delete(`trust/${id}`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [TRUST_KEY] }); toast({ title: "Desligado: volta a pedir sua confirmação", variant: "success" }); },
    onError: (error) => toast({ title: "Não foi possível desligar", description: errorMessage(error), variant: "destructive" }),
  });
  if (!enabled) return <p className="p-4 text-sm text-muted-foreground">Só quem configura os bots (permissão "update_bots") mexe na confiança.</p>;

  return (
    <div className="grid gap-4">
      <PageHeader className="mb-0" title="Confiança" description="Deixe um assistente fazer sozinho uma ação que hoje espera o seu clique, com limite por dia. Enviar para cliente, mexer em dinheiro, publicar e emitir nota sempre pedem confirmação." />

      <div className="rounded-card border bg-card p-4">
        <p className="text-sm font-semibold">Nova regra</p>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_1.4fr_9rem_10rem_auto] md:items-end">
          <div className="grid gap-1.5">
            <Label>Assistente</Label>
            <Select name="trustBot" options={(options.data ?? []).map((item) => ({ id: String(item.botId), name: item.persona }))} state={botId} onChange={(_, value) => { setBotId(String(value ?? "")); setTool(""); }} placeholder="Escolha" />
          </div>
          <div className="grid gap-1.5">
            <Label>Ação</Label>
            <Select name="trustTool" disabled={!bot} options={(bot?.tools ?? []).map((item) => ({ id: item.name, name: item.title }))} state={validTool ? tool : ""} onChange={(_, value) => setTool(String(value ?? ""))} placeholder={bot ? "Escolha a ação" : "Escolha o assistente antes"} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="trustPerDay">Até quantas por dia</Label>
            <Input id="trustPerDay" inputMode="numeric" value={perDay} onChange={(event) => setPerDay(event.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Sem limite" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="trustAmount">Valor máximo (R$)</Label>
            <Input id="trustAmount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, "").slice(0, 14))} placeholder="Opcional" />
          </div>
          <Button type="button" disabled={!validTool || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Salvando…" : "Deixar fazer sozinho"}</Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Com valor máximo, a ação que não informa valor continua pedindo a sua confirmação. Antes de cada uma, o sistema confere de novo as permissões de quem pediu.</p>
        {options.data && !options.data.length && <p className="mt-2 text-xs text-muted-foreground">Nenhum assistente tem ações que possam sair sozinhas.</p>}
      </div>

      <div className="rounded-card border bg-card">
        <p className="border-b px-4 py-3 text-sm font-semibold">Regras ligadas</p>
        {rules.isLoading && <p className="p-4 text-sm text-muted-foreground">Carregando…</p>}
        {rules.data && !rules.data.length && <p className="p-4 text-sm text-muted-foreground">Nenhuma ainda. Tudo o que é sensível espera o seu clique.</p>}
        <ul className="divide-y">
          {(rules.data ?? []).map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <BotAvatar look={rule.avatar} size={32} still />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{rule.persona} · {rule.title}</p>
                <p className="text-xs text-muted-foreground">
                  {rule.maxPerDay ? `até ${rule.maxPerDay} por dia (hoje: ${rule.usedToday})` : `sem limite por dia (hoje: ${rule.usedToday})`}
                  {rule.maxAmount !== null ? ` · até ${reais(rule.maxAmount)} por vez` : ""}
                </p>
                {rule.blocked && <p className="mt-0.5 flex items-center gap-1 text-xs text-destructive"><Icon name="triangle-alert" className="h-3 w-3" />Esta ação entrou na lista que sempre pede confirmação: a regra não vale mais.</p>}
              </div>
              <Button type="button" size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(rule.id)}>Desligar</Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
