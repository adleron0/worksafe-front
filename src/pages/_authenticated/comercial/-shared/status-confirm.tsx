import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import SlideConfirm from "@/components/general-components/SlideConfirm";

/**
 * A API não trava por situação: quando a mudança tem algo a avisar (validade vencida,
 * total zerado, venda que vai junto...), ela responde 409 com `needsConfirm` e a lista
 * de avisos. A tela mostra os avisos e, confirmando, manda de novo com `force`.
 */
export const confirmWarnings = (err: unknown): string[] | null => {
  const response = (err as { response?: { status?: number; data?: { needsConfirm?: boolean; warnings?: string[] } } })?.response;
  return response?.status === 409 && response.data?.needsConfirm ? response.data.warnings ?? [] : null;
};

export function WarningsConfirm({ title, warnings, pending, onConfirm, onClose }: {
  title: string; warnings: string[]; pending?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Nada disso impede: confira e confirme se quiser seguir.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-2"><Icon name="triangle-alert" className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span>{warning}</span></li>
          ))}
        </ul>
        <SlideConfirm label="Deslize para seguir mesmo assim" pending={pending} onConfirm={onConfirm} />
        <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
      </DialogContent>
    </Dialog>
  );
}
