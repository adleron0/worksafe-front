import { createFileRoute, redirect } from "@tanstack/react-router";

/** Endereço antigo: as etapas do funil agora ficam na configuração do Comercial. */
export const Route = createFileRoute("/_authenticated/comercial/_propostas/propostas_/etapas")({
  beforeLoad: () => { throw redirect({ to: "/comercial/etapas", replace: true }); },
});
