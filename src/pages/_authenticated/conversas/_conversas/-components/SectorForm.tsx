import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import Select from "@/components/general-components/Select";
import Input from "@/components/general-components/Input";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { cn } from "@/lib/utils";
import { NumField, errorMessage } from "../../../comercial/-shared/commercial";
import { CHAT_KEY, ChatMeta, ChatSettings, ContactAvatar, Distribution, Sector, SectorBotMode, SectorMember, chatApi } from "../../-shared/chat";
import { ChoiceCards, HoursFields } from "./HoursFields";

const COLORS = ["#149E5E", "#3E6F98", "#F0C419", "#E52127", "#7C3AED", "#0EA5E9", "#78716C"];
type Role = SectorMember["role"];
interface Draft {
  name: string; color: string; teamSeesAll: boolean; team: Record<number, Role>;
  hours: ChatSettings["horario"]; distribution: Distribution; maxPerAgent: number | null; announcePosition: boolean;
  waitGoalMin: number | null; replyGoalMin: number | null; botId: number | null; botMode: SectorBotMode; botOutOfHours: boolean;
}
const DISTRIBUTIONS: { id: Distribution; name: string; description: string; icon: string }[] = [
  { id: "manual", name: "Cada um pega", icon: "hand", description: "A conversa fica na fila até alguém assumir." },
  { id: "rodizio", name: "Rodízio", icon: "repeat", description: "Uma para cada pessoa disponível, na vez." },
  { id: "menos_ocupado", name: "Menos ocupado", icon: "scale", description: "Vai para quem está com menos conversas." },
];

/** Cadastro de um setor: nome, cor e a equipe (quem atende e quem é responsável). */
export default function SectorForm({ sector, meta, close }: { sector?: Sector; meta: ChatMeta; close: () => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: sector?.name ?? "",
    color: sector?.color ?? COLORS[0],
    teamSeesAll: sector?.teamSeesAll ?? false,
    team: Object.fromEntries((sector?.members ?? []).map((m) => [m.userId, m.role])),
    hours: sector?.hours ?? { ...meta.defaults.horario, enabled: false, mensagemFora: "" },
    distribution: sector?.distribution ?? "manual",
    maxPerAgent: sector?.maxPerAgent ?? null,
    announcePosition: sector?.announcePosition ?? false,
    waitGoalMin: sector?.waitGoalMin ?? null,
    replyGoalMin: sector?.replyGoalMin ?? null,
    botId: sector?.botId ?? null,
    botMode: sector?.botMode ?? "desligado",
    botOutOfHours: sector?.botOutOfHours ?? false,
  }));
  const setHours = (patch: Partial<ChatSettings["horario"]>) => setDraft((current) => ({ ...current, hours: { ...current.hours, ...patch } }));
  const bot = meta.bots.find((b) => b.id === draft.botId);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setRole = (userId: number, role: Role | null) => setDraft((current) => {
    const team = { ...current.team };
    if (role) team[userId] = role; else delete team[userId];
    return { ...current, team };
  });
  const members = Object.entries(draft.team).map(([userId, role]) => ({ userId: Number(userId), role }));
  const leads = members.filter((m) => m.role === "responsavel").length;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: draft.name.trim(), color: draft.color, teamSeesAll: draft.teamSeesAll, members,
        distribution: draft.distribution, maxPerAgent: draft.maxPerAgent, announcePosition: draft.announcePosition,
        waitGoalMin: draft.waitGoalMin, replyGoalMin: draft.replyGoalMin, botId: draft.botId, botOutOfHours: draft.botOutOfHours, hours: draft.hours.enabled ? draft.hours : null, botMode: draft.botId ? draft.botMode : "desligado" };
      return sector ? chatApi.patch<Sector>(`sectors/${sector.id}`, body) : chatApi.post<Sector>("sectors", body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [CHAT_KEY] });
      toast({ title: sector ? "Setor salvo" : "Setor criado", variant: "success" });
      close();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (draft.name.trim().length < 2) return setError("Dê um nome para o setor (ex.: Comercial).");
    if (draft.hours.enabled && !draft.hours.dias.length) return setError("Marque os dias em que o setor atende.");
    if (draft.botId && draft.botMode === "desligado") return setError("Escolha como o bot do setor trabalha (ou tire o bot).");
    setError(""); save.mutate();
  };

  return (
    <form onSubmit={submit}>
      <FormPageGrid aside={<>
        <section className="rounded-card border bg-card">
          <div className="flex flex-col gap-2.5 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Resumo</p>
            <SummaryRow label="Setor"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: draft.color }} />{draft.name.trim() || "—"}</span></SummaryRow>
            <SummaryRow label="Equipe">{members.length ? `${members.length} ${members.length === 1 ? "pessoa" : "pessoas"}` : "—"}</SummaryRow>
            <SummaryRow label="Responsáveis">{leads || "—"}</SummaryRow>
            <SummaryRow label="Conversa com alguém">{draft.teamSeesAll ? "Toda a equipe vê" : "Só ele e o responsável"}</SummaryRow>
            <SummaryRow label="Distribuição">{DISTRIBUTIONS.find((d) => d.id === draft.distribution)?.name}{draft.distribution !== "manual" && draft.maxPerAgent ? ` · até ${draft.maxPerAgent}` : ""}</SummaryRow>
            <SummaryRow label="Horário">{draft.hours.enabled ? `${draft.hours.inicio}–${draft.hours.fim}` : "O do número"}</SummaryRow>
            <SummaryRow label="Meta de espera">{draft.waitGoalMin ? `${draft.waitGoalMin} min` : "—"}</SummaryRow>
            <SummaryRow label="Bot">{bot ? `${bot.persona ?? bot.name} · ${draft.botMode === "atende" ? "atende" : "sugere"}` : "Sem bot"}</SummaryRow>
          </div>
        </section>
        {error && <p className="px-1 text-sm text-red-500">{error}</p>}
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : sector ? "Salvar" : "Criar setor"}</Button>
          <Button type="button" variant="outline" onClick={close}>Cancelar</Button>
        </div>
      </>}>

        <FormSection title="Identificação" description="O nome aparece no Transferir e em cima de cada conversa. A cor ajuda a reconhecer o setor na lista.">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <Label htmlFor="sectorName">Nome <span>*</span></Label>
              <Input id="sectorName" name="sectorName" value={draft.name} maxLength={60} onValueChange={(_, value) => set("name", String(value))} className="mt-1" placeholder="Ex.: Comercial" />
            </div>
            <div>
              <Label>Cor</Label>
              <div className="mt-1 flex h-10 items-center gap-1.5">
                {COLORS.map((color) => (
                  <button key={color} type="button" aria-label={`Cor ${color}`} onClick={() => set("color", color)}
                    className={cn("h-6 w-6 cursor-pointer rounded-full", draft.color === color && "ring-2 ring-offset-2 ring-offset-card")} style={{ background: color, ["--tw-ring-color" as string]: color }} />
                ))}
              </div>
            </div>
          </div>
        </FormSection>

        <FormSection title="Equipe" description="Quem está na equipe vê a fila do setor e pode assumir as conversas. O responsável vê tudo do setor, inclusive o que já está com alguém.">
          <div className="@container"><div className="grid gap-1.5 @xl:grid-cols-2">
            {meta.users.map((user) => {
              const role = draft.team[user.id];
              return (
                <div key={user.id} className={cn("flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors", role ? "border-primary/40 bg-primary/5" : "hover:bg-muted/60")}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <Checkbox checked={!!role} onCheckedChange={(on) => setRole(user.id, on ? "atende" : null)} />
                    <ContactAvatar name={user.name} url={user.imageUrl} size={26} />
                    <span className="truncate text-sm">{user.name}</span>
                  </label>
                  {role && (
                    <button type="button" onClick={() => setRole(user.id, role === "responsavel" ? "atende" : "responsavel")}
                      className={cn("shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors",
                        role === "responsavel" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80")}>
                      {role === "responsavel" ? "Responsável" : "Atende"}
                    </button>
                  )}
                </div>
              );
            })}
          </div></div>
          <p className="text-xs text-muted-foreground">Clique em “Atende” para tornar a pessoa responsável pelo setor.</p>
        </FormSection>

        <FormSection title="Privacidade" description="Por padrão, quando alguém assume uma conversa, ela some para o resto da equipe (fica só com ele e com o responsável).">
          <label className="flex cursor-pointer items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">Toda a equipe vê as conversas em atendimento</span>
              <span className="block text-xs text-muted-foreground">Bom para setores pequenos, em que todos acompanham tudo.</span>
            </span>
            <Switch checked={draft.teamSeesAll} onCheckedChange={(on) => set("teamSeesAll", on)} />
          </label>
        </FormSection>
        <FormSection title="Distribuição" description="Como as conversas da fila chegam na equipe. Só recebe quem está disponível e com o sistema aberto; quem fica ausente sai do rodízio.">
          <ChoiceCards columns={3} value={draft.distribution} onChange={(distribution) => set("distribution", distribution)} options={DISTRIBUTIONS} />
          {draft.distribution !== "manual" && (
            <div className="sm:max-w-xs">
              <Label className="text-xs">Máximo de conversas por pessoa</Label>
              <div className="mt-1 flex items-center gap-2">
                <NumField value={draft.maxPerAgent} digits={0} ariaLabel="Máximo de conversas por pessoa" placeholder="Sem limite" className="w-28"
                  onChange={(v) => set("maxPerAgent", v > 0 ? Math.min(100, Math.round(v)) : null)} onEmpty={() => set("maxPerAgent", null)} />
                <span className="text-xs text-muted-foreground">abertas ao mesmo tempo</span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">Chegou no limite, a conversa espera na fila até alguém liberar.</p>
            </div>
          )}
          <label className="flex cursor-pointer items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">Avisar a posição na fila</span>
              <span className="block text-xs text-muted-foreground">Quando ninguém pode atender na hora, o cliente recebe “Você é o 2º da fila de {draft.name.trim() || "Financeiro"}”.</span>
            </span>
            <Switch checked={draft.announcePosition} onCheckedChange={(on) => set("announcePosition", on)} />
          </label>
        </FormSection>

        <FormSection title="Horário do setor" description="Sem horário próprio, vale o horário do número. Fora do horário a conversa fica na fila e o cliente recebe a mensagem abaixo (uma vez).">
          <label className="flex items-center gap-3">
            <Switch checked={draft.hours.enabled} onCheckedChange={(enabled) => setHours({ enabled })} />
            <span className="text-sm">{draft.hours.enabled ? "O setor atende só no horário abaixo" : "Usa o horário do número"}</span>
          </label>
          {draft.hours.enabled && (
            <>
              <HoursFields value={draft.hours} onChange={setHours} />
              <div>
                <Label htmlFor="sectorOutOfHours">Mensagem fora do horário</Label>
                <Textarea id="sectorOutOfHours" value={draft.hours.mensagemFora} maxLength={1000} onChange={(event) => setHours({ mensagemFora: event.target.value })} className="mt-1 min-h-20"
                  placeholder={`O ${draft.name.trim() || "Financeiro"} atende de segunda a sexta, das 8 h às 17 h. Sua mensagem já está na fila.`} />
              </div>
            </>
          )}
        </FormSection>

        <FormSection title="Metas" description="Opcional. Conversa esperando mais que a meta fica amarela na fila, e o responsável recebe um aviso (uma vez).">
          <div className="grid gap-4 sm:grid-cols-2">
            <GoalField label="Espera na fila" hint="Do momento em que entra na fila até alguém assumir." value={draft.waitGoalMin} onChange={(v) => set("waitGoalMin", v)} />
            <GoalField label="Primeira resposta" hint="Até a primeira mensagem de alguém da equipe." value={draft.replyGoalMin} onChange={(v) => set("replyGoalMin", v)} />
          </div>
        </FormSection>

        <FormSection title="Bot do setor" description="Depois que a conversa chega no setor (pela trilha ou transferida), este bot ajuda no lugar do bot do número.">
          <div className="sm:max-w-sm">
            <Label>Bot</Label>
            <div className="mt-1">
              <Select name="sectorBot" clearable placeholder="Sem bot (usa o do número)" state={draft.botId ? String(draft.botId) : ""}
                options={meta.bots.map((b) => ({ id: String(b.id), name: `${b.persona ?? b.name}${b.role ? ` · ${b.role}` : ""}` }))}
                onChange={(_, value) => setDraft((current) => ({ ...current, botId: value ? Number(value) : null, botMode: value ? (current.botMode === "desligado" ? "sugere" : current.botMode) : "desligado" }))} />
            </div>
          </div>
          {bot && (
            <>
              <ChoiceCards value={draft.botMode === "atende" ? "atende" : "sugere"} onChange={(botMode) => set("botMode", botMode)} options={[
                { id: "sugere", name: "Sugere resposta", icon: "pencil-line", tag: "recomendado", description: "O bot escreve um rascunho; a equipe decide se envia." },
                { id: "atende", name: "Atende", icon: "bot-message-square", description: "O bot responde sozinho e passa para a equipe o que precisar de uma pessoa." },
              ]} />
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-medium">{bot.persona ?? bot.name} atende fora do horário do setor</span>
                  <span className="block text-xs text-muted-foreground">No lugar da mensagem de fora do horário. Só nas conversas sem dono.</span>
                </span>
                <Switch checked={draft.botOutOfHours} onCheckedChange={(on) => set("botOutOfHours", on)} />
              </label>
            </>
          )}
        </FormSection>
      </FormPageGrid>
    </form>
  );
}

function GoalField({ label, hint, value, onChange }: { label: string; hint: string; value: number | null; onChange: (value: number | null) => void }) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <div className="mt-1 flex items-center gap-2">
        <NumField value={value} digits={0} ariaLabel={label} placeholder="Sem meta" className="w-28" onChange={(v) => onChange(v > 0 ? Math.min(1440, Math.round(v)) : null)} onEmpty={() => onChange(null)} />
        <span className="text-xs text-muted-foreground">minutos</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
