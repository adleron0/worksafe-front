import { createFileRoute, redirect } from "@tanstack/react-router";

/** "medicoes" no breadcrumb: os boletins ficam na própria venda. */
export const Route = createFileRoute("/_authenticated/comercial/_contratos/contratos_/$contractId_/medicoes/")({
  beforeLoad: ({ params }) => { throw redirect({ to: "/comercial/contratos/$contractId", params: { contractId: params.contractId } }); },
});
