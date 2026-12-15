"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Wspólne okno potwierdzenia w aplikacji — zamiast okienka przeglądarki
// (window.confirm). Użycie:
//
//   const confirm = useConfirm();
//   if (!(await confirm({ message: "Usunąć konto?", destructive: true }))) return;
//
// Zamiast obiektu można podać samą treść (string). Znaki nowej linii w treści są zachowane.

export type ConfirmOptions = {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // Czerwony przycisk potwierdzenia — dla operacji nieodwracalnych.
  destructive?: boolean;
};

type ConfirmFn = (options: string | ConfirmOptions) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn | null>(null);

// Pytanie „z czyjej inicjatywy?” przy odwołaniu / przełożeniu wizyty: null = personel zrezygnował.
export type ChangeInitiatorChoice = "PATIENT" | "CLINIC";
export type AskInitiatorFn = (kind: "cancel" | "reschedule") => Promise<ChangeInitiatorChoice | null>;
const InitiatorContext = React.createContext<AskInitiatorFn | null>(null);

type Pending = ConfirmOptions & { resolve: (value: boolean) => void };

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState<Pending | null>(null);
  // Ref, bo zamknięcie okna (Esc, kliknięcie obok) ma zawsze rozstrzygnąć obietnicę.
  const pendingRef = React.useRef<Pending | null>(null);
  pendingRef.current = pending;

  const confirm = React.useCallback<ConfirmFn>((options) => {
    const normalized: ConfirmOptions = typeof options === "string" ? { message: options } : options;
    return new Promise<boolean>((resolve) => {
      // Gdyby poprzednie okno było jeszcze otwarte — uznajemy je za anulowane.
      pendingRef.current?.resolve(false);
      setPending({ ...normalized, resolve });
    });
  }, []);

  const [initiatorPending, setInitiatorPending] = React.useState<{
    kind: "cancel" | "reschedule";
    resolve: (value: ChangeInitiatorChoice | null) => void;
  } | null>(null);
  const initiatorRef = React.useRef(initiatorPending);
  initiatorRef.current = initiatorPending;
  const askInitiator = React.useCallback<AskInitiatorFn>((kind) => {
    return new Promise<ChangeInitiatorChoice | null>((resolve) => {
      initiatorRef.current?.resolve(null);
      setInitiatorPending({ kind, resolve });
    });
  }, []);
  function closeInitiator(result: ChangeInitiatorChoice | null) {
    const current = initiatorRef.current;
    setInitiatorPending(null);
    current?.resolve(result);
  }

  function close(result: boolean) {
    const current = pendingRef.current;
    setPending(null);
    current?.resolve(result);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      <InitiatorContext.Provider value={askInitiator}>
      {children}
      <Dialog open={pending !== null} onOpenChange={(open) => (!open ? close(false) : undefined)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{pending?.title ?? "Potwierdź"}</DialogTitle>
          </DialogHeader>
          <p className="whitespace-pre-line text-sm text-zinc-600 dark:text-zinc-300">{pending?.message}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => close(false)}>
              {pending?.cancelLabel ?? "Anuluj"}
            </Button>
            <Button
              variant={pending?.destructive ? "destructive" : "default"}
              onClick={() => close(true)}
              autoFocus
            >
              {pending?.confirmLabel ?? "Potwierdź"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={initiatorPending !== null} onOpenChange={(open) => (!open ? closeInitiator(null) : undefined)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {initiatorPending?.kind === "reschedule" ? "Kto zainicjował przełożenie wizyty?" : "Kto zainicjował odwołanie wizyty?"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Zmiana z inicjatywy pacjenta wlicza się do jego statystyk odwołań i przełożeń. Zmiana z inicjatywy kliniki nie jest wliczana.
          </p>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => closeInitiator(null)}>
              Anuluj
            </Button>
            <Button variant="outline" onClick={() => closeInitiator("CLINIC")}>
              Klinika
            </Button>
            <Button onClick={() => closeInitiator("PATIENT")} autoFocus>
              Pacjent
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </InitiatorContext.Provider>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = React.useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within ConfirmProvider");
  return ctx;
}

export function useAskInitiator(): AskInitiatorFn {
  const ctx = React.useContext(InitiatorContext);
  if (!ctx) throw new Error("useAskInitiator must be used within ConfirmProvider");
  return ctx;
}
