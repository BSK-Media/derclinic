// Polskie etykiety dziennika zdarzeń — współdzielone przez API (filtry, CSV)
// i stronę "Logi". Bez importów serwerowych, żeby dało się użyć w kliencie.

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: "Utworzenie",
  UPDATE: "Zmiana",
  DELETE: "Usunięcie",
  LOGIN: "Logowanie",
  LOGOUT: "Wylogowanie",
  LOGIN_FAILED: "Nieudane logowanie",
  REGISTER: "Rejestracja konta",
  PASSWORD_RESET_REQUEST: "Prośba o reset hasła",
  PASSWORD_RESET: "Reset hasła",
  PASSWORD_CHANGE: "Zmiana hasła",
  RATE_LIMITED: "Blokada prób (limit)",
  MFA_ENROLL: "Włączenie 2FA",
  MFA_FAILED: "Błędny kod 2FA",
  MFA_RECOVERY_USED: "Użycie kodu odzyskiwania",
  MFA_RECOVERY_REGENERATED: "Nowe kody odzyskiwania",
  MFA_METHOD_CHANGE: "Zmiana metody 2FA",
  MFA_RESET: "Reset 2FA (alert)",
  MFA_STEP_UP: "Ponowne potwierdzenie 2FA",
  SESSION_REVOKE: "Unieważnienie sesji",
  AUDIT_VERIFY: "Kontrola integralności dziennika",
  APPROVE: "Akceptacja",
  REJECT: "Odrzucenie",
  MERGE: "Scalenie",
  UPSERT: "Zapis",
  STOCK_ADJUST: "Korekta stanu magazynu",
  CONSENT: "Zmiana zgody",
  BOOK: "Rezerwacja",
  EXPORT: "Eksport",
  READ: "Odczyt (otwarcie dokumentacji)",
  EMAIL_TEST: "Testowy e-mail",
  EMAIL_REMINDERS: "Wysyłka przypomnień",
  PUSH_SEND: "Ręczne powiadomienie push",
  "sale.create": "Sprzedaż",
  "sale.discount_authorize": "Autoryzacja rabatu",
  "stock.transfer": "Przesunięcie magazynowe",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  Appointment: "Wizyta",
  Room: "Gabinet",
  AppointmentApproval: "Akceptacja wizyty",
  AppointmentPhoto: "Zdjęcia z wizyty",
  AppointmentLoyaltyReconcile: "Punkty lojalnościowe wizyty",
  Payment: "Płatność",
  Consumption: "Zużycie preparatu",
  Patient: "Pacjent",
  PatientBookingBlock: "Blokada rezerwacji online",
  BookingBlockSettings: "Ustawienia blokady rezerwacji online",
  PatientData: "Kopia danych pacjenta",
  Maintenance: "Sprzątanie danych",
  ImageConsent: "Zgoda na wizerunek",
  PatientAccount: "Konto pacjenta",
  PatientConsent: "Zgoda pacjenta",
  PatientConsentDocument: "Skan zgody pacjenta",
  PatientDataChangeRequest: "Prośba o zmianę danych",
  ImageConsentRevocationRequest: "Prośba o cofnięcie zgody na wizerunek",
  PatientPhoneFix: "Naprawa numerów telefonów",
  LoyaltyBackfill: "Synchronizacja punktów",
  LoyaltyPoints: "Punkty lojalnościowe",
  ProcedureConsent: "Zgoda na zabieg",
  PaymentRequest: "Płatność za wizytę",
  PaymentSettings: "Dane do płatności",
  User: "Konto pracownika",
  UserAvatar: "Zdjęcie profilowe",
  Specialist: "Specjalista",
  SpecialistServiceRate: "Stawka specjalisty",
  SpecialistBaseRate: "Stawka bazowa specjalisty",
  SpecialistServicePercent: "Procent specjalisty za zabieg",
  ClinicProfile: "Dane kliniki",
  SpecialistService: "Zabiegi specjalisty",
  SpecialistWarehouse: "Magazyny specjalisty",
  SpecialistWorkDay: "Grafik tygodniowy",
  SpecialistCustomWorkDay: "Grafik na dzień",
  SpecialistTimeOff: "Dni wolne",
  Service: "Zabieg / usługa",
  ServiceSuggestedProduct: "Preparaty zabiegu",
  Product: "Produkt",
  Warehouse: "Magazyn",
  Stock: "Stan magazynowy",
  ProductLot: "Partia produktu",
  RetailSale: "Sprzedaż (POS)",
  Location: "Lokalizacja",
  ContentImport: "Import treści testowych",
  AuditLog: "Dziennik zdarzeń",
  SpecialistMessage: "Wiadomość do specjalisty",
  Security: "Bezpieczeństwo",
  Email: "Poczta e-mail",
  EmailSettings: "Ustawienia poczty e-mail",
  Push: "Powiadomienia push",
  PushSettings: "Ustawienia powiadomień push",
  Voucher: "Voucher",
  PatientPackage: "Pakiet pacjenta",
  PackageTemplate: "Katalog pakietów",
};

export const AUDIT_PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "gotówka",
  CARD: "karta",
  VOUCHER: "bon",
  ONLINE: "online",
  BLIK: "BLIK",
  TRANSFER: "przelew",
  PACKAGE: "pakiet",
};

export const AUDIT_ACTOR_TYPE_LABELS: Record<string, string> = {
  STAFF: "Pracownik",
  PATIENT: "Pacjent",
  GUEST: "Gość (niezalogowany)",
  SYSTEM: "System",
};

export const AUDIT_ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrator",
  RECEPTION: "Recepcja",
  SPECIALIST: "Specjalista",
};

export function auditActionLabel(action: string) {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export function auditEntityLabel(entity: string) {
  return AUDIT_ENTITY_LABELS[entity] ?? entity;
}

/** Krótki opis aktora do tabeli, np. "Anna Nowak (Recepcja)". */
export function auditActorLabel(log: {
  actorType: string;
  actorName: string | null;
  actorRole: string | null;
}) {
  const role =
    log.actorType === "STAFF"
      ? (AUDIT_ROLE_LABELS[log.actorRole ?? ""] ?? null)
      : (AUDIT_ACTOR_TYPE_LABELS[log.actorType] ?? log.actorType);
  const name = log.actorName?.trim() || (log.actorType === "SYSTEM" ? "System" : "Nieznany");
  return role ? `${name} (${role})` : name;
}
