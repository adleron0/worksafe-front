import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import StatusBadge from "@/components/general-components/StatusBadge";
import { errorMessage, money } from "../../comercial/-shared/commercial";
import { stockApi } from "./stock";

/** Uma oferta da cotação, como o bot guardou (montar_cotacao). */
interface QuoteOffer {
  loja: string;
  preco: number;
  frete: number | null;
  total: number;
  link: string;
  titulo: string | null;
  observacao: string | null;
  conferencia: "conferido" | "link_visto" | "informado_pelo_app";
}
interface PriceQuote {
  id: number;
  description: string;
  quantity: number | null;
  offers: QuoteOffer[];
  origin: string;
  createdAt: string;
  bestPrice: number | null;
  lastCost: number | null;
}

const CHECK: Record<QuoteOffer["conferencia"], { text: string; tone: "success" | "warning" | "neutral" }> = {
  conferido: { text: "Preço conferido", tone: "success" },
  link_visto: { text: "Confirmar preço", tone: "warning" },
  informado_pelo_app: { text: "Informado", tone: "neutral" },
};

const hostOf = (link: string) => {
  try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return link; }
};
const when = (value: string) => new Date(value).toLocaleDateString("pt-BR");

/** Cotações de preço na internet feitas pelos bots para este item (as mais novas primeiro). */
export function ItemPriceQuotes({ itemId }: { itemId: number }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["stockItemPriceQuotes", itemId], queryFn: () => stockApi.get<PriceQuote[]>(`items/${itemId}/price-quotes`) });
  if (error) return <p className="text-destructive text-sm">Erro: {errorMessage(error)}</p>;
  if (isLoading) return <Skeleton className="h-32 w-full" />;
  const rows = data ?? [];
  return (
    <section className="rounded-card border bg-card p-4">
      <h2 className="font-semibold">Cotações na internet</h2>
      <p className="text-xs text-muted-foreground">Montadas pelo Diego com loja, preço e link. Preço de internet muda: confira antes de comprar.</p>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhuma cotação ainda.</p> : (
        <div className="mt-3 grid gap-3">
          {rows.map((quote) => (
            <div key={quote.id} className="rounded-md border">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-3 py-2 text-sm">
                <span className="font-medium tabular-nums">{when(quote.createdAt)}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{quote.description}{quote.quantity ? ` · ${quote.quantity.toLocaleString("pt-BR")} un.` : ""}</span>
                {quote.bestPrice !== null && <span className="tabular-nums">Menor: <span className="font-semibold">{money(quote.bestPrice)}</span></span>}
                {quote.lastCost !== null && <span className="text-xs text-muted-foreground tabular-nums">Última compra {money(quote.lastCost)}</span>}
              </div>
              <ul className="divide-y text-sm">
                {quote.offers.map((offer, index) => (
                  <li key={`${quote.id}-${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <span className="w-5 text-xs text-muted-foreground tabular-nums">{index + 1}º</span>
                    <div className="min-w-0 flex-1">
                      <a href={offer.link} target="_blank" rel="noopener noreferrer nofollow" className="font-medium hover:underline">{offer.loja}</a>
                      <span className="ml-2 text-xs text-muted-foreground">{hostOf(offer.link)}</span>
                      {(offer.titulo || offer.observacao) && <p className="truncate text-xs text-muted-foreground">{[offer.titulo, offer.observacao].filter(Boolean).join(" · ")}</p>}
                    </div>
                    <StatusBadge tone={CHECK[offer.conferencia]?.tone ?? "neutral"} pulse={false}>{CHECK[offer.conferencia]?.text ?? "—"}</StatusBadge>
                    <span className="text-right tabular-nums">
                      <span className="font-medium">{money(offer.preco)}</span>
                      <span className="block text-xs text-muted-foreground">{offer.frete === null ? "frete não informado" : `+ ${money(offer.frete)} de frete`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
