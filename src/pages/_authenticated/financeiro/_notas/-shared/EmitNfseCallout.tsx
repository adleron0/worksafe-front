import { useNavigate } from "@tanstack/react-router";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import { Button } from "@/components/ui/button";
import { useFiscalSettings } from "./fiscal";

export type NfseOrigin =
  | { kind: "installments"; contractId: number; installmentIds: number[] }
  | { kind: "measurement"; contractId: number; measurementId: number }
  | { kind: "rental"; contractId: number; rentalId: number };

/** Parâmetros da tela de nota nova para uma origem (parcela, boletim de obra, OL). */
export const originSearch = (origin: NfseOrigin) => ({
  origem: origin.kind,
  contrato: String(origin.contractId),
  ...(origin.kind === "installments" ? { parcelas: origin.installmentIds.join(",") } : {}),
  ...(origin.kind === "measurement" ? { boletim: String(origin.measurementId) } : {}),
  ...(origin.kind === "rental" ? { ol: String(origin.rentalId) } : {}),
});

/** Quem pode emitir NFS-e pelo sistema vê a escolha "Emitir NFS-e" × "Já emiti fora". */
export function useCanEmitNfse() {
  const { can } = useVerify();
  return can("emitir_nfse");
}

/**
 * No faturamento (parcela, boletim, medição de locação), dois caminhos separados:
 * o principal é emitir a NFS-e pelo sistema (a nota abre preenchida e, quando é
 * autorizada, o faturamento acontece sozinho com o número dela); o secundário é
 * "Já emiti fora", que mostra o formulário para registrar o número.
 * Com `onExternal`, a tela só mostra o formulário depois dessa escolha.
 */
export default function EmitNfseCallout({ origin, onLeave, external = false, onExternal }: {
  origin: NfseOrigin; onLeave?: () => void;
  /** a pessoa escolheu "Já emiti fora" (o formulário está à mostra) */
  external?: boolean;
  onExternal?: (external: boolean) => void;
}) {
  const { can } = useVerify();
  const navigate = useNavigate();
  const { data: settings } = useFiscalSettings(can("emitir_nfse") && origin.kind === "rental");
  if (!can("emitir_nfse")) return null;
  // locação: até a data configurada, a nota é opcional
  const today = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const rentalFrom = settings?.rentalNfseFrom ? settings.rentalNfseFrom.slice(0, 10) : null;
  const rentalNote = origin.kind === "rental"
    ? rentalFrom && rentalFrom <= today ? "Locação com NFS-e obrigatória (código 99.04.01)." : `NFS-e de locação ainda opcional${rentalFrom ? ` (obrigatória a partir de ${rentalFrom.split("-").reverse().join("/")})` : ""}.`
    : null;
  const emit = () => { onLeave?.(); navigate({ to: "/financeiro/notas/nova", search: originSearch(origin) as never }); };
  if (onExternal && external) {
    return (
      <div className="rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="min-w-0"><Icon name="file-check" className="w-4 h-4 inline mr-1.5 -mt-0.5" />Nota emitida fora do sistema: registre o número abaixo.</p>
        <Button type="button" size="sm" variant="link" className="h-auto px-0" onClick={() => onExternal(false)}>Prefiro emitir pelo sistema</Button>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-primary/40 bg-primary-soft px-3 py-3 grid gap-2">
      <div className="text-sm min-w-0">
        <p className="font-semibold flex items-center gap-1.5"><Icon name="file-badge" className="w-4 h-4" /> Emitir a NFS-e pelo sistema</p>
        <p className="text-xs text-muted-foreground">A nota abre preenchida com o cliente, o valor e as retenções. Autorizada, o faturamento é feito sozinho.</p>
        {rentalNote && <p className="text-xs font-medium mt-0.5">{rentalNote}</p>}
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <Button type="button" size="sm" onClick={emit}><Icon name="file-badge" className="w-4 h-4 mr-1" /> Emitir NFS-e</Button>
        {onExternal && <Button type="button" size="sm" variant="outline" onClick={() => onExternal(true)}>Já emiti fora: registrar o número</Button>}
      </div>
    </div>
  );
}
