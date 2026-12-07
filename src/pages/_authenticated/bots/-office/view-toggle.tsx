import { Link } from "@tanstack/react-router";
import Icon from "@/components/general-components/Icon";

/** Como a pessoa prefere ver a equipe de bots: a tela clássica (cartões) ou o escritório 3D. Fica neste navegador. */
export const TEAM_VIEW_KEY = "bots.equipe.visao";
export type TeamView = "classico" | "escritorio";

export function storedTeamView(): TeamView {
  try {
    return localStorage.getItem(TEAM_VIEW_KEY) === "escritorio" ? "escritorio" : "classico";
  } catch {
    return "classico";
  }
}
export const rememberTeamView = (view: TeamView) => {
  try { localStorage.setItem(TEAM_VIEW_KEY, view); } catch { /* sem armazenamento: vale só nesta visita */ }
};

/** Seletor Clássico | Escritório, no topo das duas telas da equipe. */
export function TeamViewToggle({ current, className = "" }: { current: TeamView; className?: string }) {
  const item = (view: TeamView, label: string, icon: string, to: "/bots/equipe" | "/bots/escritorio") => {
    const active = view === current;
    return (
      <Link
        to={to}
        onClick={() => rememberTeamView(view)}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
      >
        <Icon name={icon} className="h-3.5 w-3.5" /> {label}
      </Link>
    );
  };
  return (
    <div className={`flex w-fit gap-1 rounded-lg bg-muted p-1 ${className}`} role="group" aria-label="Como ver a equipe">
      {item("classico", "Clássico", "layout-grid", "/bots/equipe")}
      {item("escritorio", "Escritório", "building-2", "/bots/escritorio")}
    </div>
  );
}
