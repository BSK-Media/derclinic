// Treści wiadomości e-mail. Czyste funkcje (bez bazy i bez next/headers):
// dostają gotowe dane i zwracają temat, HTML oraz wersję tekstową.
// Każda wartość pochodząca od użytkownika przechodzi przez escapeHtml.

export type EmailContent = { subject: string; html: string; text: string };

export type AppointmentEmailData = {
  patientName: string;
  serviceName: string;
  specialistName: string;
  locationName: string | null;
  startsAt: Date;
  // Link do zgody na zabieg — tylko gdy zgoda jest jeszcze niepodpisana.
  consentUrl?: string | null;
  // Link do płatności — tylko gdy zaliczka / przedpłata nie została jeszcze opłacona.
  paymentUrl?: string | null;
};

/** Wyróżniony blok o obowiązku podpisania zgody (w mailach o wizycie). */
function consentCallout(url: string) {
  return {
    title: "Wymagana podpisana zgoda na zabieg",
    text: "Aby rezerwacja była ważna, podpisz zgodę na zabieg elektronicznie (np. podpisem zaufanym) i wgraj ją do systemu najpóźniej do chwili rozpoczęcia zabiegu. Niepodpisanie zgody skutkuje anulowaniem rezerwacji i utratą zaliczki.",
    button: { label: "Pobierz i podpisz zgodę", url },
  };
}

const BRAND = "DerClinic";
const ACCENT = "#7C3AED";

/**
 * Adres logo w mailach — musi być bezwzględny i publiczny (klient poczty
 * pobiera obraz z internetu). PNG, bo WebP nie działa w Outlooku.
 */
function logoUrl() {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "https://app.derclinic.pl").replace(/\/+$/, "");
  return `${base}/icons/icon-192.png`;
}

/** Fioletowy pasek na górze każdej wiadomości: logo po lewej i nazwa. */
function headerRow() {
  return `<tr><td style="background:${ACCENT};padding:14px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px;vertical-align:middle;"><img src="${logoUrl()}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:22px;border:0;background:#ffffff;"></td>
<td style="vertical-align:middle;color:#ffffff;font-size:18px;font-weight:700;">${BRAND}</td>
</tr></table>
</td></tr>`;
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Np. "wtorek, 6 października 2026, godz. 14:30" (czas warszawski). */
export function formatAppointmentDate(date: Date) {
  const day = date.toLocaleDateString("pl-PL", {
    timeZone: "Europe/Warsaw",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("pl-PL", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, godz. ${time}`;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "";
}

function greeting(name: string) {
  const first = firstName(name);
  return first ? `Dzień dobry, ${first}!` : "Dzień dobry!";
}

type Row = [label: string, value: string];

function layout(input: {
  heading: string;
  paragraphs: string[];
  rows?: Row[];
  button?: { label: string; url: string };
  // Drugi przycisk obok głównego (w wersji tekstowej — osobna linia).
  secondaryButton?: { label: string; url: string };
  callout?: { title: string; text: string; button?: { label: string; url: string } };
  footnote?: string;
}): { html: string; text: string } {
  const calloutHtml = input.callout
    ? `<div style="margin:20px 0;padding:16px;border:2px solid #f59e0b;border-radius:12px;background:#fffbeb;"><p style="margin:0 0 6px;color:#92400e;font-size:15px;font-weight:700;">⚠ ${escapeHtml(input.callout.title)}</p><p style="margin:0;color:#78350f;font-size:14px;line-height:1.5;">${escapeHtml(input.callout.text)}</p>${
        input.callout.button
          ? `<p style="margin:14px 0 0;"><a href="${escapeHtml(input.callout.button.url)}" style="display:inline-block;background:#f59e0b;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:10px;">${escapeHtml(input.callout.button.label)}</a></p>`
          : ""
      }</div>`
    : "";
  const rowsHtml = input.rows?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:20px 0;border-collapse:collapse;">${input.rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 0;border-bottom:1px solid #e4e4e7;color:#71717a;font-size:14px;width:38%;">${escapeHtml(label)}</td><td style="padding:8px 0;border-bottom:1px solid #e4e4e7;color:#18181b;font-size:14px;font-weight:600;">${escapeHtml(value)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const secondaryHtml = input.secondaryButton
    ? `<a href="${escapeHtml(input.secondaryButton.url)}" style="display:inline-block;margin:0 0 8px 8px;background:#ffffff;color:${ACCENT};text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border:2px solid ${ACCENT};border-radius:10px;">${escapeHtml(input.secondaryButton.label)}</a>`
    : "";
  const buttonHtml = input.button
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(input.button.url)}" style="display:inline-block;margin:0 0 8px 0;background:${ACCENT};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">${escapeHtml(input.button.label)}</a>${secondaryHtml}</p>`
    : "";
  const footnoteHtml = input.footnote
    ? `<p style="margin:16px 0 0;color:#71717a;font-size:13px;line-height:1.5;">${escapeHtml(input.footnote)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="pl">
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
${headerRow()}
<tr><td style="padding:28px;">
<h1 style="margin:0 0 16px;color:#18181b;font-size:20px;line-height:1.3;">${escapeHtml(input.heading)}</h1>
${input.paragraphs.map((p) => `<p style="margin:0 0 12px;color:#3f3f46;font-size:15px;line-height:1.6;">${escapeHtml(p)}</p>`).join("\n")}
${rowsHtml}
${calloutHtml}
${buttonHtml}
${footnoteHtml}
</td></tr>
<tr><td style="padding:16px 28px;background:#fafafa;color:#a1a1aa;font-size:12px;line-height:1.5;">Wiadomość wysłana automatycznie przez system ${BRAND}.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    input.heading,
    "",
    ...input.paragraphs,
    ...(input.rows?.length ? ["", ...input.rows.map(([label, value]) => `${label}: ${value}`)] : []),
    ...(input.callout
      ? [
          "",
          `UWAGA: ${input.callout.title}`,
          input.callout.text,
          ...(input.callout.button ? [`${input.callout.button.label}: ${input.callout.button.url}`] : []),
        ]
      : []),
    ...(input.button ? ["", `${input.button.label}: ${input.button.url}`] : []),
    ...(input.secondaryButton ? [`${input.secondaryButton.label}: ${input.secondaryButton.url}`] : []),
    ...(input.footnote ? ["", input.footnote] : []),
    "",
    `Wiadomość wysłana automatycznie przez system ${BRAND}.`,
  ].join("\n");

  return { html, text };
}

function appointmentRows(data: AppointmentEmailData): Row[] {
  return [
    ["Zabieg", data.serviceName],
    ["Termin", formatAppointmentDate(data.startsAt)],
    ["Specjalista", data.specialistName],
    ...(data.locationName ? ([["Lokalizacja", data.locationName]] as Row[]) : []),
  ];
}

function panelButton(baseUrl: string) {
  return { label: "Otwórz panel klienta", url: `${baseUrl}/panel-klienta` };
}

export function bookingConfirmationEmail(data: AppointmentEmailData, baseUrl: string): EmailContent {
  return {
    subject: `Potwierdzenie wizyty — ${BRAND}`,
    ...layout({
      heading: "Twoja wizyta jest umówiona",
      paragraphs: [greeting(data.patientName), "Potwierdzamy rezerwację wizyty. Poniżej szczegóły:"],
      rows: appointmentRows(data),
      callout: data.consentUrl ? consentCallout(data.consentUrl) : undefined,
      button: data.paymentUrl ? { label: "Opłać rezerwację", url: data.paymentUrl } : panelButton(baseUrl),
      footnote: data.paymentUrl
        ? "Rezerwacja wymaga opłacenia zaliczki lub przedpłaty (BLIK lub przelew) — kliknij przycisk, aby wybrać metodę płatności."
        : "Jeśli nie możesz przyjść w tym terminie, skontaktuj się z nami jak najwcześniej.",
    }),
  };
}

export function appointmentChangedEmail(
  data: AppointmentEmailData,
  previousStartsAt: Date,
  baseUrl: string,
): EmailContent {
  const moved = previousStartsAt.getTime() !== data.startsAt.getTime();
  return {
    subject: `Zmiana w Twojej wizycie — ${BRAND}`,
    ...layout({
      heading: moved ? "Zmienił się termin Twojej wizyty" : "Zmieniły się szczegóły Twojej wizyty",
      paragraphs: [greeting(data.patientName), "Wprowadziliśmy zmianę w Twojej wizycie. Aktualne szczegóły:"],
      rows: [
        ...appointmentRows(data),
        ...(moved ? ([["Poprzedni termin", formatAppointmentDate(previousStartsAt)]] as Row[]) : []),
      ],
      callout: data.consentUrl ? consentCallout(data.consentUrl) : undefined,
      button: panelButton(baseUrl),
      footnote: "Jeśli nowy termin Ci nie odpowiada, skontaktuj się z nami.",
    }),
  };
}

export function appointmentCanceledEmail(data: AppointmentEmailData, baseUrl: string): EmailContent {
  return {
    subject: `Wizyta odwołana — ${BRAND}`,
    ...layout({
      heading: "Twoja wizyta została odwołana",
      paragraphs: [greeting(data.patientName), "Informujemy, że poniższa wizyta została odwołana:"],
      rows: appointmentRows(data),
      button: { label: "Umów nowy termin", url: `${baseUrl}/book` },
      secondaryButton: panelButton(baseUrl),
      footnote: "Jeśli to pomyłka albo chcesz ustalić inny termin, skontaktuj się z nami.",
    }),
  };
}

export function consentReminderEmail(data: AppointmentEmailData, consentUrl: string, baseUrl: string): EmailContent {
  return {
    subject: `Podpisz zgodę na zabieg — ${BRAND}`,
    ...layout({
      heading: "Zgoda na zabieg czeka na podpis",
      paragraphs: [
        greeting(data.patientName),
        "Do Twojej wizyty brakuje podpisanej zgody na zabieg. Jest obowiązkowa — podpisz ją i wgraj do systemu najpóźniej do chwili rozpoczęcia zabiegu.",
      ],
      rows: appointmentRows(data),
      callout: consentCallout(consentUrl),
      button: panelButton(baseUrl),
    }),
  };
}

export function consentCanceledEmail(data: AppointmentEmailData, baseUrl: string): EmailContent {
  return {
    subject: `Rezerwacja anulowana — brak zgody na zabieg — ${BRAND}`,
    ...layout({
      heading: "Rezerwacja została anulowana",
      paragraphs: [
        greeting(data.patientName),
        "Zgoda na zabieg nie została podpisana do chwili rozpoczęcia zabiegu, dlatego rezerwacja została anulowana, a wpłacona zaliczka przepadła — zgodnie z informacją przekazaną przy rezerwacji.",
      ],
      rows: appointmentRows(data),
      button: { label: "Umów nowy termin", url: `${baseUrl}/book` },
      footnote: "Jeśli uważasz, że to pomyłka, skontaktuj się z nami.",
    }),
  };
}

export function paymentDecisionEmail(
  data: AppointmentEmailData & { amountText: string; reference: string },
  confirmed: boolean,
  rejectionReason: string | null,
  payUrl: string,
  baseUrl: string,
): EmailContent {
  return {
    subject: confirmed ? `Płatność potwierdzona — ${BRAND}` : `Płatność odrzucona — ${BRAND}`,
    ...layout({
      heading: confirmed ? "Płatność potwierdzona" : "Nie udało się potwierdzić płatności",
      paragraphs: [
        greeting(data.patientName),
        confirmed
          ? "Zaksięgowaliśmy Twoją wpłatę za wizytę. Dziękujemy!"
          : `Nie mogliśmy potwierdzić Twojej wpłaty.${rejectionReason ? ` Powód: ${rejectionReason}` : ""} Sprawdź dane przelewu i zgłoś płatność ponownie.`,
      ],
      rows: [["Kwota", data.amountText], ["Tytuł płatności", data.reference], ...appointmentRows(data)],
      button: confirmed ? panelButton(baseUrl) : { label: "Zapłać ponownie", url: payUrl },
    }),
  };
}

export function appointmentReminderEmail(data: AppointmentEmailData, baseUrl: string): EmailContent {
  return {
    subject: `Przypomnienie o jutrzejszej wizycie — ${BRAND}`,
    ...layout({
      heading: "Przypominamy o jutrzejszej wizycie",
      paragraphs: [greeting(data.patientName), "Jutro masz u nas umówioną wizytę:"],
      rows: appointmentRows(data),
      callout: data.consentUrl ? consentCallout(data.consentUrl) : undefined,
      button: panelButton(baseUrl),
      footnote: "Jeśli nie możesz przyjść, daj nam znać jak najwcześniej.",
    }),
  };
}

export function staffNewBookingEmail(data: AppointmentEmailData, baseUrl: string): EmailContent {
  return {
    subject: `Nowa rezerwacja online: ${data.patientName} — ${formatAppointmentDate(data.startsAt)}`,
    ...layout({
      heading: "Nowa rezerwacja online",
      paragraphs: ["Klient umówił wizytę przez stronę rezerwacji."],
      rows: [["Klient", data.patientName], ...appointmentRows(data)],
      button: { label: "Otwórz listę wizyt", url: `${baseUrl}/admin/visits` },
    }),
  };
}

export function staffDataChangeRequestEmail(
  data: { patientName: string; fieldLabel: string },
  baseUrl: string,
): EmailContent {
  return {
    subject: `Prośba o zmianę danych: ${data.patientName}`,
    ...layout({
      heading: "Klient prosi o zmianę danych",
      paragraphs: [
        "W panelu klienta złożono prośbę o zmianę danych. Szczegóły i decyzja (akceptacja albo odrzucenie) są w panelu.",
      ],
      rows: [
        ["Klient", data.patientName],
        ["Zmieniane pole", data.fieldLabel],
      ],
      button: { label: "Otwórz pacjentów", url: `${baseUrl}/admin/patients` },
    }),
  };
}

export function staffImageConsentRevocationEmail(
  data: { patientName: string; serviceName: string; startsAt: Date },
  baseUrl: string,
): EmailContent {
  return {
    subject: `Prośba o cofnięcie zgody na wizerunek: ${data.patientName}`,
    ...layout({
      heading: "Klient prosi o cofnięcie zgody na wizerunek",
      paragraphs: [
        "W panelu klienta złożono prośbę o cofnięcie zgody na wykorzystanie wizerunku. Zaakceptuj albo odrzuć ją w panelu.",
      ],
      rows: [
        ["Klient", data.patientName],
        ["Zabieg", data.serviceName],
        ["Termin", formatAppointmentDate(data.startsAt)],
      ],
      button: { label: "Otwórz prośby", url: `${baseUrl}/admin/patients/image-consent-requests` },
    }),
  };
}

export function imageConsentDecisionEmail(
  data: {
    patientName: string;
    serviceName: string;
    startsAt: Date;
    approved: boolean;
    rejectionReason?: string | null;
  },
  baseUrl: string,
): EmailContent {
  return {
    subject: data.approved
      ? `Cofnięto zgodę na wizerunek — ${BRAND}`
      : `Prośba o cofnięcie zgody na wizerunek — ${BRAND}`,
    ...layout({
      heading: data.approved ? "Zgoda na wizerunek została cofnięta" : "Prośba o cofnięcie zgody została odrzucona",
      paragraphs: [
        greeting(data.patientName),
        data.approved
          ? "Zaakceptowaliśmy Twoją prośbę — zgoda na wykorzystanie wizerunku przy poniższym zabiegu została cofnięta."
          : "Nie mogliśmy zrealizować Twojej prośby o cofnięcie zgody na wykorzystanie wizerunku przy poniższym zabiegu.",
        ...(!data.approved && data.rejectionReason ? [`Powód: ${data.rejectionReason}`] : []),
      ],
      rows: [
        ["Zabieg", data.serviceName],
        ["Termin", formatAppointmentDate(data.startsAt)],
      ],
      button: { label: "Otwórz panel klienta", url: `${baseUrl}/panel-klienta?tab=consents` },
      footnote: data.approved ? undefined : "W razie pytań skontaktuj się z nami.",
    }),
  };
}

/**
 * Newsletter: treść napisana w edytorze (już oczyszczona) w ramce DerClinic,
 * z linkiem do wypisania się w stopce — wymaganym przy wiadomościach marketingowych.
 */
export function newsletterEmail(data: {
  subject: string;
  preheader?: string | null;
  bodyHtml: string;
  bodyText: string;
  unsubscribeUrl: string;
  panelUrl: string;
}): EmailContent {
  const preheader = data.preheader?.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(data.preheader.trim())}</div>`
    : "";
  const html = `<!doctype html>
<html lang="pl">
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
${preheader}
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
${headerRow()}
<tr><td style="padding:28px;color:#3f3f46;font-size:15px;line-height:1.6;">${data.bodyHtml}</td></tr>
<tr><td style="padding:16px 28px;background:#fafafa;color:#a1a1aa;font-size:12px;line-height:1.6;">
Otrzymujesz tę wiadomość, bo wyraziłaś/eś zgodę na informacje marketingowe od ${BRAND}.
<a href="${escapeHtml(data.unsubscribeUrl)}" style="color:#71717a;">Wypisz się z newslettera</a>
· <a href="${escapeHtml(data.panelUrl)}" style="color:#71717a;">Ustawienia zgód w panelu klienta</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    data.bodyText,
    "",
    "---",
    `Otrzymujesz tę wiadomość, bo wyraziłaś/eś zgodę na informacje marketingowe od ${BRAND}.`,
    `Wypisz się z newslettera: ${data.unsubscribeUrl}`,
  ].join("\n");
  return { subject: data.subject, html, text };
}

export function passwordResetEmail(data: { patientName: string; resetUrl: string }): EmailContent {
  return {
    subject: `Reset hasła — ${BRAND}`,
    ...layout({
      heading: "Ustaw nowe hasło",
      paragraphs: [
        greeting(data.patientName),
        "Otrzymaliśmy prośbę o zresetowanie hasła do panelu klienta. Link poniżej jest ważny przez godzinę.",
      ],
      button: { label: "Ustaw nowe hasło", url: data.resetUrl },
      footnote: "Jeśli to nie Ty prosiłaś/eś o reset hasła, zignoruj tę wiadomość — hasło się nie zmieni.",
    }),
  };
}

export function linkVisitsCodeEmail(data: { patientName: string; code: string }): EmailContent {
  return {
    subject: `Kod do połączenia wizyt z kontem — ${BRAND}`,
    ...layout({
      heading: "Połącz wcześniejsze wizyty z kontem",
      paragraphs: [
        greeting(data.patientName),
        `Twój kod: ${data.code}`,
        "Wpisz go w aplikacji, w zakładce „Wizyty”. Kod jest ważny przez 12 godzin.",
      ],
      footnote: "Jeśli to nie Ty prosiłaś/eś o połączenie wizyt, zignoruj tę wiadomość — nic się nie zmieni.",
    }),
  };
}

export function staffPasswordResetEmail(data: { name: string; login: string; resetUrl: string }): EmailContent {
  return {
    subject: `Reset hasła do panelu — ${BRAND}`,
    ...layout({
      heading: "Ustaw nowe hasło do panelu",
      paragraphs: [
        greeting(data.name),
        "Otrzymaliśmy prośbę o zresetowanie hasła do panelu DerClinic CRM. Link poniżej jest ważny przez godzinę.",
      ],
      rows: [["Login", data.login]],
      button: { label: "Ustaw nowe hasło", url: data.resetUrl },
      footnote:
        "Po ustawieniu hasła zalogujesz się jak zwykle, z kodem z aplikacji uwierzytelniającej. Jeśli to nie Ty prosiłaś/eś o reset, zignoruj tę wiadomość i powiadom administratora.",
    }),
  };
}

export function staffAccountCreatedEmail(data: {
  name: string;
  login: string;
  roleLabel: string;
  setPasswordUrl: string;
}): EmailContent {
  return {
    subject: `Twoje konto w panelu — ${BRAND}`,
    ...layout({
      heading: "Założono Ci konto w panelu",
      paragraphs: [
        greeting(data.name),
        "Administrator założył Ci konto w panelu DerClinic CRM. Kliknij przycisk poniżej, żeby od razu ustawić własne hasło — link jest ważny przez 3 dni.",
      ],
      rows: [
        ["Login", data.login],
        ["Rola", data.roleLabel],
      ],
      button: { label: "Ustaw hasło", url: data.setPasswordUrl },
      footnote:
        "Po ustawieniu hasła zalogujesz się swoim loginem i skonfigurujesz logowanie dwuskładnikowe (aplikacja uwierzytelniająca w telefonie). Jeśli link wygaśnie, użyj opcji „Nie pamiętam hasła” na ekranie logowania albo poproś administratora o reset hasła.",
    }),
  };
}

export function testEmail(data: { sentBy: string; from: string | null }): EmailContent {
  return {
    subject: `Wiadomość testowa — ${BRAND}`,
    ...layout({
      heading: "Wysyłka e-mail działa",
      paragraphs: [
        "To wiadomość testowa wysłana z panelu administratora. Skoro ją czytasz, konfiguracja poczty jest poprawna.",
      ],
      rows: [
        ["Wysłał(a)", data.sentBy],
        ...(data.from ? ([["Adres nadawcy", data.from]] as Row[]) : []),
      ],
    }),
  };
}
