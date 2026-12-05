import { createFileRoute, redirect } from "@tanstack/react-router";

/** A lista de CNPJs virou a aba "CNPJs" da tela Empresa. */
export const Route = createFileRoute("/_authenticated/empresa/cnpjs")({
  beforeLoad: () => { throw redirect({ to: "/empresa", search: { aba: "cnpjs" } }); },
});
