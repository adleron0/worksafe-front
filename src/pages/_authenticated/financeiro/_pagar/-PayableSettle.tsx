import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import CalendarPicker from "@/components/general-components/Calendar";
import { ApiError } from "@/general-interfaces/api.interface";
import { CHART_KEY, formatMoney, useBankAccounts } from "../-shared/financial";
import { PAYABLES_KEY, PAYABLES_SUMMARY_KEY, Payable } from "../-shared/payables";
import { paymentMethodOptions, todayInput } from "../_receber/-components/options";
import { CopyButton, SettleExtras } from "../-shared/ledger";
import { uploadAttachment, useRefreshLedgers } from "../-shared/attachments";

/** Baixa de conta a pagar: quando saiu, quanto, de qual conta, com o comprovante. */
export default function PayableSettle({ item, onClose }: { item: Payable; onClose: () => void }) {
  const queryClient = useQueryClient();
  const refreshLedgers = useRefreshLedgers();
  const expected = Number(item.value ?? 0);
  const [paidAt, setPaidAt] = useState(todayInput());
  const [paidValue, setPaidValue] = useState(expected);
  const [extras, setExtras] = useState({ interest: 0, fine: 0, discount: 0 });
  const changeExtras = (next: typeof extras) => { setExtras(next); setPaidValue(Math.round((expected + next.interest + next.fine - next.discount) * 100) / 100); };
  const [paymentMethod, setPaymentMethod] = useState(item.paymentMethod || "pix");
  const [observations, setObservations] = useState(item.observations ?? "");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [error, setError] = useState("");
  const { data: bankAccounts, isLoading: loadingBanks } = useBankAccounts();
  // conta de gateway só recebe do provedor: não é de onde sai pagamento
  const banks = (bankAccounts?.rows ?? []).filter((account) => account.type !== "gateway");
  const [bankChoice, setBankChoice] = useState<string | null>(null);
  const bankAccountId = bankChoice ?? String(banks.find((account) => account.isDefault)?.id ?? (banks.length === 1 ? banks[0].id : ""));

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      const fields = {
        paidAt, paidValue: String(paidValue), paymentMethod, observations, bankAccountId,
        interestValue: extras.interest ? String(extras.interest) : "", fineValue: extras.fine ? String(extras.fine) : "", discountValue: extras.discount ? String(extras.discount) : "",
      };
      for (const [key, value] of Object.entries(fields)) if (value) form.append(key, value);
      const settled = (await api.patch(`financial-payables/settle/${item.id}`, form)).data;
      // o comprovante vai para os anexos da conta, com a etiqueta Comprovante
      if (receipt) await uploadAttachment("payable", item.id, receipt, "comprovante").catch(() => toast({ title: "O pagamento foi registrado, mas o comprovante não subiu", description: "Envie de novo pelo menu ⋯ → Anexos.", variant: "destructive" }));
      return settled;
    },
    onSuccess: () => {
      toast({ title: "Pagamento registrado!", variant: "success" });
      refreshLedgers();
      for (const key of [PAYABLES_KEY, PAYABLES_SUMMARY_KEY, "financialBankBalances", CHART_KEY, "financialReports"]) queryClient.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (err: ApiError) => setError(err.response?.data?.message || "Erro desconhecido."),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!paidAt) return setError("Informe a data do pagamento");
    if (paidAt > todayInput()) return setError("A data do pagamento não pode ser futura");
    if (!paidValue || paidValue <= 0) return setError("Informe o valor pago");
    if (banks.length > 0 && !bankAccountId) return setError("Escolha a conta de onde o dinheiro saiu");
    setError("");
    mutate();
  };

  const difference = Math.round((paidValue - expected) * 100) / 100;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dar baixa</DialogTitle>
          <DialogDescription>
            {item.supplier?.name || item.employee?.name ? `${item.supplier?.name ?? item.employee?.name} — ` : ""}{item.description} — {formatMoney(expected)}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {(item.barcode || item.pixCode || item.supplier?.pixKey) && (
            <div className="text-xs rounded border p-2 text-muted-foreground flex flex-wrap items-center gap-2">
              <span>Para pagar:</span>
              {item.barcode && <CopyButton text={item.barcode} label="Linha digitável" />}
              {item.pixCode && <CopyButton text={item.pixCode} label="PIX copia e cola" />}
              {item.supplier?.pixKey && <CopyButton text={item.supplier.pixKey} label={`Chave PIX: ${item.supplier.pixKey}`} />}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="paidAt">Data do pagamento <span>*</span></Label>
              <CalendarPicker mode="natural" name="paidAt" value={paidAt} onValueChange={(_, value) => setPaidAt(value ?? "")} placeholder="dd/mm/aaaa" className="mt-1" />
            </div>
            <div>
              <Label htmlFor="paidValue">Valor pago <span>*</span></Label>
              <Input id="paidValue" name="paidValue" format="currency" value={paidValue} onValueChange={(_, value) => setPaidValue(Number(value))} className="mt-1" />
            </div>
          </div>
          <SettleExtras base={expected} extras={extras} onChange={changeExtras} />
          {difference !== 0 && paidValue > 0 && extras.interest + extras.fine + extras.discount === 0 && (
            <p className="text-xs text-muted-foreground -mt-2">
              {difference > 0 ? "Acima" : "Abaixo"} do valor da conta em {formatMoney(Math.abs(difference))}: entra como {difference > 0 ? "juros" : "desconto"}. A conta é baixada por inteiro.
            </p>
          )}
          <div>
            <Label htmlFor="paymentMethod">Forma de pagamento</Label>
            <Select name="paymentMethod" options={paymentMethodOptions} state={paymentMethod} onChange={(_, value) => setPaymentMethod(String(value))} placeholder="Selecione" modal />
          </div>
          <div>
            <Label htmlFor="bankAccountId">Conta de saída {banks.length > 0 && <span>*</span>}</Label>
            {banks.length > 0 || loadingBanks ? (
              <Select name="bankAccountId" options={banks as never[]} state={bankAccountId} isLoading={loadingBanks}
                onChange={(_, value) => setBankChoice(String(value))} placeholder="Selecione a conta" modal />
            ) : (
              <p className="text-xs text-muted-foreground mt-1">Nenhuma conta bancária cadastrada. Cadastre em Financeiro → Contas Bancárias para acompanhar o saldo.</p>
            )}
          </div>
          <div>
            <Label htmlFor="settleReceipt">Comprovante</Label>
            <div className="mt-1 flex items-center gap-3 rounded-card border border-dashed p-2 text-sm"
              onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
              onDrop={(event) => { event.preventDefault(); setReceipt(event.dataTransfer.files?.[0] ?? null); }}>
              <input id="settleReceipt" type="file" accept="application/pdf,image/*" className="hidden" onChange={(event) => setReceipt(event.target.files?.[0] ?? null)} />
              <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById("settleReceipt")?.click()}>Escolher arquivo</Button>
              <span className="min-w-0 truncate text-muted-foreground">{receipt?.name ?? "Opcional · ou solte aqui"}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Vai para os anexos da conta, com a etiqueta Comprovante.</p>
          </div>
          <div>
            <Label htmlFor="settleObservations">Observações</Label>
            <Input id="settleObservations" name="observations" type="textArea" value={observations} maxLength={500}
              onValueChange={(_, value) => setObservations(String(value))} className="mt-1" />
          </div>
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>Confirmar pagamento</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
