import { createFileRoute } from "@tanstack/react-router";
import { OfficeView } from "../-office/office-view";

export const Route = createFileRoute("/_authenticated/bots/_bots/escritorio")({
  component: OfficeView,
});
