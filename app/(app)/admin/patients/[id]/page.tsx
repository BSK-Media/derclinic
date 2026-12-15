import { prisma } from "@/lib/db";
import { logRecordAccess } from "@/lib/access-log";
import { PatientRestrictionControl } from "@/components/patient-restriction-control";
import { isAdminLike } from "@/lib/roles";
import { PatientDetailsForm } from "@/components/patient-details-form";
import { PatientStatistics } from "@/components/patient-statistics";
import { RfmBadge } from "@/components/rfm-panel";
import { PatientBenefits } from "@/components/patient-benefits";
import { PatientHistoryTabs } from "@/components/patient-history-tabs";
import { PatientReliability } from "@/components/patient-reliability";
import { PatientBookingBlock } from "@/components/patient-booking-block";
import { PatientConsents } from "@/components/patient-consents";
import { PatientMarketingConsent } from "@/components/patient-marketing-consent";
import { getEffectiveAuth } from "@/lib/effective-auth";

export default async function AdminPatientDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user } = await getEffectiveAuth();
  const isAdmin = isAdminLike(user?.role);
  const patient = await prisma.patient.findUnique({ where: { id: params.id } });
  if (!patient) return <div className="p-6 text-sm">Nie znaleziono pacjenta.</div>;
  if (user?.id) {
    await logRecordAccess({ actorId: user.id, entity: "Patient", entityId: patient.id, summary: `Otwarcie karty pacjenta ${patient.name}` });
  }

  const [appts, sales, consentState, consentEvents] = await Promise.all([
    prisma.appointment.findMany({
      where: { patientId: params.id, deletedAt: null },
      orderBy: { startsAt: "desc" },
      include: {
        specialist: { select: { id: true, name: true } },
        service: true,
        payments: true,
        consumptions: { include: { product: true } },
      },
      take: 200,
    }),
    prisma.retailSale.findMany({
      where: { patientId: params.id },
      orderBy: { createdAt: "desc" },
      include: {
        soldBy: { select: { id: true, name: true } },
        items: { include: { product: true } },
        payments: true,
      },
      take: 200,
    }),
    prisma.patientConsent.findMany({ where: { patientId: params.id } }),
    prisma.patientConsentEvent.findMany({
      where: { patientId: params.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return (
    <div className="space-y-6">
      {isAdmin ? (
        <PatientRestrictionControl
          patientId={patient.id}
          restrictedAt={patient.processingRestrictedAt ? patient.processingRestrictedAt.toISOString() : null}
        />
      ) : null}
      <PatientDetailsForm
        patient={{
          id: patient.id,
          name: patient.name,
          phone: patient.phone,
          email: patient.email,
          note: patient.note,
        }}
      >
        {isAdmin ? <RfmBadge patientId={patient.id} /> : null}
        <PatientBenefits patientId={patient.id} />
        <PatientStatistics patientId={patient.id} showSpending={isAdmin} />
      </PatientDetailsForm>

      <div className="grid gap-4 lg:grid-cols-2">
        <PatientBookingBlock patientId={patient.id} />
        <PatientReliability patientId={patient.id} />
      </div>

      <PatientHistoryTabs
        appointments={appts.map((appointment) => ({
          id: appointment.id,
          startsAt: appointment.startsAt.toISOString(),
          serviceName: appointment.customServiceName || appointment.service.name,
          specialistName: appointment.specialist.name,
          status: appointment.status,
          price: appointment.priceFinal ?? appointment.priceEstimate,
          paid: appointment.payments.reduce((sum, payment) => sum + payment.amount, 0),
        }))}
        purchases={sales.map((sale) => ({
          id: sale.id,
          createdAt: sale.createdAt.toISOString(),
          items: sale.items.map((item) => ({
            productName: item.product.name,
            quantity: String(item.quantity),
            unit: item.product.unit,
          })),
          soldByName: sale.soldBy.name,
          status: sale.status,
          total: sale.total,
          paid: sale.payments.reduce((sum, payment) => sum + payment.amount, 0),
        }))}
      />

      <PatientMarketingConsent patientId={patient.id} />
      <PatientConsents state={consentState} events={consentEvents} />
    </div>
  );
}
