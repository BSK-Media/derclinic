import { describe, expect, it } from "vitest";
import { appointmentCanceledEmail } from "./email-templates";

describe("e-mail o odwołaniu wizyty", () => {
  const email = appointmentCanceledEmail(
    {
      patientName: "Katarzyna Test",
      serviceName: "Laser",
      specialistName: "Anna",
      locationName: "Grodzisk",
      startsAt: new Date("2026-12-14T12:00:00Z"),
    } as never,
    "https://app.example.test",
  );

  it("ma przyciski „Umów nowy termin” i „Otwórz panel klienta”", () => {
    expect(email.html).toContain("Umów nowy termin");
    expect(email.html).toContain("https://app.example.test/book");
    expect(email.html).toContain("Otwórz panel klienta");
    expect(email.html).toContain("https://app.example.test/panel-klienta");
  });

  it("wersja tekstowa zawiera oba linki", () => {
    expect(email.text).toContain("Umów nowy termin: https://app.example.test/book");
    expect(email.text).toContain("Otwórz panel klienta: https://app.example.test/panel-klienta");
  });
});
