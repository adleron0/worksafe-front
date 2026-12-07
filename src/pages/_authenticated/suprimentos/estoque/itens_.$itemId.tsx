import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import CalendarPicker from "@/components/general-components/Calendar";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import StatusBadge from "@/components/general-components/StatusBadge";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import ListCard from "@/components/general-components/ListCard";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { cn } from "@/lib/utils";
import { NumField, Tip, dateBr, errorMessage, money } from "../../comercial/-shared/commercial";
import { PURCHASE_STATUS_LABEL, PurchaseStatus } from "../-shared/purchases";
import {
  DueBadge, HOLDER_LABEL, ITEM_KINDS, ItemDetail, ItemKind, ItemPurchase, KIND_FLAGS, KardexRow, LOT_STATUS_LABEL, PERM_ADJUST, PERM_MOVE, Pill, RentalPreset, STOCK_ABILITY, STOCK_KEYS, TRACKING_LABEL, TRACKING_OPTIONS, Tracking, kindOf, qty, stockApi, toOptions, useStockOptions,
} from "../-shared/stock";
import { MovementDetailDialog, NewMovementDialog } from "../-shared/stock-movements";
import { ItemPriceQuotes } from "../-shared/price-quotes";
import { ItemRentalSection, RentalDraft, presetPatch, rentalDraftOf, rentalPayload } from "../-shared/item-rental";
import { RecordFilesPanel } from "../../arquivos/-shared/record-files";
import { DueStateBadge, EQUIP_KEYS, PrintLabelsDialog, UnitRow, UnitStatusBadge } from "../-shared/equipment";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ItemGallery, MAX_ITEM_PHOTOS, usePurchaseItem } from "../-shared/stock-photos";

export const Route = createFileRoute("/_authenticated/suprimentos/estoque/itens_/$itemId")({
  component: ItemPage,
  // criado=1: acabou de cadastrar, oferece "Dar entrada agora"
  // criado: acabou de cadastrar (oferece "Dar entrada"); tipo: já abre com o tipo escolhido (ex.: vindo de Equipamentos)
  // locacao: novo item alugável, vindo da base de cálculo ("1" ou a chave do modelo da pesquisa)
  validateSearch: (search: Record<string, unknown>): { criado?: "1"; tipo?: string; locacao?: string } => ({
    ...(search.criado === "1" || search.criado === 1 ? { criado: "1" as const } : {}),
    ...(typeof search.tipo === "string" && search.tipo ? { tipo: search.tipo } : {}),
    ...((typeof search.locacao === "string" && search.locacao) || search.locacao === 1 ? { locacao: String(search.locacao) } : {}),
  }),
});

type N = number | null;
interface Draft extends RentalDraft {
  name: string; code: string; categoryId: string; unit: string; description: string; manufacturer: string; model: string; notes: string;
  tracking: Tracking; returnable: boolean; minQuantity: N; reorderQuantity: N; purchaseUnit: string; purchaseFactor: N;
  requiresInspection: boolean; inspectionIntervalDays: N; inspectionBeforeUse: boolean;
  hasLife: boolean; lifeMonths: N; lifeFrom: string; warnDays: N;
  requiresCalibration: boolean; calibrationIntervalMonths: N;
  isPpe: boolean; caNumber: string; caExpiry: string; replaceEveryDays: N;
  rentable: boolean; rentDaily: N; rentWeekly: N; rentMonthly: N; replacementValue: N;
}
const draftOf = (item?: ItemDetail): Draft => ({
  name: item?.name ?? "", code: item?.code ?? "", categoryId: item?.categoryId ? String(item.categoryId) : "", unit: item?.unit ?? "un",
  description: item?.description ?? "", manufacturer: item?.manufacturer ?? "", model: item?.model ?? "", notes: item?.notes ?? "",
  tracking: item?.tracking ?? "quantidade", returnable: item?.returnable ?? false, minQuantity: item?.minQuantity ?? null, reorderQuantity: item?.reorderQuantity ?? null,
  purchaseUnit: item?.purchaseUnit ?? "", purchaseFactor: item?.purchaseFactor ?? null,
  requiresInspection: item?.requiresInspection ?? false, inspectionIntervalDays: item?.inspectionIntervalDays ?? null, inspectionBeforeUse: item?.inspectionBeforeUse ?? false,
  hasLife: item?.lifeMonths != null, lifeMonths: item?.lifeMonths ?? null, lifeFrom: item?.lifeFrom ?? "fabricacao", warnDays: item?.warnDays ?? 30,
  requiresCalibration: item?.requiresCalibration ?? false, calibrationIntervalMonths: item?.calibrationIntervalMonths ?? null,
  isPpe: item?.isPpe ?? false, caNumber: item?.caNumber ?? "", caExpiry: item?.caExpiry ?? "", replaceEveryDays: item?.replaceEveryDays ?? null,
  rentable: item?.rentable ?? false, rentDaily: item?.rentDaily ?? null, rentWeekly: item?.rentWeekly ?? null, rentMonthly: item?.rentMonthly ?? null, replacementValue: item?.replacementValue ?? null,
  ...rentalDraftOf(item),
});
const LIFE_FROM = [{ id: "fabricacao", name: "Da fabricação" }, { id: "primeiro_uso", name: "Do primeiro uso" }];

/** Aplica as marcas do tipo escolhido ao rascunho. */
function withKind(current: Draft, id: ItemKind): Draft {
  const values = KIND_FLAGS[id];
  return {
    ...current, tracking: values.tracking, returnable: values.returnable, isPpe: values.isPpe,
    requiresInspection: values.requiresInspection, inspectionIntervalDays: values.inspectionIntervalDays ?? current.inspectionIntervalDays,
    requiresCalibration: values.requiresCalibration, calibrationIntervalMonths: values.calibrationIntervalMonths ?? current.calibrationIntervalMonths,
  };
}

/** Ficha do item: cadastro enxuto pelo tipo (o resto em "Mais opções") (inspeção, vida útil, calibração, EPI, locação) e, depois de salvo, saldos, kardex e compras. */
function ItemPage() {
  const { itemId } = Route.useParams();
  const isNew = itemId === "novo";
  const { can } = useVerify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { criado, tipo, locacao } = Route.useSearch();
  const rentalNew = isNew && !!locacao;
  const initialKind: ItemKind = ITEM_KINDS.some((option) => option.id === tipo) ? (tipo as ItemKind) : rentalNew ? "ferramenta" : "consumivel";
  const [draft, setDraft] = useState<Draft | null>(isNew ? { ...withKind(draftOf(), initialKind), rentable: rentalNew } : null);
  const [kind, setKind] = useState<ItemKind>(initialKind);
  // a categoria sugere o tipo do item enquanto a pessoa não escolheu um cartão
  const [kindTouched, setKindTouched] = useState(ITEM_KINDS.some((option) => option.id === tipo));
  const [more, setMore] = useState(rentalNew);
  const [entering, setEntering] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [inactivating, setInactivating] = useState(false);
  const buy = usePurchaseItem();
  const [error, setError] = useState("");
  const { data: options } = useStockOptions();
  const { data: item, isLoading, error: loadError } = useQuery({
    queryKey: [STOCK_KEYS.item, itemId],
    queryFn: () => stockApi.get<ItemDetail>(`items/${itemId}`),
    enabled: !isNew,
  });
  useEffect(() => { if (item) setDraft(draftOf(item)); }, [item]);

  // vindo da base de cálculo com um modelo da pesquisa: já abre alugável e preenchido
  const { data: rentalPresets } = useQuery({
    queryKey: ["stockRentalPresets"], queryFn: () => stockApi.get<RentalPreset[]>("items/rental-presets"), staleTime: Infinity,
    enabled: rentalNew && locacao !== "1",
  });
  const presetApplied = useRef(false);
  useEffect(() => {
    const preset = rentalPresets?.find((p) => p.key === locacao);
    if (!preset || presetApplied.current) return;
    presetApplied.current = true;
    const presetKind: ItemKind = preset.calibrationCost ? "calibravel" : preset.inspectionCost ? "reutilizavel" : "ferramenta";
    setKind(presetKind);
    setKindTouched(true);
    setDraft((current) => current && ({ ...withKind(current, presetKind), rentable: true, name: current.name || preset.label, ...presetPatch(preset) }));
  }, [rentalPresets, locacao]);

  const apply = (result: ItemDetail) => {
    queryClient.setQueryData([STOCK_KEYS.item, String(result.id)], result);
    for (const key of [STOCK_KEYS.items, STOCK_KEYS.itemOptions, STOCK_KEYS.overview, STOCK_KEYS.reorder, STOCK_KEYS.categories]) queryClient.invalidateQueries({ queryKey: [key] });
  };
  const editable = isNew ? can(`create_${STOCK_ABILITY}`) : can(`update_${STOCK_ABILITY}`);

  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: (value: Draft) => {
      const body = {
        name: value.name.trim(), ...(value.code.trim() ? { code: value.code.trim() } : {}), categoryId: value.categoryId || null, unit: value.unit.trim() || "un",
        description: value.description, manufacturer: value.manufacturer, model: value.model, notes: value.notes,
        tracking: value.tracking, returnable: value.returnable, minQuantity: value.minQuantity, reorderQuantity: value.reorderQuantity,
        purchaseUnit: value.purchaseUnit, purchaseFactor: value.purchaseUnit.trim() ? value.purchaseFactor : null,
        requiresInspection: value.requiresInspection, inspectionIntervalDays: value.requiresInspection ? value.inspectionIntervalDays : null, inspectionBeforeUse: value.requiresInspection && value.inspectionBeforeUse,
        lifeMonths: value.hasLife ? value.lifeMonths : null, lifeFrom: value.lifeFrom, warnDays: value.warnDays,
        requiresCalibration: value.requiresCalibration, calibrationIntervalMonths: value.requiresCalibration ? value.calibrationIntervalMonths : null,
        isPpe: value.isPpe, caNumber: value.isPpe ? value.caNumber : "", caExpiry: value.isPpe && value.caExpiry ? value.caExpiry : null, replaceEveryDays: value.isPpe ? value.replaceEveryDays : null,
        rentable: value.rentable, replacementValue: value.rentable ? value.replacementValue : null,
        // no modo calculado a API grava dia/semana/mês sozinha; no manual valem os digitados
        ...(value.rentable && value.rentPriceMode === "manual" ? { rentDaily: value.rentDaily, rentWeekly: value.rentWeekly, rentMonthly: value.rentMonthly } : {}),
        ...(!value.rentable ? { rentDaily: null, rentWeekly: null, rentMonthly: null } : {}),
        ...rentalPayload(value),
        // "ferramenta" é só da tela: vai como consumível com "volta" marcado (os campos acima mandam)
        ...(isNew ? { preset: kind === "ferramenta" ? "consumivel" : kind } : {}),
      };
      return isNew ? stockApi.post<ItemDetail>("items", body) : stockApi.put<ItemDetail>(`items/${itemId}`, body);
    },
    onSuccess: (result) => {
      apply(result);
      toast({ title: isNew ? `${result.code} cadastrado` : "Item salvo", variant: "success" });
      if (isNew) navigate({ to: "/suprimentos/estoque/itens/$itemId", params: { itemId: String(result.id) }, search: { criado: "1" }, replace: true });
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const { mutate: setActive } = useMutation({
    mutationFn: (active: boolean) => stockApi.patch<{ ok: boolean }>(`items/${itemId}/${active ? "active" : "inactive"}`),
    onSuccess: (_, active) => {
      queryClient.invalidateQueries({ queryKey: [STOCK_KEYS.item, itemId] });
      for (const key of [STOCK_KEYS.items, STOCK_KEYS.itemOptions]) queryClient.invalidateQueries({ queryKey: [key] });
      toast({ title: active ? "Item reativado" : "Item inativado", variant: "success" });
    },
    onError: (err) => toast({ title: "Não foi possível alterar o item", description: errorMessage(err), variant: "destructive" }),
  });

  if (!can(`view_${STOCK_ABILITY}`)) return null;
  if (loadError) return <div className="p-4"><p className="text-destructive font-medium">Erro: {errorMessage(loadError)}</p><Link to="/suprimentos/estoque/itens" className="underline text-sm">Voltar para os itens</Link></div>;
  if ((!isNew && (isLoading || !item)) || !draft) return <div className="grid gap-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" /></div>;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => (current ? { ...current, [key]: value } : current));
  const dirty = isNew || JSON.stringify(draft) !== JSON.stringify(draftOf(item));
  const canEnter = !!item && item.active && (can(PERM_MOVE) || can(PERM_ADJUST));
  const currentKind: ItemKind = isNew ? kind : kindOf(draft);
  const setLife = (value: number | null) => setDraft((current) => current && ({ ...current, lifeMonths: value, hasLife: value !== null }));
  const applyKind = (id: ItemKind) => {
    setKind(id);
    setDraft((current) => current && withKind(current, id));
  };
  const choosePreset = (id: ItemKind) => { setKindTouched(true); applyKind(id); };
  const chooseCategory = (value: string) => {
    set("categoryId", value);
    const suggested = (options?.categories.find((c) => String(c.id) === value)?.defaults as { kind?: string } | null)?.kind;
    if (isNew && !kindTouched && suggested && ITEM_KINDS.some((option) => option.id === suggested)) applyKind(suggested as ItemKind);
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (draft.name.trim().length < 2) return setError("Informe o nome do item.");
    if (draft.requiresCalibration && draft.tracking !== "unidade") return setError("Item com calibração precisa contar cada peça com etiqueta (em Mais opções → Como contar).");
    if (draft.rentable && !draft.returnable && draft.tracking !== "unidade") return setError("Item alugável precisa voltar: marque \"volta depois de sair\".");
    if (draft.isPpe && draft.caExpiry && !draft.caNumber.trim()) return setError("Informe o número do CA.");
    setError(""); save(draft);
  };
  const optNum = (key: keyof Draft, label: string, props: { digits?: number; kind?: "money"; suffix?: string; placeholder?: string } = {}) => (
    <div>
      <Label className="text-xs">{label}</Label>
      <NumField value={draft[key] as N} digits={props.digits ?? 0} kind={props.kind} suffix={props.suffix} placeholder={props.placeholder} disabled={!editable} ariaLabel={label}
        onChange={(value) => set(key, value as never)} onEmpty={() => set(key, null as never)} />
    </div>
  );
  const flag = (key: "requiresInspection" | "hasLife" | "requiresCalibration" | "isPpe" | "rentable", label: string, hint: string, body: React.ReactNode) => (
    <div className="rounded-card border bg-card p-3 grid gap-3">
      <div className="flex items-start gap-2">
        <Checkbox id={key} className="mt-0.5" checked={draft[key]} disabled={!editable} onCheckedChange={(checked) => set(key, checked === true)} />
        <div><Label htmlFor={key}>{label}</Label><p className="text-xs text-muted-foreground">{hint}</p></div>
      </div>
      {draft[key] && body}
    </div>
  );

  return (
    <>
      {!item && (
        <div className="min-w-0">
          <Link to="/suprimentos/estoque/itens" className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Itens do estoque</Link>
          <h1 className="text-xl font-bold mt-1">Novo item</h1>
          <p className="text-sm text-muted-foreground">Depois de salvar, dá para pôr até {MAX_ITEM_PHOTOS} fotos.</p>
        </div>
      )}
      {item && (
        <>
          <Link to="/suprimentos/estoque/itens" className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Itens do estoque</Link>
          <section className="mt-2 rounded-card border bg-card p-4 flex flex-col md:flex-row gap-4">
            <ItemGallery item={item} editable={can(`update_${STOCK_ABILITY}`)} />
            <div className="flex-1 min-w-0 grid gap-3 content-start">
              <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold tabular-nums text-muted-foreground mr-1">{item.code}</span>
                    <Pill>{item.category ?? "Sem categoria"}</Pill>
                    {item.isPpe && item.category !== "EPI" && <Pill>EPI</Pill>}
                    {item.requiresInspection && <Pill>Exige inspeção</Pill>}
                    {item.requiresCalibration && <Pill>Exige calibração</Pill>}
                    <Pill>{TRACKING_LABEL[item.tracking]}</Pill>
                    {!item.active && <StatusBadge tone="neutral">Inativo</StatusBadge>}
                    {item.low && <Pill tone="red">Abaixo do mínimo</Pill>}
                  </div>
                  <h1 className="text-xl font-bold mt-1">{item.name}</h1>
                  {(item.manufacturer || item.model || item.caNumber) && (
                    <p className="text-sm text-muted-foreground">{[item.manufacturer && `Fabricante ${item.manufacturer}`, item.model && `modelo ${item.model}`, item.caNumber && `CA ${item.caNumber}${item.caExpiry ? ` válido até ${dateBr(item.caExpiry)}` : ""}`].filter(Boolean).join(" · ")}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canEnter && <Button type="button" onClick={() => setEntering(true)}><Icon name="package-plus" className="w-4 h-4 mr-1" /> Dar entrada</Button>}
                  {item.active && can("create_pedidos_de_compra") && <Button type="button" variant="outline" onClick={() => buy(item)}><Icon name="shopping-cart" className="w-4 h-4 mr-1" /> Pedir compra</Button>}
                  {(item.active ? can(`inactive_${STOCK_ABILITY}`) || (!item.product && can(`update_${STOCK_ABILITY}`) && can("create_loja_site")) : can(`activate_${STOCK_ABILITY}`)) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button type="button" variant="outline">Mais <Icon name="chevron-down" className="w-4 h-4 ml-1" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {item.active && !item.product && can(`update_${STOCK_ABILITY}`) && can("create_loja_site") && <DropdownMenuItem onSelect={() => setPublishing(true)}><Icon name="store" className="w-4 h-4 mr-2" /> Publicar na loja</DropdownMenuItem>}
                        {item.active && can(`inactive_${STOCK_ABILITY}`) && <DropdownMenuItem onSelect={() => setInactivating(true)}><Icon name="archive" className="w-4 h-4 mr-2" /> Inativar</DropdownMenuItem>}
                        {!item.active && can(`activate_${STOCK_ABILITY}`) && <DropdownMenuItem onSelect={() => setActive(true)}><Icon name="archive-restore" className="w-4 h-4 mr-2" /> Reativar</DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">
                {([
                  ["Em estoque", `${qty(item.inStock)} ${item.unit}`, ""],
                  ["Disponível", `${qty(item.available)} ${item.unit}`, item.low ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-primary/10 text-primary"],
                  ["Fora", `${qty(item.out)} ${item.unit}`, ""],
                  ["Mínimo", item.minQuantity !== null ? `${qty(item.minQuantity)} ${item.unit}` : "Sem mínimo", ""],
                  ...(item.averageCost !== null ? [["Custo médio", money(item.averageCost), ""]] : []),
                ] as Array<[string, string, string]>).map(([label, value, tone]) => (
                  <div key={label} className={cn("rounded-lg bg-muted/60 px-3 py-2", tone)}>
                    <p className="text-xs opacity-80">{label}</p>
                    <p className="text-lg font-bold tabular-nums leading-tight">{value}</p>
                  </div>
                ))}
              </div>
              {item.product && <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Icon name="store" className="w-3 h-3" /> Na loja: {item.product.name}{item.product.active ? "" : " (inativo)"}</span>}
            </div>
          </section>
          <ConfirmDialog open={inactivating} onOpenChange={setInactivating} title="Inativar este item?" description="Ele some das listas de escolha. Só dá para inativar item sem saldo (dê baixa ou ajuste antes)." onConfirm={() => setActive(false)} />
        </>
      )}

      {item && criado && (
        <div className="mt-4 rounded-lg border border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/30 p-3 flex flex-wrap items-center gap-3 text-sm">
          <Icon name="circle-check" className="w-5 h-5 text-green-600 dark:text-green-400" />
          <span className="flex-1 min-w-0">Item cadastrado. Já tem dele no estoque? Dê entrada agora.</span>
          {canEnter && <Button type="button" size="sm" onClick={() => setEntering(true)}><Icon name="package-plus" className="w-4 h-4 mr-1" /> Dar entrada agora</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={() => navigate({ to: "/suprimentos/estoque/itens/$itemId", params: { itemId: String(item.id) }, search: {}, replace: true })}>Depois</Button>
        </div>
      )}
      <Tabs defaultValue={item && !criado ? "resumo" : "dados"} className="mt-4">
        {item && (
          <TabsList className="max-w-full overflow-x-auto justify-start">
            <TabsTrigger value="resumo">Resumo</TabsTrigger>
            <TabsTrigger value="dados">Dados</TabsTrigger>
            <TabsTrigger value="saldos">Saldos</TabsTrigger>
            <TabsTrigger value="movimentacoes">Movimentações</TabsTrigger>
            <TabsTrigger value="compras">Compras</TabsTrigger>
            {item.tracking === "unidade" && can("view_equipamentos") && <TabsTrigger value="pecas">Peças</TabsTrigger>}
            <TabsTrigger value="arquivos">Arquivos</TabsTrigger>
          </TabsList>
        )}
        {item && <TabsContent value="resumo" className="mt-4"><ItemSummary item={item} /></TabsContent>}
        {item && <TabsContent value="saldos" className="mt-4"><ItemBalances item={item} /></TabsContent>}
        {item && item.tracking === "unidade" && can("view_equipamentos") && <TabsContent value="pecas" className="mt-4"><ItemUnits itemId={item.id} onEnter={canEnter ? () => setEntering(true) : undefined} /></TabsContent>}
        {item && <TabsContent value="arquivos" className="mt-4"><RecordFilesPanel entity="stock_item" entityId={item.id} title="Arquivos do item" hint="Manual, ficha técnica, certificado de aprovação (CA) e o que mais valer para todas as peças deste item." /></TabsContent>}
        {item && <TabsContent value="movimentacoes" className="mt-4"><ItemKardex itemId={item.id} unit={item.unit} /></TabsContent>}
        {item && <TabsContent value="compras" className="mt-4 grid gap-4"><ItemPurchases itemId={item.id} /><ItemPriceQuotes itemId={item.id} /></TabsContent>}
        <TabsContent value="dados" className="mt-4">
          <form onSubmit={submit} className="grid gap-4 max-w-5xl">
            {isNew && (
              <section className="grid gap-2">
                <h2 className="font-semibold">Que tipo de item é?</h2>
                <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-2" role="radiogroup" aria-label="Tipo de item">
                  {ITEM_KINDS.map((option) => (
                    <button key={option.id} type="button" role="radio" aria-checked={kind === option.id} onClick={() => choosePreset(option.id)}
                      className={cn("flex flex-col items-start gap-1 rounded-lg border-2 p-3 text-left transition-colors", kind === option.id ? "border-primary bg-primary/5" : "hover:bg-muted/40")}>
                      <Icon name={option.icon} className={cn("w-5 h-5", kind === option.id ? "text-primary" : "text-muted-foreground")} />
                      <span className="font-medium text-sm">{option.name}</span>
                      <span className="text-xs text-muted-foreground">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <section className="rounded-card border bg-card p-4 grid gap-4">
              {!isNew && <p className="text-xs text-muted-foreground">Tipo: <span className="font-medium text-foreground">{ITEM_KINDS.find((option) => option.id === currentKind)?.name}</span> · {TRACKING_LABEL[draft.tracking]}</p>}
              <div className="grid sm:grid-cols-2 gap-4">
                <div><Label htmlFor="name">Nome <span>*</span></Label>
                  <Input id="name" name="name" value={draft.name} maxLength={200} disabled={!editable} onValueChange={(_, value) => set("name", String(value))} className="mt-1" placeholder="Ex.: Cinto paraquedista" /></div>
                <div><Label>Categoria</Label>
                  <Select name="categoryId" searchable options={toOptions(options?.categories)} state={draft.categoryId} clearable disabled={!editable} onChange={(_, value) => chooseCategory(String(value ?? ""))} placeholder="Sem categoria" /></div>
              </div>
              <div className="grid sm:grid-cols-4 gap-4">
                <div><Label htmlFor="unit" className="text-xs">Unidade</Label>
                  <Input id="unit" name="unit" value={draft.unit} maxLength={20} disabled={!editable} onValueChange={(_, value) => set("unit", String(value))} placeholder="un, m, kg, par" /></div>
                {optNum("minQuantity", "Estoque mínimo", { digits: 3, suffix: draft.unit, placeholder: "Sem mínimo" })}
                {currentKind === "reutilizavel" && optNum("inspectionIntervalDays", "Inspeção a cada (dias)", { placeholder: "180" })}
                {currentKind === "reutilizavel" && (
                  <div><Label className="text-xs">Vida útil (meses)</Label>
                    <NumField value={draft.lifeMonths} digits={0} placeholder="Sem vida útil" disabled={!editable} ariaLabel="Vida útil em meses" onChange={(value) => setLife(Math.round(value))} onEmpty={() => setLife(null)} /></div>
                )}
                {currentKind === "calibravel" && optNum("calibrationIntervalMonths", "Calibração a cada (meses)", { placeholder: "12" })}
              </div>
              {currentKind === "epi" && (
                <div className="grid sm:grid-cols-3 gap-4">
                  <div><Label htmlFor="caNumber" className="text-xs">Número do CA</Label>
                    <Input id="caNumber" name="caNumber" value={draft.caNumber} maxLength={30} disabled={!editable} onValueChange={(_, value) => set("caNumber", String(value))} /></div>
                  <div><Label className="text-xs">Validade do CA</Label>
                    <CalendarPicker mode="single" name="caExpiry" className="w-full" value={draft.caExpiry} placeholder="Não informada" fromYear={2020} toYear={2050} disabled={!editable}
                      onValueChange={(_, value) => set("caExpiry", String(value ?? ""))} />
                    {item?.caState && <div className="mt-1"><DueBadge state={item.caState} label={item.caState === "vencido" ? "CA vencido" : item.caState === "a_vencer" ? "CA a vencer" : "CA em dia"} /></div>}</div>
                  {optNum("replaceEveryDays", "Troca a cada (dias)", { placeholder: "Sem troca periódica" })}
                </div>
              )}
              <Button type="button" variant="ghost" size="sm" className="w-fit px-1" onClick={() => setMore((value) => !value)} aria-expanded={more}>
                <Icon name={more ? "chevron-up" : "chevron-down"} className="w-4 h-4 mr-1" /> {more ? "Menos opções" : "Mais opções"}
              </Button>
            </section>

            {more && (
              <>
                <section className="rounded-card border bg-card p-4 grid gap-4">
                  <h2 className="font-semibold">Identificação</h2>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div><Label htmlFor="code">Código</Label>
                      <Input id="code" name="code" value={draft.code} maxLength={30} disabled={!editable} onValueChange={(_, value) => set("code", String(value).toUpperCase())} className="mt-1" placeholder={isNew ? "Automático pela categoria" : ""} /></div>
                    <div><Label htmlFor="manufacturer">Fabricante</Label>
                      <Input id="manufacturer" name="manufacturer" value={draft.manufacturer} maxLength={120} disabled={!editable} onValueChange={(_, value) => set("manufacturer", String(value))} className="mt-1" /></div>
                    <div><Label htmlFor="model">Modelo</Label>
                      <Input id="model" name="model" value={draft.model} maxLength={120} disabled={!editable} onValueChange={(_, value) => set("model", String(value))} className="mt-1" /></div>
                  </div>
                  <div><Label htmlFor="description">Descrição</Label>
                    <Textarea id="description" className="mt-1" rows={2} maxLength={2000} disabled={!editable} value={draft.description} onChange={(event) => set("description", event.target.value)} /></div>
                </section>

                <section className="rounded-card border bg-card p-4 grid gap-4">
                  <h2 className="font-semibold">Como contar e repor</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div><Label>Como contar</Label>
                      <Select name="tracking" options={TRACKING_OPTIONS} state={draft.tracking} disabled={!editable} onChange={(_, value) => set("tracking", (String(value || "quantidade")) as Tracking)} placeholder="Selecione" />
                      <p className="text-xs text-muted-foreground mt-1">Depois da primeira movimentação não muda mais.</p></div>
                    <div className="flex items-center gap-2 sm:pt-6">
                      <Checkbox id="returnable" checked={draft.returnable || draft.tracking === "unidade"} disabled={!editable || draft.tracking === "unidade"} onCheckedChange={(checked) => set("returnable", checked === true)} />
                      <Label htmlFor="returnable">Volta depois de sair (não é consumível)</Label>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-4">
                    {optNum("reorderQuantity", "Quantidade para repor", { digits: 3, suffix: draft.unit, placeholder: "Sugestão automática" })}
                    <div><Label htmlFor="purchaseUnit" className="text-xs">Unidade de compra</Label>
                      <Input id="purchaseUnit" name="purchaseUnit" value={draft.purchaseUnit} maxLength={20} disabled={!editable} onValueChange={(_, value) => set("purchaseUnit", String(value))} placeholder="Ex.: caixa" /></div>
                    {draft.purchaseUnit.trim() ? optNum("purchaseFactor", `${draft.unit || "un"} por ${draft.purchaseUnit}`, { digits: 4 }) : <div />}
                  </div>
                </section>

                <section className="grid gap-3">
                  <h2 className="font-semibold">O que este item exige</h2>
                  {flag("requiresInspection", "Exige inspeção", "Cinto, talabarte, trava-quedas: cada peça ou lote passa por inspeção periódica.", (
                    <div className="grid sm:grid-cols-3 gap-4 items-end">
                      {optNum("inspectionIntervalDays", "Inspeção a cada (dias)", { placeholder: "180" })}
                      <div className="flex items-center gap-2 sm:col-span-2 pb-2">
                        <Checkbox id="inspectionBeforeUse" checked={draft.inspectionBeforeUse} disabled={!editable} onCheckedChange={(checked) => set("inspectionBeforeUse", checked === true)} />
                        <Label htmlFor="inspectionBeforeUse">Também inspeção antes de cada uso</Label>
                      </div>
                    </div>
                  ))}
                  {flag("hasLife", "Tem vida útil", "Depois do prazo a peça precisa sair de uso.", (
                    <div className="grid sm:grid-cols-3 gap-4">
                      {optNum("lifeMonths", "Vida útil (meses)")}
                      <div><Label className="text-xs">Contada</Label>
                        <Select name="lifeFrom" options={LIFE_FROM} state={draft.lifeFrom} disabled={!editable} onChange={(_, value) => set("lifeFrom", String(value || "fabricacao"))} /></div>
                      {optNum("warnDays", "Avisar quantos dias antes")}
                    </div>
                  ))}
                  {flag("requiresCalibration", "Exige calibração", "Instrumento de medição (precisa contar cada peça com etiqueta).", (
                    <div className="grid sm:grid-cols-3 gap-4">{optNum("calibrationIntervalMonths", "Calibração a cada (meses)", { placeholder: "12" })}</div>
                  ))}
                  {flag("isPpe", "É EPI", "Entregue ao funcionário com ficha e CA.", (
                    <div className="grid sm:grid-cols-3 gap-4">
                      <div><Label htmlFor="caNumberMore" className="text-xs">Número do CA</Label>
                        <Input id="caNumberMore" name="caNumberMore" value={draft.caNumber} maxLength={30} disabled={!editable} onValueChange={(_, value) => set("caNumber", String(value))} /></div>
                      <div><Label className="text-xs">Validade do CA</Label>
                        <CalendarPicker mode="single" name="caExpiryMore" className="w-full" value={draft.caExpiry} placeholder="Não informada" fromYear={2020} toYear={2050} disabled={!editable}
                          onValueChange={(_, value) => set("caExpiry", String(value ?? ""))} /></div>
                      {optNum("replaceEveryDays", "Troca a cada (dias)", { placeholder: "Sem troca periódica" })}
                    </div>
                  ))}
                  {flag("rentable", "Alugável", "Pode ser alugado a clientes (precisa voltar depois de sair). O preço sai da base de cálculo da locação.", (
                    <ItemRentalSection draft={draft} item={item} editable={editable} canSeeCosts={can("custos_estoque")}
                      set={(key, value) => set(key as keyof Draft, value as never)}
                      apply={(patch) => setDraft((current) => (current ? { ...current, ...patch } : current))} />
                  ))}
                </section>

                <section className="rounded-card border bg-card p-4">
                  <Label htmlFor="notes">Observações</Label>
                  <Textarea id="notes" className="mt-1" rows={2} maxLength={1000} disabled={!editable} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
                </section>
              </>
            )}

            {error && <p className="text-red-500 text-sm">{error}</p>}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={saving || !dirty}>{saving ? "Salvando..." : isNew ? "Cadastrar item" : "Salvar"}</Button>
                {isNew && <Button type="button" variant="outline" onClick={() => navigate({ to: "/suprimentos/estoque/itens" })}>Cancelar</Button>}
                {!isNew && dirty && <Button type="button" variant="outline" onClick={() => setDraft(draftOf(item))}>Desfazer alterações</Button>}
              </div>
            )}
          </form>
        </TabsContent>
      </Tabs>
      {item && entering && <NewMovementDialog initialType="entrada" initialItemId={item.id} onClose={() => setEntering(false)}
        onDone={() => { if (criado) navigate({ to: "/suprimentos/estoque/itens/$itemId", params: { itemId: String(item.id) }, search: {}, replace: true }); }} />}
      {item && publishing && <PublishDialog itemId={item.id} name={item.name} suggested={item.averageCost} onClose={() => setPublishing(false)} />}
    </>
  );
}

/** Resumo (aba que abre primeiro): onde está, custo por compra, o que pede atenção, últimas movimentações e compras. */
function ItemSummary({ item }: { item: ItemDetail }) {
  const { can } = useVerify();
  const { data: kardex } = useQuery({ queryKey: [STOCK_KEYS.kardex, item.id], queryFn: () => stockApi.get<{ rows: KardexRow[]; total: number }>(`items/${item.id}/movements`) });
  const { data: purchases } = useQuery({ queryKey: [STOCK_KEYS.itemPurchases, item.id], queryFn: () => stockApi.get<ItemPurchase[]>(`items/${item.id}/purchases`) });
  const [opened, setOpened] = useState<number | null>(null);
  const total = item.balances.reduce((sum, b) => sum + Math.max(0, b.quantity), 0);
  const bought = (purchases ?? []).filter((p) => p.unitPrice !== null && p.status !== "cancelado" && p.status !== "recusado" && p.date);
  const since = new Date(); since.setMonth(since.getMonth() - 12);
  const prices = bought.filter((p) => new Date(`${p.date}T12:00:00`) >= since).slice(0, 12).reverse();
  const peak = Math.max(...prices.map((p) => p.unitPrice ?? 0), 0);
  const attention = item.lots.filter((lot) => lot.expiryState === "vencido" || lot.expiryState === "a_vencer" || lot.inspectionState === "vencido" || lot.inspectionState === "a_vencer");
  const seesPurchases = can("view_pedidos_de_compra");
  const card = "rounded-card border bg-card p-4";
  const title = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

  return (
    <div className="grid gap-4 lg:grid-cols-3 items-start">
      <section className={card}>
        <h2 className={title}>Saldo por local</h2>
        {item.balances.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Sem saldo. Dê entrada para começar.</p> : (
          <ul className="mt-2 grid gap-2.5 text-sm">
            {item.balances.slice(0, 6).map((b) => (
              <li key={`${b.holderType}-${b.holderId}-${b.lotId ?? 0}`}>
                <div className="flex justify-between gap-2"><span className="min-w-0 truncate">{b.holder}{b.holderType !== "local" && <span className="text-xs text-muted-foreground"> ({HOLDER_LABEL[b.holderType]})</span>}</span><span className="font-semibold tabular-nums">{qty(b.quantity)} {item.unit}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-primary" style={{ width: `${total ? Math.max(4, Math.round((Math.max(0, b.quantity) / total) * 100)) : 0}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card}>
        <h2 className={title}>Preço nas compras · 12 meses</h2>
        {prices.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{bought.length ? "Nenhuma compra nos últimos 12 meses." : "Ainda não houve pedido de compra com este item."}</p> : (
          <>
            <div className="mt-3 flex items-end gap-1.5 h-24" role="img" aria-label={`Preço unitário nas últimas ${prices.length} compras`}>
              {prices.map((p, i) => (
                <Tip key={`${p.id}-${i}`} text={`${p.number} · ${dateBr(p.date)} · ${money(p.unitPrice)}`}>
                  <div className={cn("flex-1 min-w-[10px] max-w-10 rounded-t", i === prices.length - 1 ? "bg-primary" : "bg-primary/25")} style={{ height: `${peak ? Math.max(8, Math.round(((p.unitPrice ?? 0) / peak) * 100)) : 0}%` }} />
                </Tip>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Última: <span className="font-semibold text-foreground">{money(prices[prices.length - 1].unitPrice)}</span>{prices[prices.length - 1].supplier ? ` · ${prices[prices.length - 1].supplier}` : ""} · {dateBr(prices[prices.length - 1].date)}</p>
          </>
        )}
      </section>

      <section className={card}>
        <h2 className={title}>{attention.length ? "Lotes que pedem atenção" : "Compras deste item"}</h2>
        {attention.length > 0 ? (
          <ul className="mt-2 divide-y text-sm">
            {attention.slice(0, 4).map((lot) => (
              <li key={lot.id} className="py-2 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">Lote {lot.number}</span>
                <span className="flex gap-1">
                  {(lot.expiryState === "vencido" || lot.expiryState === "a_vencer") && <DueBadge state={lot.expiryState} label={lot.expiryState === "vencido" ? "Vencido" : `Vence ${dateBr(lot.expiresAt)}`} />}
                  {(lot.inspectionState === "vencido" || lot.inspectionState === "a_vencer") && <DueBadge state={lot.inspectionState} label={lot.inspectionState === "vencido" ? "Inspeção vencida" : "Inspeção a vencer"} />}
                </span>
              </li>
            ))}
          </ul>
        ) : <PurchaseList rows={purchases} seesPurchases={seesPurchases} />}
      </section>

      <section className={cn(card, "lg:col-span-2")}>
        <h2 className={title}>Últimas movimentações</h2>
        {!kardex ? <Skeleton className="mt-2 h-24 w-full" /> : kardex.rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhuma movimentação ainda.</p> : (
          <ul className="mt-1 divide-y text-sm">
            {kardex.rows.slice(0, 5).map((row) => {
              const entering = row.toType === "local" && row.fromType !== "local";
              const leaving = row.fromType === "local" && row.toType !== "local";
              return (
                <li key={row.id}>
                  <button type="button" onClick={() => setOpened(row.movementId)} className="w-full py-2 flex items-center gap-3 text-left hover:bg-muted/40 rounded">
                    <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{dateBr(row.date)}</span>
                    <span className="flex-1 min-w-0 truncate">{row.typeLabel} · {entering ? row.from : row.to}</span>
                    <span className={cn("tabular-nums font-semibold", entering && "text-green-700 dark:text-green-400", leaving && "text-red-600 dark:text-red-400")}>{entering ? "+" : leaving ? "−" : ""}{qty(row.quantity)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {opened && <MovementDetailDialog id={opened} onClose={() => setOpened(null)} />}
      </section>

      {attention.length > 0 && (
        <section className={card}>
          <h2 className={title}>Compras deste item</h2>
          <PurchaseList rows={purchases} seesPurchases={seesPurchases} />
        </section>
      )}
    </div>
  );
}

function PurchaseList({ rows, seesPurchases }: { rows?: ItemPurchase[]; seesPurchases: boolean }) {
  if (!rows) return <Skeleton className="mt-2 h-20 w-full" />;
  if (!rows.length) return <p className="mt-2 text-sm text-muted-foreground">Nenhum pedido de compra com este item.</p>;
  return (
    <ul className="mt-1 divide-y text-sm">
      {rows.slice(0, 3).map((row, index) => (
        <li key={`${row.id}-${index}`} className="py-2 flex items-start justify-between gap-2">
          <div className="min-w-0">
            {seesPurchases
              ? <Link to="/suprimentos/pedidos-de-compra/$purchaseId" params={{ purchaseId: String(row.id) }} className="font-semibold tabular-nums hover:underline">{row.number}</Link>
              : <span className="font-semibold tabular-nums">{row.number}</span>}
            <p className="text-xs text-muted-foreground truncate">{row.supplier ?? "Sem fornecedor"} · {qty(row.quantity)} {row.unit ?? ""}</p>
          </div>
          <div className="text-right shrink-0">
            <StatusBadge tone={row.status === "recebido" ? "success" : row.status === "cancelado" || row.status === "recusado" ? "neutral" : "info"}>{PURCHASE_STATUS_LABEL[row.status as PurchaseStatus] ?? row.status}</StatusBadge>
            {row.unitPrice !== null && <p className="text-xs tabular-nums text-muted-foreground mt-0.5">{money(row.unitPrice * row.quantity)}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ItemBalances({ item }: { item: ItemDetail }) {
  const inside = item.balances.filter((b) => b.holderType === "local");
  const outside = item.balances.filter((b) => b.holderType !== "local");
  const list = (rows: ItemDetail["balances"], empty: string) => rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{empty}</p> : (
    <ul className="mt-2 divide-y text-sm">
      {rows.map((row, index) => (
        <li key={index} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex-1 min-w-0 truncate">{row.holder} {row.holderType !== "local" && <span className="text-xs text-muted-foreground">({HOLDER_LABEL[row.holderType]})</span>}</span>
          {row.lot && <span className="text-xs text-muted-foreground">lote {row.lot}</span>}
          <span className="tabular-nums font-medium">{qty(row.quantity)} {item.unit}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <section className="rounded-card border bg-card p-4">
        <h2 className="font-semibold">No estoque</h2>
        {list(inside, "Nenhum saldo nos locais de estoque.")}
      </section>
      <section className="rounded-card border bg-card p-4">
        <h2 className="font-semibold">Fora do estoque</h2>
        <p className="text-xs text-muted-foreground">Em obras, com funcionários, em locação ou no fornecedor.</p>
        {list(outside, "Nada fora do estoque.")}
      </section>
      {item.lots.length > 0 && (
        <section className="rounded-card border bg-card p-4 lg:col-span-2">
          <h2 className="font-semibold">Lotes</h2>
          <ul className="mt-2 divide-y text-sm">
            {item.lots.map((lot) => (
              <li key={lot.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{lot.number}</span>
                <span className="flex-1 min-w-0 text-xs text-muted-foreground">{[lot.manufacturedAt && `fabricado ${dateBr(lot.manufacturedAt)}`, lot.expiresAt ? `vence ${dateBr(lot.expiresAt)}` : "sem validade", lot.status !== "liberado" && (LOT_STATUS_LABEL[lot.status] ?? lot.status)].filter(Boolean).join(" · ")}</span>
                <DueBadge state={lot.expiryState} />
                {lot.inspectionState && <DueBadge state={lot.inspectionState} label={lot.inspectionState === "vencido" ? "Inspeção vencida" : lot.inspectionState === "a_vencer" ? "Inspeção a vencer" : "Inspeção em dia"} />}
                <span className="tabular-nums font-medium">{qty(lot.quantity)} {item.unit}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ItemKardex({ itemId, unit }: { itemId: number; unit: string }) {
  const [opened, setOpened] = useState<number | null>(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: [STOCK_KEYS.kardex, itemId], queryFn: () => stockApi.get<{ rows: KardexRow[]; total: number }>(`items/${itemId}/movements`) });
  const rows = data?.rows ?? [];
  const seesCost = rows.some((row) => row.unitCost !== null);
  const columns: DataColumn<KardexRow>[] = [
    { id: "date", header: "Data", className: "w-24 tabular-nums", cell: (row) => dateBr(row.date) },
    { id: "number", header: "Número", className: "w-28 tabular-nums font-medium", cell: (row) => row.number },
    { id: "type", header: "Tipo", className: "whitespace-nowrap", cell: (row) => row.typeLabel },
    { id: "route", header: "De → para", className: "text-xs text-muted-foreground", cell: (row) => <span className="truncate block max-w-xs">{row.from} → {row.to}{row.unit ? ` · peça ${row.unit}` : ""}</span> },
    {
      id: "quantity", header: "Qtd.", align: "right", className: "w-28 tabular-nums whitespace-nowrap", cell: (row) => {
        const entering = row.toType === "local" && row.fromType !== "local";
        const leaving = row.fromType === "local" && row.toType !== "local";
        return <span className={entering ? "text-green-700 dark:text-green-400" : leaving ? "text-red-600 dark:text-red-400" : ""}>{entering ? "+" : leaving ? "−" : ""}{qty(row.quantity)} {unit}</span>;
      },
    },
    ...(seesCost ? [{ id: "cost", header: "Custo", align: "right" as const, className: "w-28 tabular-nums", cell: (row: KardexRow) => money(row.totalCost) }] : []),
    { id: "after", header: "Saldo depois", align: "right", className: "w-28 tabular-nums", cell: (row) => qty(row.inStockAfter) },
  ];
  return (
    <ListCard>
      <DataTable rows={rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Movimentações do item" skeletonRows={4}
        loading={isLoading} error={error ? errorMessage(error) : null} onRetry={() => refetch()}
        onRowClick={(row) => setOpened(row.movementId)}
        empty={<EmptyState title="Nenhuma movimentação deste item." />} />
      {data && data.total > rows.length && <p className="text-xs text-muted-foreground">Mostrando as {rows.length} mais recentes de {data.total}.</p>}
      {opened && <MovementDetailDialog id={opened} onClose={() => setOpened(null)} />}
    </ListCard>
  );
}

function ItemPurchases({ itemId }: { itemId: number }) {
  const { can } = useVerify();
  const { data, isLoading, error } = useQuery({ queryKey: [STOCK_KEYS.itemPurchases, itemId], queryFn: () => stockApi.get<ItemPurchase[]>(`items/${itemId}/purchases`) });
  if (error) return <p className="text-destructive text-sm">Erro: {errorMessage(error)}</p>;
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  const rows = data ?? [];
  const seesPurchases = can("view_pedidos_de_compra");
  return (
    <section className="rounded-card border bg-card p-4">
      <h2 className="font-semibold">Compras deste item</h2>
      <p className="text-xs text-muted-foreground">Pedidos de compra em que a linha foi ligada a este item: o histórico de preço.</p>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhum pedido de compra com este item.</p> : (
        <ul className="mt-2 divide-y text-sm">
          {rows.map((row, index) => (
            <li key={`${row.id}-${index}`} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {seesPurchases
                ? <Link to="/suprimentos/pedidos-de-compra/$purchaseId" params={{ purchaseId: String(row.id) }} className="font-medium tabular-nums hover:underline">{row.number}</Link>
                : <span className="font-medium tabular-nums">{row.number}</span>}
              <span className="text-xs text-muted-foreground">{dateBr(row.date)}</span>
              <span className="flex-1 min-w-0 truncate text-muted-foreground">{row.supplier ?? "Sem fornecedor"} · {PURCHASE_STATUS_LABEL[row.status as PurchaseStatus] ?? row.status}</span>
              <span className="tabular-nums">{qty(row.quantity)} {row.unit ?? ""}{row.received ? ` (recebido ${qty(row.received)})` : ""}</span>
              {row.unitPrice !== null && <span className="tabular-nums font-medium">{money(row.unitPrice)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Peças do item (controle por unidade), com a impressão das etiquetas. */
function ItemUnits({ itemId, onEnter }: { itemId: number; onEnter?: () => void }) {
  const navigate = useNavigate();
  const [printing, setPrinting] = useState(false);
  const params = { itemId, limit: 500 };
  const { data, isLoading, error, refetch } = useQuery({ queryKey: [EQUIP_KEYS.units, params], queryFn: () => stockApi.get<{ rows: UnitRow[]; total: number }>("units", params) });
  const rows = data?.rows ?? [];
  const columns: DataColumn<UnitRow>[] = [
    { id: "tag", header: "Etiqueta", className: "w-36 font-semibold tabular-nums", cell: (unit) => unit.tag },
    { id: "serial", header: "Série", className: "text-muted-foreground", cell: (unit) => <span className="truncate block max-w-[12rem]">{unit.serialNumber ?? ""}</span> },
    { id: "status", header: "Situação", className: "w-44", cell: (unit) => <UnitStatusBadge status={unit.status} needsInspection={unit.needsInspection} /> },
    { id: "holder", header: "Onde está", className: "text-muted-foreground", cell: (unit) => <span className="truncate block max-w-[13rem]">{unit.holder}</span> },
    {
      id: "dues", header: "Vencimentos", cell: (unit) => (
        <div className="flex flex-nowrap gap-1 whitespace-nowrap">
          {unit.dues.inspection && <DueStateBadge state={unit.dues.inspection} label="Inspeção" />}
          {unit.dues.calibration && <DueStateBadge state={unit.dues.calibration} label="Calibração" />}
          {unit.dues.life && <DueStateBadge state={unit.dues.life} label="Vida útil" />}
        </div>
      ),
    },
  ];
  return (
    <ListCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-sm">Peças ({data?.total ?? 0})</h2>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!rows.length} onClick={() => setPrinting(true)}><Icon name="qr-code" className="w-3 h-3 mr-1" /> Imprimir etiquetas</Button>
          <Button asChild size="sm" variant="outline"><Link to="/suprimentos/equipamentos" search={{ itemId }}>Ver em Equipamentos</Link></Button>
        </div>
      </div>
      <DataTable rows={rows} columns={columns} getRowId={(unit) => unit.id} ariaLabel="Peças do item" skeletonRows={4}
        loading={isLoading} error={error ? errorMessage(error) : null} onRetry={() => refetch()}
        onRowClick={(unit) => navigate({ to: "/suprimentos/equipamentos/$unitId", params: { unitId: String(unit.id) } })}
        empty={<EmptyState title="Nenhuma peça ainda." description="Cada peça ganha a sua etiqueta quando entra no estoque (pela compra ou dando entrada)."
          action={onEnter && <Button type="button" size="sm" onClick={onEnter}><Icon name="package-plus" className="w-4 h-4" /> Dar entrada</Button>} />} />
      {printing && <PrintLabelsDialog units={rows.map((unit) => ({ tag: unit.tag, item: unit.item }))} onClose={() => setPrinting(false)} />}
    </ListCard>
  );
}

/** Publicar na loja: cria o produto do site ligado ao item, com o preço. */
function PublishDialog({ itemId, name, suggested, onClose }: { itemId: number; name: string; suggested: number | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [price, setPrice] = useState<number>(0);
  const [error, setError] = useState("");
  const { mutate, isPending } = useMutation({
    mutationFn: () => stockApi.post<{ id: number; name: string }>(`items/${itemId}/publish`, { price }),
    onSuccess: (product) => {
      queryClient.invalidateQueries({ queryKey: [STOCK_KEYS.item] });
      queryClient.invalidateQueries({ queryKey: ["stockSiteProducts"] });
      toast({ title: `Publicado na loja: ${product.name}`, description: "Complete as fotos e a descrição em Site → Produtos.", variant: "success" });
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Publicar na loja</DialogTitle>
          <DialogDescription>Cria o produto "{name}" na loja do site, ligado a este item: a loja mostra "pronta entrega" quando há saldo disponível.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (!(price > 0)) return setError("Informe o preço de venda."); setError(""); mutate(); }}>
          <div><Label className="text-sm">Preço de venda <span>*</span></Label>
            <NumField value={price} kind="money" className="mt-1" ariaLabel="Preço de venda" onChange={setPrice} />
            {suggested !== null && suggested > 0 && <p className="text-xs text-muted-foreground mt-1">Custo médio: {money(suggested)}</p>}</div>
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending ? "Publicando..." : "Publicar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
