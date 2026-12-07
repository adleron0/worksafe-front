import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { Skeleton } from "@/components/ui/skeleton";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import { ImageUpload } from "@/components/general-components/image-upload/ImageUpload";
import { cn } from "@/lib/utils";
import { dateBr, errorMessage, money } from "../../comercial/-shared/commercial";
import { ItemDetail, ItemOption, ItemPhoto, ItemPurchase, PERM_ADJUST, PERM_MOVE, REORDER_STORAGE_KEY, ReorderDraft, STOCK_ABILITY, STOCK_KEYS, StockItem, TRACKING_LABEL, qty, stockApi } from "./stock";
import { NewMovementDialog } from "./stock-movements";

/**
 * Fotos do item do estoque (06/12/2026): até 6 por item, a primeira é a capa
 * (vai para as listas, o pedido de compra e a loja do site). Ficam no bucket
 * público do S3 (pasta stock-items), já recortadas e reduzidas no navegador.
 */
export const MAX_ITEM_PHOTOS = 6;

/** Miniatura do item: a capa ou um ícone de caixa quando não tem foto. */
export function ItemThumb({ url, name, size = 40, className }: { url?: string | null; name?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const show = !!url && !broken;
  return (
    <span className={cn("shrink-0 inline-flex items-center justify-center overflow-hidden rounded-lg border bg-white dark:bg-muted", className)} style={{ width: size, height: size }}>
      {show
        ? <img src={url!} alt={name ? `Foto de ${name}` : ""} loading="lazy" className="h-full w-full object-contain" onError={() => setBroken(true)} />
        : <Icon name="package" className="text-muted-foreground/60" style={{ width: Math.max(14, size * 0.42), height: Math.max(14, size * 0.42) }} aria-hidden />}
    </span>
  );
}

const photosApi = {
  add: async (itemId: number, file: File) => {
    const form = new FormData();
    form.append("image", file);
    return (await api.post<ItemPhoto[]>(`stock/items/${itemId}/photos`, form)).data;
  },
  remove: async (itemId: number, photoId: number) => (await api.delete<ItemPhoto[]>(`stock/items/${itemId}/photos/${photoId}`)).data,
  order: async (itemId: number, ids: number[]) => (await api.put<ItemPhoto[]>(`stock/items/${itemId}/photos/order`, { ids })).data,
};

/** Enviar, remover e reordenar, já atualizando a ficha e as listas. */
export function useItemPhotos(item: Pick<ItemDetail, "id">) {
  const queryClient = useQueryClient();
  const done = (photos: ItemPhoto[]) => {
    queryClient.setQueryData<ItemDetail>([STOCK_KEYS.item, String(item.id)], (current) => (current ? { ...current, photos, photoUrl: photos[0]?.url ?? null } : current));
    for (const key of [STOCK_KEYS.items, STOCK_KEYS.itemOptions]) queryClient.invalidateQueries({ queryKey: [key] });
  };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const add = useMutation({ mutationFn: (file: File) => photosApi.add(item.id, file), onSuccess: (photos) => { done(photos); toast({ title: "Foto adicionada", variant: "success" }); }, onError: fail("Não foi possível enviar a foto") });
  const remove = useMutation({ mutationFn: (photoId: number) => photosApi.remove(item.id, photoId), onSuccess: done, onError: fail("Não foi possível remover a foto") });
  const order = useMutation({ mutationFn: (ids: number[]) => photosApi.order(item.id, ids), onSuccess: done, onError: fail("Não foi possível mudar a ordem") });
  return { add, remove, order, busy: add.isPending || remove.isPending || order.isPending };
}

function TipButton({ label, onClick, icon, disabled, className }: { label: string; onClick: () => void; icon: string; disabled?: boolean; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" size="icon" variant="secondary" aria-label={label} disabled={disabled} className={cn("h-7 w-7 shadow-sm", className)} onClick={onClick}>
          <Icon name={icon} className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Janela de envio: o ImageUpload (preset product) recorta e reduz; ao confirmar já sobe. */
export function AddPhotoDialog({ count, onClose, onFile, sending }: { count: number; onClose: () => void; onFile: (file: File) => void; sending: boolean }) {
  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Adicionar foto ({count + 1} de {MAX_ITEM_PHOTOS})</DialogTitle>
          <DialogDescription>Arraste, cole ou escolha a foto. Recorte quadrado com fundo branco fica melhor nas listas e na loja.</DialogDescription>
        </DialogHeader>
        <ImageUpload preset="product" disabled={sending} onChange={(file) => { if (file) onFile(file); }} />
        {sending && <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Icon name="loader-2" className="h-4 w-4 animate-spin" /> Enviando...</p>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Galeria da ficha: foto grande, miniaturas ao lado e "+" para enviar. Na foto
 * escolhida: usar como capa, mover para a esquerda/direita e remover.
 */
export function ItemGallery({ item, editable, layout = "side" }: { item: ItemDetail; editable: boolean; layout?: "side" | "below" }) {
  const photos = item.photos ?? [];
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { add, remove, order, busy } = useItemPhotos(item);
  const current = photos[Math.min(index, photos.length - 1)];
  const at = Math.min(index, photos.length - 1);
  const move = (from: number, to: number) => {
    const ids = photos.map((p) => p.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    setIndex(to);
    order.mutate(ids);
  };
  const legacy = photos.length === 1 && photos[0].id === 0;
  const canAdd = editable && photos.length < MAX_ITEM_PHOTOS;

  return (
    <div className={cn("flex gap-3", layout === "side" ? "flex-row" : "flex-col")}>
      <div className="relative w-full max-w-[240px] aspect-square rounded-card border bg-white dark:bg-muted overflow-hidden flex items-center justify-center group">
        {current
          ? <img src={current.url} alt={`Foto ${at + 1} de ${item.name}`} className="h-full w-full object-contain" />
          : editable
            ? <button type="button" onClick={() => setAdding(true)} className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-muted/40">
                <Icon name="camera" className="h-8 w-8" /><span className="text-sm font-medium">Adicionar foto</span><span className="text-xs">até {MAX_ITEM_PHOTOS} fotos</span>
              </button>
            : <span className="flex flex-col items-center gap-1 text-muted-foreground"><Icon name="package" className="h-10 w-10 opacity-50" /><span className="text-xs">Sem foto</span></span>}
        {current && at === 0 && photos.length > 1 && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Capa</span>}
        {current && photos.length > 1 && <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">{at + 1} de {photos.length}</span>}
        {current && editable && (
          <div className="absolute right-2 top-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
            {at > 0 && !legacy && <TipButton label="Usar como capa" icon="star" disabled={busy} onClick={() => move(at, 0)} />}
            {at > 0 && !legacy && <TipButton label="Mover para a esquerda" icon="chevron-left" disabled={busy} onClick={() => move(at, at - 1)} />}
            {at < photos.length - 1 && <TipButton label="Mover para a direita" icon="chevron-right" disabled={busy} onClick={() => move(at, at + 1)} />}
            <TipButton label="Remover foto" icon="trash-2" disabled={busy} className="text-destructive" onClick={() => setConfirming(true)} />
          </div>
        )}
      </div>
      {(photos.length > 1 || (photos.length > 0 && canAdd)) && (
        <div className={cn("flex gap-2", layout === "side" ? "flex-col flex-wrap max-h-[240px]" : "flex-row flex-wrap")} role="list" aria-label="Fotos do item">
          {photos.map((photo, i) => (
            <button key={photo.id} type="button" role="listitem" aria-label={`Ver foto ${i + 1}`} aria-current={i === at} onClick={() => setIndex(i)}
              className={cn("h-11 w-11 overflow-hidden rounded-lg border-2 bg-white dark:bg-muted", i === at ? "border-primary" : "border-transparent ring-1 ring-border hover:ring-primary/50")}>
              <img src={photo.url} alt="" className="h-full w-full object-contain" />
            </button>
          ))}
          {canAdd && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label="Adicionar foto" onClick={() => setAdding(true)} className="h-11 w-11 rounded-lg border-2 border-dashed text-muted-foreground hover:border-primary hover:text-primary flex items-center justify-center">
                  <Icon name="plus" className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Adicionar foto ({photos.length} de {MAX_ITEM_PHOTOS})</TooltipContent>
            </Tooltip>
          )}
        </div>
      )}
      {current && (
        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Remover esta foto?"
          description={at === 0 && photos.length > 1 ? "Ela é a capa: a próxima foto passa a ser a capa." : "A foto sai do item."}
          onConfirm={() => { remove.mutate(current.id); setIndex(Math.max(0, at - 1)); }} />
      )}
      {adding && <AddPhotoDialog count={photos.length} sending={add.isPending} onClose={() => setAdding(false)}
        onFile={(file) => add.mutate(file, { onSuccess: (next) => { setAdding(false); setIndex(next.length - 1); } })} />}
    </div>
  );
}

// ---------------------------------------------------------------- pedir compra a partir do item

/** Quanto comprar: o que falta para o mínimo (ou o lote de reposição, se maior); 1 se não há mínimo. */
export function suggestedBuy(item: { minQuantity: number | null; reorderQuantity?: number | null; available: number }) {
  if (item.minQuantity === null || item.minQuantity === undefined) return 1;
  const missing = Math.max(0, item.minQuantity - item.available);
  if (missing <= 0) return Math.max(1, item.reorderQuantity ?? 1);
  return Math.max(missing, item.reorderQuantity ?? 0);
}

/** Abre um pedido de compra novo já com a linha do item (mesmo caminho da tela de Reposição). */
export function usePurchaseItem() {
  const navigate = useNavigate();
  return (item: Pick<StockItem, "id" | "name" | "unit" | "minQuantity" | "reorderQuantity" | "available" | "lastCost"> & { lastSupplierId?: number | null }) => {
    const draft: ReorderDraft = {
      supplierId: item.lastSupplierId ?? null,
      items: [{ description: item.name, unit: item.unit, quantity: suggestedBuy(item), unitPrice: item.lastCost ?? 0, itemId: item.id }],
    };
    try { sessionStorage.setItem(REORDER_STORAGE_KEY, JSON.stringify(draft)); } catch { return toast({ title: "Não foi possível preparar o pedido neste navegador", variant: "destructive" }); }
    navigate({ to: "/suprimentos/pedidos-de-compra/$purchaseId", params: { purchaseId: "novo" }, search: { reposicao: "1" } });
  };
}

// ---------------------------------------------------------------- painel do item na lista

/** Painel ao lado da lista de itens: fotos, números, onde está, última compra e as ações. */
export function ItemSidePanel({ itemId, onClose }: { itemId: number; onClose: () => void }) {
  const { can } = useVerify();
  const navigate = useNavigate();
  const buy = usePurchaseItem();
  const [entering, setEntering] = useState(false);
  const { data: item, isLoading, error } = useQuery({
    queryKey: [STOCK_KEYS.item, String(itemId)],
    queryFn: () => stockApi.get<ItemDetail>(`items/${itemId}`),
  });
  const { data: purchases } = useQuery({
    queryKey: [STOCK_KEYS.itemPurchases, itemId],
    queryFn: () => stockApi.get<ItemPurchase[]>(`items/${itemId}/purchases`),
    enabled: !!item,
  });
  const last = purchases?.find((p) => p.status !== "cancelado" && p.status !== "recusado");
  const canEnter = !!item && item.active && (can(PERM_MOVE) || can(PERM_ADJUST));
  const canBuy = can("create_pedidos_de_compra");
  const missing = item && item.minQuantity !== null && item.low ? Math.max(0, item.minQuantity - item.available) : 0;
  const where = item ? item.balances.slice(0, 5) : [];

  return (
    <aside aria-label="Item escolhido" className="rounded-card border bg-card p-4 flex flex-col gap-3 lg:sticky lg:top-4 self-start">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tabular-nums text-muted-foreground">{item?.code ?? "…"}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Fechar o painel" onClick={onClose}><Icon name="x" className="h-4 w-4" /></Button>
          </TooltipTrigger>
          <TooltipContent>Fechar</TooltipContent>
        </Tooltip>
      </div>
      {error && <p className="text-sm text-destructive">{errorMessage(error)}</p>}
      {isLoading && <div className="grid gap-2"><Skeleton className="h-44 w-44" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-16 w-full" /></div>}
      {item && (
        <>
          <ItemGallery item={item} editable={can(`update_${STOCK_ABILITY}`)} />
          <div>
            <h2 className="text-lg font-bold leading-tight">{item.name}</h2>
            <p className="text-xs text-muted-foreground">{[item.category ?? "Sem categoria", item.isPpe && item.category !== "EPI" && "EPI", item.requiresInspection && "inspeção", TRACKING_LABEL[item.tracking]].filter(Boolean).join(" · ")}</p>
          </div>
          {item.low && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">Abaixo do mínimo: faltam {qty(missing)} {item.unit} para chegar ao mínimo.</p>}
          <div className="grid grid-cols-4 gap-2">
            {[["Em estoque", item.inStock], ["Disponível", item.available], ["Fora", item.out], ["Mínimo", item.minQuantity]].map(([label, value]) => (
              <div key={label as string} className="rounded-lg bg-muted/60 px-2 py-1.5">
                <p className="text-[11px] text-muted-foreground">{label}</p>
                <p className={cn("font-bold tabular-nums", label === "Disponível" && item.low && "text-red-700 dark:text-red-300")}>{value === null ? "—" : qty(value as number)}</p>
              </div>
            ))}
          </div>
          {where.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Onde está</p>
              <ul className="mt-1 divide-y text-sm">
                {where.map((b) => (
                  <li key={`${b.holderType}-${b.holderId}-${b.lotId ?? 0}`} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">{b.holder}{b.lot ? ` · lote ${b.lot}` : ""}</span><span className="font-semibold tabular-nums">{qty(b.quantity)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {last && (
            <p className="text-sm text-muted-foreground">Última compra: <span className="font-semibold text-foreground">{[last.unitPrice !== null ? money(last.unitPrice) : null, last.supplier, last.date ? dateBr(last.date) : null].filter(Boolean).join(" · ")}</span></p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {canBuy && <Button type="button" size="sm" onClick={() => buy(item)}><Icon name="shopping-cart" className="h-4 w-4 mr-1" /> Pedir compra</Button>}
            {canEnter && <Button type="button" size="sm" variant="outline" onClick={() => setEntering(true)}><Icon name="package-plus" className="h-4 w-4 mr-1" /> Dar entrada</Button>}
            <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => navigate({ to: "/suprimentos/estoque/itens/$itemId", params: { itemId: String(item.id) } })}>Abrir ficha</Button>
          </div>
          {entering && <NewMovementDialog initialType="entrada" initialItemId={item.id} onClose={() => setEntering(false)} />}
        </>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------- catálogo com fotos (pedido de compra)

/**
 * Escolher itens do estoque pela foto: busca, "Abaixo do mínimo" e o quanto
 * comprar já sugerido. Quem chama decide o que fazer com cada item escolhido.
 */
export function StockCatalogDialog({ items, chosen, onToggle, onClose }: {
  items: ItemOption[]; chosen: number[]; onToggle: (item: ItemOption, quantity: number) => void; onClose: () => void;
}) {
  const [term, setTerm] = useState("");
  const [onlyLow, setOnlyLow] = useState(() => items.some(isLow));
  const lowCount = items.filter(isLow).length;
  const words = term.trim().toLowerCase();
  const rows = items
    .filter((item) => !onlyLow || isLow(item))
    .filter((item) => !words || `${item.code} ${item.label}`.toLowerCase().includes(words))
    .slice(0, 60);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Adicionar do estoque</DialogTitle>
          <DialogDescription>Escolha pela foto. O que está abaixo do mínimo já vem com a quantidade sugerida.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-1 min-w-[220px] items-center gap-2 rounded-xl border px-3 h-10">
            <Icon name="search" className="h-4 w-4 text-muted-foreground" />
            <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Buscar item do estoque..." aria-label="Buscar item do estoque" className="flex-1 bg-transparent outline-none text-sm" autoFocus />
          </label>
          <Button type="button" size="sm" variant={onlyLow ? "default" : "outline"} className="rounded-full" aria-pressed={onlyLow} onClick={() => setOnlyLow((v) => !v)}>
            <span className={cn("h-2 w-2 rounded-full mr-1.5", onlyLow ? "bg-white" : "bg-red-600")} /> Abaixo do mínimo {lowCount}
          </Button>
          {onlyLow && <Button type="button" size="sm" variant="ghost" onClick={() => setOnlyLow(false)}>Ver todos</Button>}
        </div>
        <div className="overflow-y-auto -mx-1 px-1">
          {rows.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">{onlyLow ? "Nada abaixo do mínimo." : "Nenhum item com essa busca."}</p> : (
            <ul className="grid grid-cols-2 md:grid-cols-3 gap-3 py-1">
              {rows.map((item) => {
                const inOrder = chosen.includes(item.id);
                const suggested = isLow(item) ? suggestedBuy({ minQuantity: item.minQuantity ?? null, available: item.available }) : 1;
                return (
                  <li key={item.id} className={cn("rounded-card border-2 p-3 flex flex-col gap-2", inOrder ? "border-primary bg-primary/5" : "border-border")}>
                    <ItemThumb url={item.photoUrl} name={item.label} size={96} className="mx-auto" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight line-clamp-2">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.code} · disponível {qty(item.available)}{item.minQuantity !== null && item.minQuantity !== undefined ? ` · mín. ${qty(item.minQuantity)}` : ""}</p>
                      {isLow(item) && <p className="text-xs font-semibold text-red-700 dark:text-red-400">Sugerido comprar: {qty(suggested)} {item.unit}</p>}
                    </div>
                    <Button type="button" size="sm" variant={inOrder ? "secondary" : "outline"} className="mt-auto" onClick={() => onToggle(item, suggested)}>
                      {inOrder ? <><Icon name="check" className="h-4 w-4 mr-1" /> No pedido (tirar)</> : <><Icon name="plus" className="h-4 w-4 mr-1" /> Adicionar</>}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex justify-end border-t pt-3"><Button type="button" onClick={onClose}>Pronto ({chosen.length} {chosen.length === 1 ? "item" : "itens"} do estoque)</Button></div>
      </DialogContent>
    </Dialog>
  );
}
const isLow = (item: ItemOption) => item.minQuantity !== null && item.minQuantity !== undefined && item.available < item.minQuantity;
