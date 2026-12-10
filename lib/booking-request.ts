// Zapis wizyty przez personel: gdy serwer zgłasza kolizję, pytamy i wysyłamy ponownie z force.
type Confirm = (options: { title: string; message: string; confirmLabel: string }) => Promise<boolean>;

export async function sendBooking(confirm: Confirm, url: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
  const send = async (payload: Record<string, unknown>) => {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const out = await res.json().catch(() => ({}));
    return { res, out };
  };
  const first = await send(body);
  if (!first.out?.needsConfirm) return { ...first, cancelled: false };
  const accepted = await confirm({
    title: "Termin z kolizją",
    message: (first.out.warnings as string[]).join("\n"),
    confirmLabel: "Umów mimo to",
  });
  if (!accepted) return { ...first, cancelled: true };
  return { ...(await send({ ...body, force: true })), cancelled: false };
}
