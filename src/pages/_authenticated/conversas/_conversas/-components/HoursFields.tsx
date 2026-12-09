import { Label } from "@/components/ui/label";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import { cn } from "@/lib/utils";
import { DAYS } from "../../-shared/chat";

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`).map((t) => ({ id: t, name: t }));

export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <div className="mt-1"><Select name={label} options={TIMES} state={value} searchable onChange={(_, next) => onChange(String(next))} /></div>
    </div>
  );
}

/** Dias da semana + começa/termina (horário do número, do setor e da condição da trilha). */
export function HoursFields({ value, onChange }: { value: { dias: number[]; inicio: string; fim: string }; onChange: (patch: Partial<{ dias: number[]; inicio: string; fim: string }>) => void }) {
  return (
    <>
      <div className="grid max-w-md grid-cols-7 gap-1">
        {DAYS.map((label, day) => {
          const on = value.dias.includes(day);
          return (
            <button key={label} type="button" aria-pressed={on} onClick={() => onChange({ dias: on ? value.dias.filter((d) => d !== day) : [...value.dias, day].sort() })}
              className={cn("h-9 min-w-0 cursor-pointer rounded-lg border text-xs font-medium transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{label}</button>
          );
        })}
      </div>
      <div className="grid gap-4 sm:max-w-sm sm:grid-cols-2">
        <TimeField label="Começa às" value={value.inicio} onChange={(inicio) => onChange({ inicio })} />
        <TimeField label="Termina às" value={value.fim} onChange={(fim) => onChange({ fim })} />
      </div>
    </>
  );
}

/** Escolha entre poucas opções em cartões (ícone, nome, explicação). */
export function ChoiceCards<T extends string>({ value, options, onChange, columns = 2 }: { value: T; options: { id: T; name: string; description: string; icon: string; tag?: string }[]; onChange: (value: T) => void; columns?: 2 | 3 }) {
  return (
    <div className="@container"><div className={cn("grid gap-2", columns === 3 ? "@2xl:grid-cols-3" : "@lg:grid-cols-2")}>
      {options.map((option) => {
        const on = value === option.id;
        return (
          <button key={option.id} type="button" aria-pressed={on} onClick={() => onChange(option.id)}
            className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-all", on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-foreground/20 hover:bg-muted/40")}>
            <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              <Icon name={option.icon} className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium">{option.name}{option.tag && <span className="rounded-full bg-primary/12 px-1.5 text-[10px] font-semibold text-primary">{option.tag}</span>}</span>
              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{option.description}</span>
            </span>
          </button>
        );
      })}
    </div></div>
  );
}
