import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import Input from "@/components/general-components/Input";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { cn } from "@/lib/utils";
import { errorMessage } from "../../../comercial/-shared/commercial";
import { CHAT_KEY, ChatMeta, ContactAvatar, Sector, SectorMember, chatApi } from "../../-shared/chat";

const COLORS = ["#149E5E", "#3E6F98", "#F0C419", "#E52127", "#7C3AED", "#0EA5E9", "#78716C"];
type Role = SectorMember["role"];
interface Draft { name: string; color: string; teamSeesAll: boolean; team: Record<number, Role> }

/** Cadastro de um setor: nome, cor e a equipe (quem atende e quem é responsável). */
export default function SectorForm({ sector, meta, close }: { sector?: Sector; meta: ChatMeta; close: () => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: sector?.name ?? "",
    color: sector?.color ?? COLORS[0],
    teamSeesAll: sector?.teamSeesAll ?? false,
    team: Object.fromEntries((sector?.members ?? []).map((m) => [m.userId, m.role])),
  }));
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
      const body = { name: draft.name.trim(), color: draft.color, teamSeesAll: draft.teamSeesAll, members };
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
      </FormPageGrid>
    </form>
  );
}
