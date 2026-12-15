// Rodzaje wiadomości e-mail wysyłanych przez aplikację — współdzielone przez
// serwer (wysyłka, ustawienia) i panel admina (przełączniki, dziennik wysyłek).
// Bez importów serwerowych, żeby dało się użyć w kliencie.

export const EMAIL_TYPES = [
  "PATIENT_BOOKING_CONFIRMATION",
  "PATIENT_APPOINTMENT_CHANGED",
  "PATIENT_APPOINTMENT_CANCELED",
  "PATIENT_REMINDER",
  "STAFF_NEW_ONLINE_BOOKING",
  "STAFF_DATA_CHANGE_REQUEST",
  "NEWSLETTER",
  "PATIENT_CONSENT_REMINDER",
  "PATIENT_CONSENT_CANCELED",
  "STAFF_PAYMENT_CLAIMED",
  "PATIENT_PAYMENT_DECISION",
  "STAFF_IMAGE_CONSENT_REVOCATION",
  "PATIENT_IMAGE_CONSENT_DECISION",
  "PASSWORD_RESET",
  "PATIENT_LINK_CODE",
  "STAFF_ACCOUNT_CREATED",
  "TEST",
  "MANUAL",
] as const;

export type EmailType = (typeof EMAIL_TYPES)[number];

export type EmailTypeInfo = {
  type: EmailType;
  label: string;
  description: string;
  audience: "PATIENT" | "STAFF" | "SYSTEM";
  // false = wiadomość techniczna, której nie da się wyłączyć w ustawieniach.
  toggleable: boolean;
};

export const EMAIL_TYPE_INFO: readonly EmailTypeInfo[] = [
  {
    type: "PATIENT_BOOKING_CONFIRMATION",
    label: "Potwierdzenie rezerwacji",
    description: "Po umówieniu wizyty — online przez klienta albo przez recepcję.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "PATIENT_APPOINTMENT_CHANGED",
    label: "Zmiana terminu wizyty",
    description: "Gdy recepcja lub specjalista zmieni termin albo specjalistę zaplanowanej wizyty.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "PATIENT_APPOINTMENT_CANCELED",
    label: "Odwołanie wizyty",
    description: "Gdy zaplanowana wizyta dostanie status „Odwołana”.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "PATIENT_REMINDER",
    label: "Przypomnienie dzień przed wizytą",
    description: "Wysyłane raz dziennie rano do klientów, którzy mają wizytę następnego dnia.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "STAFF_NEW_ONLINE_BOOKING",
    label: "Nowa rezerwacja online",
    description: "Gdy klient sam umówi wizytę przez stronę rezerwacji.",
    audience: "STAFF",
    toggleable: true,
  },
  {
    type: "STAFF_DATA_CHANGE_REQUEST",
    label: "Prośba o zmianę danych",
    description: "Gdy klient poprosi w panelu o zmianę imienia, telefonu lub adresu e-mail.",
    audience: "STAFF",
    toggleable: true,
  },
  {
    type: "STAFF_PAYMENT_CLAIMED",
    label: "Zgłoszona płatność do potwierdzenia",
    description: "Gdy klient kliknie „Dokonałem płatności” (BLIK / przelew) — powiadomienie dla administratora i managera.",
    audience: "STAFF",
    toggleable: true,
  },
  {
    type: "PATIENT_PAYMENT_DECISION",
    label: "Decyzja ws. płatności",
    description: "Wiadomość dla klienta, gdy administrator potwierdzi albo odrzuci zgłoszoną płatność.",
    audience: "PATIENT",
    toggleable: false,
  },
  {
    type: "PATIENT_CONSENT_REMINDER",
    label: "Przypomnienie o zgodzie na zabieg",
    description: "Dwa razy dziennie do dnia zabiegu, dopóki klient nie podpisze zgody (push; rano także e-mail).",
    audience: "PATIENT",
    toggleable: false,
  },
  {
    type: "PATIENT_CONSENT_CANCELED",
    label: "Anulowanie rezerwacji z braku zgody",
    description: "Gdy zgoda na zabieg nie została podpisana do chwili zabiegu — rezerwacja anulowana, zaliczka przepada.",
    audience: "PATIENT",
    toggleable: false,
  },
  {
    type: "NEWSLETTER",
    label: "Newsletter",
    description: "Wiadomości marketingowe pisane w zakładce Newsletter — tylko do klientów ze zgodą marketingową.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "STAFF_IMAGE_CONSENT_REVOCATION",
    label: "Prośba o cofnięcie zgody na wizerunek",
    description: "Gdy klient poprosi w panelu o cofnięcie zgody na wizerunek przy zabiegu — e-mail dla recepcji.",
    audience: "STAFF",
    toggleable: true,
  },
  {
    type: "PATIENT_IMAGE_CONSENT_DECISION",
    label: "Decyzja ws. zgody na wizerunek",
    description: "Wiadomość dla klienta, gdy recepcja zaakceptuje (zgoda cofnięta) albo odrzuci jego prośbę.",
    audience: "PATIENT",
    toggleable: true,
  },
  {
    type: "PASSWORD_RESET",
    label: "Reset hasła",
    description: "Link do ustawienia nowego hasła — dla klienta (panel klienta) albo pracownika (panel).",
    audience: "SYSTEM",
    toggleable: false,
  },
  {
    type: "PATIENT_LINK_CODE",
    label: "Kod połączenia konta z wcześniejszymi wizytami",
    description: "6-cyfrowy kod (ważny 12 godzin) dla klienta, który założył konto po umówieniu wizyty jako gość.",
    audience: "SYSTEM",
    toggleable: false,
  },
  {
    type: "STAFF_ACCOUNT_CREATED",
    label: "Nowe konto pracownika",
    description: "Po założeniu konta przez administratora — login i link do ustawienia własnego hasła.",
    audience: "SYSTEM",
    toggleable: false,
  },
  {
    type: "TEST",
    label: "Wiadomość testowa",
    description: "Wysyłana ręcznie z panelu admina.",
    audience: "SYSTEM",
    toggleable: false,
  },
  {
    type: "MANUAL",
    label: "Powiadomienie ręczne",
    description: "Powiadomienie push napisane i wysłane przez administratora.",
    audience: "SYSTEM",
    toggleable: false,
  },
];

export function emailTypeLabel(type: string) {
  return EMAIL_TYPE_INFO.find((info) => info.type === type)?.label ?? type;
}

export const EMAIL_STATUS_LABELS: Record<string, string> = {
  SENT: "Wysłano",
  FAILED: "Błąd",
  SKIPPED: "Pominięto",
};
