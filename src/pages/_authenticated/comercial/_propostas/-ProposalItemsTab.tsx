import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input as ShadInput } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { NumField, Tip, decimal, money, newUid, percent } from "../-shared/commercial";
import { CalcLine, DraftItem, DraftSection, ITEM_LABEL, KIND_ITEMS, ItemType, ProposalCalc, ProposalDraft, ProposalOptions, RentPeriod, isBlankItem } from "../-shared/proposals";
import { ItemOption, STOCK_KEYS, stockApi } from "../../suprimentos/-shared/stock";

/** Item alugável do estoque, com os valores de aluguel do cadastro. */
type RentItem = ItemOption & { rent?: { dia: number | null; semana: number | null; mes: number | null } };
const RENT_PERIODS: Array<{ id: RentPeriod; name: string }> = [{ id: "dia", name: "Dia" }, { id: "semana", name: "Semana" }, { id: "mes", name: "Mês" }];
const PERIOD_WORD: Record<RentPeriod, [string, string]> = { dia: ["dia", "dias"], semana: ["semana", "semanas"], mes: ["mês", "meses"] };

interface Props {
  draft: ProposalDraft;
  setSections: (updater: (sections: DraftSection[]) => DraftSection[]) => void;
  calc?: ProposalCalc;
  options: ProposalOptions;
  readOnly: boolean;
  canSeeCosts: boolean;
}

const newItem = (type: ItemType): DraftItem => ({
  uid: newUid(), type, description: "", unit: null, quantity: 1, professionalId: null, night: false, travel: false, weekend: false,
  workDays: null, weekendDays: null, hoursPerDay: null, overtimeHours: 0, courseId: null,
  extra: type === "treinamento" ? { students: null, workload: null, dates: "", location: "" } : type === "locacao_cliente" ? { period: "mes", periods: 1, rate: null } : null,
  ...(type === "locacao_cliente" ? { stockItemId: null } : {}),
  unitCost: 0, extraCost: 0, margin: null, finalValue: null, showInDocument: true,
});

/**
 * Célula de uma linha. O rótulo em cima do campo só aparece quando a área é
 * estreita; com espaço, a seção ganha um cabeçalho de colunas (como a planilha).
 * As larguras seguem o espaço real da área (container), não o da janela.
 */
const Cell = ({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) => (
  <div className={cn("min-w-0", className)}>
    <p className="@3xl:hidden text-xs text-muted-foreground mb-0.5">{label}</p>
    {children}
  </div>
);

const ADD_LABEL: Record<ItemType, string> = {
  mao_de_obra: "Adicionar profissional", locacao: "Adicionar locação de terceiros", material: "Adicionar material", treinamento: "Adicionar treinamento", avulso: "Adicionar item", locacao_cliente: "Adicionar equipamento nosso para alugar",
};

/**
 * Passo 3: como na planilha — uma linha por item. O valor sugerido aparece
 * dentro do campo "Valor final"; só se digita quando se quer outro valor.
 * O ajuste fino (dias próprios da linha, horas extras, local e datas do
 * treinamento) fica recolhido em cada linha.
 */
export default function ProposalItemsTab({ draft, setSections, calc, options, readOnly, canSeeCosts }: Props) {
  const allowed = KIND_ITEMS[draft.kind] ?? KIND_ITEMS.servico;
  const [pickedKind, setNewKind] = useState<ItemType>("avulso");
  const newKind: ItemType = allowed.includes(pickedKind) ? pickedKind : "avulso";
  // seção com itens pede confirmação antes de sair
  const [removing, setRemoving] = useState<DraftSection | null>(null);
  // itens alugáveis do estoque, só quando a proposta tem locação a cliente
  const hasRent = draft.sections.some((section) => section.kind === "locacao_cliente" || section.items.some((item) => item.type === "locacao_cliente"));
  const { data: rentItems = [] } = useQuery({
    queryKey: [STOCK_KEYS.itemOptions, "alugavel"],
    // item que só sai com operador nosso é serviço: não aparece para alugar
    queryFn: async () => (await stockApi.get<RentItem[]>("items/options", { flag: "alugavel" })).filter((option) => option.rentMode !== "com_operador"),
    enabled: hasRent, retry: false, staleTime: 30_000,
  });
  const removeSection = (uid: string) => setSections((list) => list.filter((x) => x.uid !== uid));
  const updateSection = (uid: string, patch: Partial<DraftSection>) => setSections((list) => list.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  const updateItem = (sectionUid: string, itemUid: string, patch: Partial<DraftItem>) =>
    setSections((list) => list.map((s) => (s.uid === sectionUid ? { ...s, items: s.items.map((i) => (i.uid === itemUid ? { ...i, ...patch } : i)) } : s)));
  const move = (index: number, delta: number) => setSections((list) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });

  return (
    // coluna presa à largura: nenhuma linha de dentro pode alargar a tela (senão aparece rolagem de lado)
    <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
      <ConfirmDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Remover a seção "${removing?.title ?? ""}"?`} description={`Os ${removing?.items.length ?? 0} item(ns) dela saem da proposta junto.`}
        onConfirm={() => { if (removing) removeSection(removing.uid); setRemoving(null); }} />
      {draft.sections.length === 0 && <p className="rounded-card border bg-card p-4 text-sm text-muted-foreground">Nenhuma seção. Adicione uma abaixo para começar a incluir itens.</p>}
      {draft.sections.map((section, s) => {
        const sectionCalc = calc?.sections[s];
        const labor = section.kind === "mao_de_obra", training = section.kind === "treinamento", rent = section.kind === "locacao_cliente";
        return (
          <section key={section.uid} className="rounded-card border bg-card overflow-hidden">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-3 pr-2 py-2 border-b bg-muted/50">
              <ShadInput value={section.title} maxLength={120} disabled={readOnly} aria-label="Título da seção"
                className="flex-1 min-w-[140px] h-8 border-transparent bg-transparent shadow-none font-semibold px-1 hover:border-input focus-visible:bg-background disabled:opacity-100"
                onChange={(event) => updateSection(section.uid, { title: event.target.value })} />
              {canSeeCosts && (
                <Tip text="Lucro que se quer ter nos itens desta seção. O valor sugerido de cada linha é o custo mais o imposto e esta margem. Mudar aqui muda só o sugerido; valores finais digitados não mudam.">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Margem de lucro
                    <NumField kind="percent" className="w-24" value={section.margin ?? 0} disabled={readOnly}
                      ariaLabel={`Margem de lucro de ${section.title}`} onChange={(margin) => updateSection(section.uid, { margin })} />
                  </label>
                </Tip>
              )}
              <Tip text="Total da seção"><p className="text-sm font-semibold tabular-nums ml-auto">{money(sectionCalc?.value)}</p></Tip>
              {!readOnly && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Opções da seção ${section.title}`}>
                      <Icon name="ellipsis" className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem className="gap-2" onSelect={() => updateSection(section.uid, { showInDocument: !section.showInDocument })}>
                      <Icon name={section.showInDocument ? "eye-off" : "eye"} className="w-3 h-3" /> {section.showInDocument ? "Ocultar no documento do cliente" : "Mostrar no documento do cliente"}
                    </DropdownMenuItem>
                    <DropdownMenuItem className="gap-2" disabled={s === 0} onSelect={() => move(s, -1)}><Icon name="arrow-up" className="w-3 h-3" /> Subir a seção</DropdownMenuItem>
                    <DropdownMenuItem className="gap-2" disabled={s === draft.sections.length - 1} onSelect={() => move(s, 1)}><Icon name="arrow-down" className="w-3 h-3" /> Descer a seção</DropdownMenuItem>
                    {section.kind !== "avulso" && (
                      <DropdownMenuItem className="gap-2" onSelect={() => updateSection(section.uid, { items: [...section.items, newItem("avulso")] })}><Icon name="plus" className="w-3 h-3" /> Adicionar item avulso</DropdownMenuItem>
                    )}
                    <DropdownMenuItem className="gap-2 text-destructive"
                      onSelect={() => { if (section.items.length) setRemoving(section); else removeSection(section.uid); }}>
                      <Icon name="trash-2" className="w-3 h-3" /> Remover a seção
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </header>
            {!section.showInDocument && <p className="px-4 py-1.5 text-xs border-b text-muted-foreground">Esta seção não aparece no documento do cliente (o valor dela continua no total).</p>}

            {section.items.length > 0 && (
              <div className="hidden @3xl:flex items-center gap-2 px-3 py-1.5 border-b text-xs font-medium text-muted-foreground">
                <div className="flex-1">{labor ? "Profissional" : training ? "Curso" : rent ? "Equipamento alugável" : "Descrição"}</div>
                {!labor && !training && !rent && <div className="w-14">Un.</div>}
                <div className="w-16">{training ? "Turmas" : "Qtd."}</div>
                {labor && <div className="w-[104px]">Adicionais</div>}
                {training && <div className="w-16">Alunos</div>}
                {rent && draft.kind !== "locacao" && <><div className="w-28">Período</div><div className="w-24">Períodos</div></>}
                {rent && <div className="w-28">R$ por {PERIOD_WORD[(draft.rental?.period ?? section.items.find((i) => i.extra?.period)?.extra?.period ?? "mes") as RentPeriod][0]}</div>}
                {!labor && !training && !rent && <><div className="w-28">R$ unitário</div><div className="w-28">{section.kind === "material" ? "Frete" : "Taxas"}</div></>}
                {canSeeCosts && <div className="w-24 text-right">Custo</div>}
                <div className="w-32">Valor final</div>
                <div className="w-[68px]" />
              </div>
            )}

            <div className="divide-y">
              {section.items.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum item nesta seção.</p>}
              {section.items.map((item, i) => (
                // o cálculo não recebe as linhas em branco: a posição conta só as preenchidas
                <ItemRow key={item.uid} item={item} line={isBlankItem(item) ? undefined : sectionCalc?.lines[section.items.slice(0, i).filter((x) => !isBlankItem(x)).length]} draft={draft} options={options} rentItems={rentItems} readOnly={readOnly} canSeeCosts={canSeeCosts}
                  update={(patch) => updateItem(section.uid, item.uid, patch)}
                  remove={() => updateSection(section.uid, { items: section.items.filter((x) => x.uid !== item.uid) })} />
              ))}
            </div>

            {!readOnly && (
              <footer className="px-3 py-2 border-t flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Button type="button" variant="ghost" size="sm" className="text-primary" onClick={() => updateSection(section.uid, { items: [...section.items, newItem(section.kind)] })}>
                  <Icon name="plus" className="w-4 h-4 mr-1" /> {ADD_LABEL[section.kind]}
                </Button>
                {labor && section.items.length > 0 && <FlagsLegend />}
              </footer>
            )}
          </section>
        );
      })}

      {!readOnly && (
        <div className="flex flex-col @md:flex-row @md:flex-wrap @md:items-center gap-2 text-sm">
          <span className="text-muted-foreground">Outra seção:</span>
          <div className="@md:w-56">
            <Select name="newKind" state={newKind} modal={false} options={allowed.map((id) => ({ id, name: ITEM_LABEL[id] }))}
              onChange={(_, value) => setNewKind(String(value) as ItemType)} />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setSections((list) => [...list, {
            uid: newUid(), title: ITEM_LABEL[newKind], kind: newKind, margin: options.defaults.margins?.[newKind] ?? 0, showInDocument: true, items: [],
          }])}>
            <Icon name="plus" className="w-4 h-4 mr-1" /> Adicionar seção
          </Button>
          {/* atalho: aluguel de equipamento nosso entra na seção dele (cria se não houver) */}
          {allowed.includes("locacao_cliente") && <Button type="button" variant="outline" size="sm" onClick={() => setSections((list) => {
            const target = list.find((section) => section.kind === "locacao_cliente");
            if (target) return list.map((section) => (section.uid === target.uid ? { ...section, items: [...section.items, newItem("locacao_cliente")] } : section));
            return [...list, { uid: newUid(), title: ITEM_LABEL.locacao_cliente, kind: "locacao_cliente", margin: options.defaults.margins?.locacao_cliente ?? 0, showInDocument: true, items: [newItem("locacao_cliente")] }];
          })} className="h-auto min-h-8 whitespace-normal text-left">
            <Icon name="handshake" className="w-4 h-4 mr-1 shrink-0" /> Adicionar equipamento nosso para alugar
          </Button>}
        </div>
      )}
    </div>
  );
}

interface RowProps {
  item: DraftItem; line?: CalcLine; draft: ProposalDraft; options: ProposalOptions; rentItems: RentItem[]; readOnly: boolean; canSeeCosts: boolean;
  update: (patch: Partial<DraftItem>) => void; remove: () => void;
}

/** Os três adicionais da planilha: noturno, viagem e fim de semana/feriado. */
const FLAGS = [["night", "moon", "Noturno"], ["travel", "plane", "Viagem"], ["weekend", "star", "Fim de semana ou feriado"]] as const;

/** Legenda pequena dos adicionais, no rodapé da seção de mão de obra. */
const FlagsLegend = () => (
  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground" aria-label="Legenda dos adicionais">
    <span>Adicionais:</span>
    {FLAGS.map(([key, icon, label]) => (
      <span key={key} className="inline-flex items-center gap-1"><Icon name={icon} className="w-3 h-3" /> {label}</span>
    ))}
    <span className="inline-flex items-center gap-1"><Icon name="sliders-horizontal" className="w-3 h-3" /> Dias próprios e horas extras</span>
  </p>
);

function ItemRow({ item, line, draft, options, rentItems, readOnly, canSeeCosts, update, remove }: RowProps) {
  const labor = item.type === "mao_de_obra", training = item.type === "treinamento", rent = item.type === "locacao_cliente";
  // na proposta de locação o período vem dos termos (vale para todas as linhas); a linha antiga guardava o próprio
  const period: RentPeriod = draft.rental?.period ?? item.extra?.period ?? "mes";
  const periods = draft.rental?.periods ?? item.extra?.periods ?? 1;
  const rentItem = rentItems.find((option) => option.id === item.stockItemId);
  const rental = line?.rental ?? null;
  /** Valor do período sugerido pelo cadastro do item. */
  const suggestedRate = (option: RentItem | undefined, value: RentPeriod) => option?.rent?.[value] ?? null;
  const adjusted = labor
    ? item.workDays !== null || item.weekendDays !== null || item.overtimeHours > 0
    : training ? Boolean(item.extra?.dates || item.extra?.location || item.unitCost) : false;
  const [open, setOpen] = useState(false);
  const typed = item.finalValue !== null && item.finalValue !== undefined;
  const diff = typed && line && line.suggested > 0 ? item.finalValue! / line.suggested - 1 : null;

  return (
    <div className="px-3 py-2">
      <div className="flex flex-col @3xl:flex-row @3xl:items-center gap-2">
        {labor && (
          <Cell label="Profissional" className="@3xl:flex-1">
            <Select name={`pro-${item.uid}`} searchable state={item.professionalId ? String(item.professionalId) : ""} disabled={readOnly} modal={false} placeholder="Selecione o profissional"
              options={options.professionals.map((p) => ({ id: p.id, name: canSeeCosts && p.hourCost ? `${p.name} · ${money(p.hourCost)}/h` : p.name }))}
              onChange={(_, value) => { const pro = options.professionals.find((p) => String(p.id) === String(value)); update({ professionalId: Number(value) || null, description: pro?.name ?? "" }); }} />
          </Cell>
        )}
        {training && (
          <Cell label="Curso" className="@3xl:flex-1">
            <Select name={`course-${item.uid}`} searchable state={item.courseId ? String(item.courseId) : ""} disabled={readOnly} modal={false} clearable placeholder="Selecione o curso"
              options={options.courses.map((c) => ({ id: c.id, name: c.name }))}
              onChange={(_, value) => {
                const picked = options.courses.find((c) => String(c.id) === String(value));
                update({ courseId: picked?.id ?? null, description: picked?.name ?? item.description, extra: { ...item.extra, workload: picked?.hoursDuration ?? item.extra?.workload ?? null } });
              }} />
          </Cell>
        )}
        {rent && (
          <Cell label="Equipamento alugável" className="@3xl:flex-1">
            <Select name={`rent-${item.uid}`} searchable state={item.stockItemId ? String(item.stockItemId) : ""} disabled={readOnly} modal={false} clearable placeholder="Selecione o item do estoque"
              options={[...rentItems.map((option) => ({ id: option.id, name: option.name })), ...(item.stockItemId && !rentItem ? [{ id: item.stockItemId, name: item.description || "Item do estoque" }] : [])]}
              onChange={(_, value) => {
                const picked = rentItems.find((option) => String(option.id) === String(value));
                update({
                  stockItemId: picked?.id ?? null, description: picked?.label ?? (value ? item.description : ""), unit: picked?.unit ?? item.unit,
                  // o valor do período sai da base de cálculo da locação; digitar aqui é exceção
                  extra: { ...item.extra, period: (picked?.minRentPeriod && period === "dia" ? picked.minRentPeriod : period) as RentPeriod, periods, rate: picked?.rentPriceMode === "manual" ? suggestedRate(picked, period) : null },
                });
              }} />
          </Cell>
        )}
        {!labor && !training && !rent && (
          <Cell label="Descrição" className="@3xl:flex-1">
            <ShadInput value={item.description} maxLength={300} disabled={readOnly} aria-label="Descrição do item"
              placeholder={item.type === "locacao" ? "Ex.: Andaime tubular" : item.type === "material" ? "Ex.: Tinta epóxi" : "Ex.: Mobilização"}
              onChange={(event) => update({ description: event.target.value })} />
          </Cell>
        )}

        <div className="grid grid-cols-2 @md:grid-cols-4 @3xl:contents gap-2">
          {!labor && !training && !rent && (
            <Cell label="Unidade" className="@3xl:w-14">
              <ShadInput value={item.unit ?? ""} maxLength={30} disabled={readOnly} aria-label="Unidade" placeholder="un" onChange={(event) => update({ unit: event.target.value || null })} />
            </Cell>
          )}
          <Cell label={training ? "Turmas" : "Quantidade"} className="@3xl:w-16">
            <NumField digits={labor || training ? 0 : 2} value={item.quantity} disabled={readOnly} ariaLabel={training ? "Quantidade de turmas" : "Quantidade"} onChange={(quantity) => update({ quantity })} />
          </Cell>
          {labor && (
            <Cell label="Adicionais" className="@3xl:w-[104px]">
              <div className="flex gap-1">
                {FLAGS.map(([key, icon, label]) => (
                  <Tip key={key} text={label}>
                    <button type="button" disabled={readOnly} aria-pressed={item[key]} aria-label={label}
                      onClick={() => {
                        update({ [key]: !item[key] });
                        // fim de semana/feriado precisa dos dias: abre os ajustes da linha para informar
                        if (key === "weekend" && !item.weekend && !(item.weekendDays ?? draft.weekendDays)) setOpen(true);
                      }}
                      className={cn("h-9 w-8 rounded-md border flex items-center justify-center disabled:cursor-not-allowed", item[key] ? "bg-primary text-inverse-foreground border-primary" : "text-muted-foreground hover:bg-muted")}>
                      <Icon name={icon} className="w-4 h-4" />
                    </button>
                  </Tip>
                ))}
              </div>
            </Cell>
          )}
          {training && (
            <Cell label="Alunos" className="@3xl:w-16">
              <NumField digits={0} value={item.extra?.students} disabled={readOnly} ariaLabel="Total de alunos"
                onChange={(students) => update({ extra: { ...item.extra, students } })} onEmpty={() => update({ extra: { ...item.extra, students: null } })} />
            </Cell>
          )}
          {rent && draft.kind !== "locacao" && <>
            <Cell label="Período" className="@3xl:w-28">
              <Select name={`period-${item.uid}`} state={period} disabled={readOnly} modal={false} options={RENT_PERIODS}
                onChange={(_, value) => {
                  const next = (String(value || "mes")) as RentPeriod;
                  update({ extra: { ...item.extra, period: next, closed: next === "mes" ? item.extra?.closed : false, rate: rentItem?.rentPriceMode === "manual" ? suggestedRate(rentItem, next) : item.extra?.rate ?? null } });
                }} />
            </Cell>
            <Cell label="Períodos" className="@3xl:w-24">
              <div className="flex gap-1">
                <NumField className="flex-1" digits={0} value={item.extra?.periods ?? 1} disabled={readOnly} ariaLabel="Quantidade de períodos"
                  onChange={(periods) => update({ extra: { ...item.extra, periods } })} onEmpty={() => update({ extra: { ...item.extra, periods: 1 } })} />
                {period === "mes" && (
                  <Tip text={item.extra?.closed ? "Período fechado: com o desconto do prazo da base" : "Marcar como período fechado (desconto do prazo)"}>
                    <button type="button" disabled={readOnly} aria-pressed={Boolean(item.extra?.closed)} aria-label="Período fechado"
                      onClick={() => update({ extra: { ...item.extra, closed: !item.extra?.closed } })}
                      className={cn("h-9 w-8 shrink-0 rounded-md border flex items-center justify-center disabled:cursor-not-allowed", item.extra?.closed ? "bg-primary text-inverse-foreground border-primary" : "text-muted-foreground hover:bg-muted")}>
                      <Icon name="lock" className="w-4 h-4" />
                    </button>
                  </Tip>
                )}
              </div>
            </Cell>
          </>}
          {rent && <>
            <Cell label={`R$ por ${PERIOD_WORD[period][0]}`} className="@3xl:w-28">
              <NumField kind="money" value={item.extra?.rate} disabled={readOnly} ariaLabel="Valor do período (opcional)"
                placeholder={rental && "periodValue" in rental && !item.extra?.rate ? decimal(rental.periodValue) : "pela base"}
                onChange={(rate) => update({ extra: { ...item.extra, rate } })} onEmpty={() => update({ extra: { ...item.extra, rate: null } })} />
            </Cell>
          </>}
          {!labor && !training && !rent && <>
            <Cell label="R$ unitário" className="@3xl:w-28">
              <NumField kind="money" value={item.unitCost} disabled={readOnly} ariaLabel="Custo unitário" onChange={(unitCost) => update({ unitCost })} onEmpty={() => update({ unitCost: 0 })} />
            </Cell>
            <Cell label={item.type === "material" ? "Frete" : "Outras taxas"} className="@3xl:w-28">
              <NumField kind="money" value={item.extraCost} disabled={readOnly} ariaLabel="Taxas ou frete" onChange={(extraCost) => update({ extraCost })} onEmpty={() => update({ extraCost: 0 })} />
            </Cell>
          </>}
          {canSeeCosts && (
            <Cell label="Custo" className="@3xl:w-24 @3xl:text-right">
              <p className="text-sm tabular-nums leading-9">{money(line?.cost)}</p>
            </Cell>
          )}
          <Cell label="Valor final" className="@3xl:w-32">
            <NumField kind="money" value={item.finalValue} disabled={readOnly} ariaLabel={`Valor final de ${item.description || "item"}`}
              placeholder={line ? decimal(line.suggested) : "sugerido"} onChange={(finalValue) => update({ finalValue })} onEmpty={() => update({ finalValue: null })} />
          </Cell>
        </div>

        <div className="flex gap-1 @3xl:w-[68px] justify-end">
          {(labor || training) && (
            <Tip text={labor ? "Dias próprios e horas extras" : "Datas, local e custo"}>
              <Button type="button" variant={adjusted && !open ? "outline" : "ghost"} size="sm" className="h-9 w-8 p-0" aria-expanded={open}
                aria-label={open ? "Fechar os ajustes da linha" : "Ajustes da linha"} onClick={() => setOpen(!open)}>
                <Icon name={open ? "chevron-up" : "sliders-horizontal"} className="w-4 h-4" />
              </Button>
            </Tip>
          )}
          {!readOnly && (
            <Button type="button" variant="ghost" size="sm" className="h-9 w-8 p-0" aria-label={`Remover ${item.description || "item"}`} onClick={remove}>
              <Icon name="trash-2" className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Uma linha de contexto: de onde veio o número e o que mudou em relação ao sugerido */}
      <p className="mt-1 text-xs text-muted-foreground">
        {labor && (!item.professionalId ? "Selecione o profissional" : line?.hours ? `${decimal(line.hours, 0)} h por profissional` : "Informe o prazo em dias úteis no passo Proposta")}
        {labor && item.overtimeHours > 0 && ` + ${decimal(item.overtimeHours, 1)} h extras`}
        {labor && item.weekend && !(item.weekendDays ?? draft.weekendDays) && <span className="text-amber-700 dark:text-amber-300"> · informe os dias de fim de semana/feriado nos ajustes da linha</span>}
        {labor && canSeeCosts && line?.hourCost ? ` · custo hora ${money(line.hourCost)}` : ""}
        {training && (!item.courseId ? "Escolha o curso para usar a tabela in-company" : line?.listPrice != null ? `Tabela in-company: ${money(line.listPrice)}` : "Curso sem tabela in-company: digite o valor final")}
        {rent && (!item.stockItemId ? "Escolha o item alugável do estoque" : <RentNote item={item} line={line} period={period} periods={periods} canSeeCosts={canSeeCosts} />)}
        {!labor && !training && !rent && !typed && (line ? "Valor final: usando o sugerido" : "Descreva o item e informe o valor unitário")}
        {typed && line && <span className={cn("tabular-nums", diff !== null && diff < 0 && "text-amber-700 dark:text-amber-300")}>
          {labor || training || rent ? " · " : ""}sugerido {money(line.suggested)}{diff !== null && ` (${diff >= 0 ? "+" : "−"}${percent(Math.abs(diff), 1)})`}
        </span>}
        {typed && !readOnly && <> · <button type="button" className="underline" onClick={() => update({ finalValue: null })}>usar o sugerido</button></>}
        {canSeeCosts && line?.margin != null && <span className={cn("tabular-nums", line.margin < 0 && "text-destructive font-medium")}> · margem {percent(line.margin, 1)}</span>}
      </p>

      {open && labor && (
        <div className="mt-2 rounded-md bg-muted/40 p-3 grid @md:grid-cols-3 gap-3">
          <div><p className="text-xs text-muted-foreground mb-0.5">Dias úteis só desta linha</p>
            <NumField digits={0} value={item.workDays} disabled={readOnly} ariaLabel="Dias úteis desta linha" placeholder={`${draft.workDays || 0} (o da proposta)`}
              onChange={(workDays) => update({ workDays })} onEmpty={() => update({ workDays: null })} /></div>
          <div><p className="text-xs text-muted-foreground mb-0.5">Dias de fim de semana/feriado</p>
            <NumField digits={0} value={item.weekendDays} disabled={readOnly || !item.weekend} ariaLabel="Dias de FDS/feriado desta linha" placeholder={!item.weekend ? "marque a estrela" : draft.weekendDays ? `${draft.weekendDays} (o da proposta)` : "0"}
              onChange={(weekendDays) => update({ weekendDays })} onEmpty={() => update({ weekendDays: null })} /></div>
          <div><p className="text-xs text-muted-foreground mb-0.5">Horas extras por profissional</p>
            <NumField digits={1} suffix="h" value={item.overtimeHours || null} disabled={readOnly} ariaLabel="Horas extras por profissional desta linha" placeholder="0"
              onChange={(overtimeHours) => update({ overtimeHours })} onEmpty={() => update({ overtimeHours: 0 })} /></div>
        </div>
      )}
      {open && training && (
        <div className="mt-2 rounded-md bg-muted/40 p-3 grid @md:grid-cols-2 @3xl:grid-cols-4 gap-3">
          <div className="@3xl:col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Descrição no documento</p>
            <ShadInput value={item.description} maxLength={300} disabled={readOnly} aria-label="Descrição do treinamento" onChange={(event) => update({ description: event.target.value })} /></div>
          <div><p className="text-xs text-muted-foreground mb-0.5">Carga horária</p>
            <NumField digits={0} suffix="h" value={item.extra?.workload} disabled={readOnly} ariaLabel="Carga horária"
              onChange={(workload) => update({ extra: { ...item.extra, workload } })} onEmpty={() => update({ extra: { ...item.extra, workload: null } })} /></div>
          <div><p className="text-xs text-muted-foreground mb-0.5">Custo por turma (opcional)</p>
            <NumField kind="money" value={item.unitCost} disabled={readOnly} ariaLabel="Custo por turma" onChange={(unitCost) => update({ unitCost })} onEmpty={() => update({ unitCost: 0 })} /></div>
          <div className="@3xl:col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Datas previstas</p>
            <ShadInput value={item.extra?.dates ?? ""} maxLength={200} disabled={readOnly} aria-label="Datas previstas" placeholder="Ex.: 10 e 11/02" onChange={(event) => update({ extra: { ...item.extra, dates: event.target.value } })} /></div>
          <div className="@3xl:col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Local</p>
            <ShadInput value={item.extra?.location ?? ""} maxLength={200} disabled={readOnly} aria-label="Local" placeholder="Ex.: Planta do cliente" onChange={(event) => update({ extra: { ...item.extra, location: event.target.value } })} /></div>
        </div>
      )}
    </div>
  );
}

/** Linha de contexto da locação: de onde vem o valor do período, desconto, preparação e a checagem de mercado. */
function RentNote({ item, line, period, periods, canSeeCosts }: { item: DraftItem; line?: CalcLine; period: RentPeriod; periods: number; canSeeCosts: boolean }) {
  const words = `${decimal(item.quantity, 0)} × ${decimal(periods, 0)} ${PERIOD_WORD[period][periods === 1 ? 0 : 1]}`;
  const rental = line?.rental;
  if (item.extra?.rate) return <>{words} × {money(item.extra.rate)} (digitado){line?.listPrice != null ? ` = ${money(line.listPrice)}` : ""}</>;
  if (!rental) return <>{words} · valor pelo cadastro do item</>;
  if ("error" in rental) return <span className="text-amber-700 dark:text-amber-300">{words} · sem conta: {rental.error} (complete o cadastro do item ou digite o valor)</span>;
  return (
    <>
      {words}{item.extra?.closed ? ", fechado" : ""} · {money(rental.periodValue)} por período e peça
      {rental.discountRate > 0 && ` · desconto do prazo ${percent(rental.discountRate, 0)}`}
      {canSeeCosts && rental.perRentedMonth != null && <> · custo {money(rental.perRentedMonth)}/mês alugado + preparação {money(rental.handling)}</>}
      {canSeeCosts && rental.valueShare != null && (
        <span className={cn(rental.market !== "dentro" && "text-amber-700 dark:text-amber-300")}> · {percent(rental.valueShare, 1)} do bem ao mês{rental.market !== "dentro" ? ` (${rental.market} da faixa de mercado)` : ""}</span>
      )}
    </>
  );
}

/**
 * O que o cliente vê dos valores no documento, no link e no PDF. Ligado, some o valor de cada
 * item; o valor por seção é a opção do meio, só quando há mais de uma seção (ou já está em uso).
 */
export function ClientValuesToggle({ draft, setDraft, readOnly }: { draft: ProposalDraft; setDraft: (updater: (draft: ProposalDraft) => ProposalDraft) => void; readOnly: boolean }) {
  const setMode = (itemsMode: ProposalDraft["itemsMode"]) => setDraft((d) => ({ ...d, itemsMode }));
  const hidden = draft.itemsMode !== "detalhado", bySection = draft.itemsMode === "por_secao";
  return (
    <div className="rounded-card border bg-card p-3 grid gap-3">
      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <Switch checked={hidden} disabled={readOnly} aria-label="Mostrar ao cliente só o valor total" className="mt-0.5 shrink-0"
          onCheckedChange={(checked) => setMode(checked ? "global" : "detalhado")} />
        <span>
          <span className="font-medium">Mostrar ao cliente só o valor total</span>
          <span className="block text-xs text-muted-foreground">
            {bySection ? "O cliente vê o nome e o valor de cada seção e o total, sem a lista de itens."
              : hidden ? "O cliente vê a lista de itens e o total, sem quantidade nem valor de cada um."
                : "Hoje o cliente vê a quantidade e o valor de cada item."}
          </span>
        </span>
      </label>
      {hidden && (bySection || draft.sections.length > 1) && (
        <label className="flex items-start gap-2 text-sm cursor-pointer pl-6">
          <Switch checked={bySection} disabled={readOnly} aria-label="Mostrar também o valor de cada seção" className="mt-0.5 shrink-0"
            onCheckedChange={(checked) => setMode(checked ? "por_secao" : "global")} />
          <span>
            <span className="font-medium">Mostrar também o valor de cada seção</span>
            <span className="block text-xs text-muted-foreground">No lugar da lista de itens, entra uma linha por seção.</span>
          </span>
        </label>
      )}
    </div>
  );
}
