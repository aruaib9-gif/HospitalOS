import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { getWorkspace } from "@/lib/hospital/workspace";
import { getMySecurity, getStaffSecurity } from "@/lib/hospital/security";
import { getBoard } from "@/lib/hospital/board";
import { getPatient, listPatients, searchPatientDemographics } from "@/lib/hospital/patients";
import { getEncounter } from "@/lib/hospital/encounters";
import { getFormulary } from "@/lib/hospital/prescribing";
import {
  getDispenseOptions,
  getPharmacyWorkspace,
  listPatientOwed,
} from "@/lib/hospital/dispensing";
import { getStockBoard } from "@/lib/hospital/stock";
import {
  getLabCatalogue,
  getLabOrder,
  listBenchWorklist,
  listCollectionWorklist,
  listValidationQueue,
} from "@/lib/hospital/lab";
import { listCriticalAlerts } from "@/lib/hospital/labAlerts";
import { listAudit, listBreakGlass } from "@/lib/hospital/audit";
import { getTeam } from "@/lib/hospital/team";
import { getOrg } from "@/lib/hospital/org";
import {
  getPlatformSetting,
  listTenants,
  platformDashboard,
  platformHealth,
} from "@/lib/hospital/platform";
import { listPlatformAdmins } from "@/lib/hospital/platformAdmins";
import {
  getEntitlement,
  listModules,
  listPaymentEvents,
  listPlans,
  subscriptionMetrics,
} from "@/lib/hospital/subscription";
import { getBillingBoard, getInvoice, listTariff } from "@/lib/hospital/billing";
import { getCashierConsole, getPatientAccountView } from "@/lib/hospital/cashier";
import { getApprovals, getFinanceBoard, listPriceLists } from "@/lib/hospital/finance";
import { getClinicSessions, getReceptionBoard } from "@/lib/hospital/appointments";
import { getClinics } from "@/lib/hospital/clinics";
import { getDoctorQueue, getTriageWorklist } from "@/lib/hospital/queue";
import { getConsultation, getMyTasks, getTimeline, getTemplates } from "@/lib/hospital/clinical-record";
import {
  getImagingBoard,
  getImagingCatalogue,
  getImagingStudy,
  getRadiographerWorklist,
  getReportingWorklist,
} from "@/lib/hospital/imaging";
import {
  getDoseReport,
  listCriticalFindings,
  listReconciliation,
  listReleaseRequests,
  listTeleradiology,
} from "@/lib/hospital/imagingReporting";

export function useWorkspace() {
  const fn = useAction(getWorkspace);
  return useQuery({ queryKey: ["hos", "workspace"], queryFn: () => fn(), staleTime: 60_000 });
}

export function useBoard(enabled = true) {
  const fn = useAction(getBoard);
  return useQuery({
    queryKey: ["hos", "board"],
    queryFn: () => fn(),
    refetchInterval: 60_000,
    enabled,
    retry: false,
  });
}

export function usePatients(query) {
  const fn = useAction(listPatients);
  return useQuery({
    queryKey: ["hos", "patients", query],
    queryFn: () => fn({ data: { query } }),
  });
}

export function usePatientSearch(query) {
  const fn = useAction(searchPatientDemographics);
  return useQuery({
    queryKey: ["hos", "patient-search", query],
    queryFn: () => fn({ data: { query } }),
  });
}

export function usePatient(patientId) {
  const fn = useAction(getPatient);
  return useQuery({
    queryKey: ["hos", "patient", patientId],
    queryFn: () => fn({ data: { patientId } }),
    enabled: !!patientId,
  });
}

export function useEncounter(encounterId) {
  const fn = useAction(getEncounter);
  return useQuery({
    queryKey: ["hos", "encounter", encounterId],
    queryFn: () => fn({ data: { encounterId } }),
    enabled: !!encounterId,
  });
}

export function useLabCatalogue() {
  const fn = useAction(getLabCatalogue);
  return useQuery({
    queryKey: ["hos", "lab", "catalogue"],
    queryFn: () => fn(),
    staleTime: 60_000,
  });
}

export function useLabCollection() {
  const fn = useAction(listCollectionWorklist);
  return useQuery({
    queryKey: ["hos", "lab", "collection"],
    queryFn: () => fn(),
    refetchInterval: 30_000,
  });
}

export function useLabBench(section) {
  const fn = useAction(listBenchWorklist);
  return useQuery({
    queryKey: ["hos", "lab", "bench", section || "all"],
    queryFn: () => fn({ data: { section: section || undefined } }),
  });
}

export function useLabValidation() {
  const fn = useAction(listValidationQueue);
  return useQuery({
    queryKey: ["hos", "lab", "validation"],
    queryFn: () => fn(),
    refetchInterval: 30_000,
  });
}

export function useLabAlerts() {
  const fn = useAction(listCriticalAlerts);
  return useQuery({
    queryKey: ["hos", "lab", "alerts"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function useLabOrder(orderId) {
  const fn = useAction(getLabOrder);
  return useQuery({
    queryKey: ["hos", "lab", "order", orderId],
    queryFn: () => fn({ data: { orderId } }),
    enabled: !!orderId,
  });
}

export function usePharmacyWorkspace() {
  const fn = useAction(getPharmacyWorkspace);
  return useQuery({
    queryKey: ["hos", "pharmacy"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function useFormulary() {
  const fn = useAction(getFormulary);
  return useQuery({
    queryKey: ["hos", "formulary"],
    queryFn: () => fn(),
    staleTime: 60_000,
  });
}

export function useDispenseOptions(orderId, enabled = true) {
  const fn = useAction(getDispenseOptions);
  return useQuery({
    queryKey: ["hos", "dispense-options", orderId],
    queryFn: () => fn({ data: { orderId } }),
    enabled: !!orderId && enabled,
  });
}

export function usePatientOwed(patientId) {
  const fn = useAction(listPatientOwed);
  return useQuery({
    queryKey: ["hos", "pharmacy", "owed", patientId],
    queryFn: () => fn({ data: { patientId } }),
    enabled: !!patientId,
  });
}

export function useStockBoard() {
  const fn = useAction(getStockBoard);
  return useQuery({
    queryKey: ["hos", "stock"],
    queryFn: () => fn(),
    refetchInterval: 60_000,
  });
}

export function useAudit(filters) {
  const fn = useAction(listAudit);
  return useQuery({
    queryKey: ["hos", "audit", filters],
    queryFn: () => fn({ data: filters || {} }),
  });
}

export function useBreakGlass(status) {
  const fn = useAction(listBreakGlass);
  return useQuery({
    queryKey: ["hos", "breakglass", status],
    queryFn: () => fn({ data: { status } }),
  });
}

export function useTeam() {
  const fn = useAction(getTeam);
  return useQuery({ queryKey: ["hos", "team"], queryFn: () => fn() });
}

export function useOrg() {
  const fn = useAction(getOrg);
  return useQuery({ queryKey: ["hos", "org"], queryFn: () => fn() });
}

export function usePlatformTenants() {
  const fn = useAction(listTenants);
  return useQuery({ queryKey: ["hos", "platform", "tenants"], queryFn: () => fn() });
}

export function usePlatformHealth() {
  const fn = useAction(platformHealth);
  return useQuery({ queryKey: ["hos", "platform", "health"], queryFn: () => fn() });
}

export function usePlatformDashboard() {
  const fn = useAction(platformDashboard);
  return useQuery({ queryKey: ["hos", "platform", "dashboard"], queryFn: () => fn() });
}

export function usePlatformSetting() {
  const fn = useAction(getPlatformSetting);
  return useQuery({ queryKey: ["hos", "platform", "setting"], queryFn: () => fn() });
}

export function usePlatformAdmins() {
  const fn = useAction(listPlatformAdmins);
  return useQuery({ queryKey: ["hos", "platform", "admins"], queryFn: () => fn() });
}

export function usePlans() {
  const fn = useAction(listPlans);
  return useQuery({ queryKey: ["hos", "platform", "plans"], queryFn: () => fn() });
}

export function useEntitlement() {
  const fn = useAction(getEntitlement);
  return useQuery({ queryKey: ["hos", "entitlement"], queryFn: () => fn() });
}

export function useModules() {
  const fn = useAction(listModules);
  return useQuery({ queryKey: ["hos", "platform", "modules"], queryFn: () => fn() });
}

export function useSubscriptionMetrics() {
  const fn = useAction(subscriptionMetrics);
  return useQuery({ queryKey: ["hos", "platform", "metrics"], queryFn: () => fn() });
}

export function usePaymentEvents() {
  const fn = useAction(listPaymentEvents);
  return useQuery({ queryKey: ["hos", "platform", "payments"], queryFn: () => fn() });
}

export function useBillingBoard(includeClosed = false) {
  const fn = useAction(getBillingBoard);
  return useQuery({
    queryKey: ["hos", "billing", includeClosed],
    queryFn: () => fn({ data: { includeClosed } }),
  });
}

export function useInvoice(invoiceId) {
  const fn = useAction(getInvoice);
  return useQuery({
    queryKey: ["hos", "billing", "invoice", invoiceId],
    queryFn: () => fn({ data: { invoiceId } }),
    enabled: !!invoiceId,
  });
}

export function useTariff() {
  const fn = useAction(listTariff);
  return useQuery({ queryKey: ["hos", "billing", "tariff"], queryFn: () => fn() });
}

export function useReceptionBoard(date) {
  const fn = useAction(getReceptionBoard);
  return useQuery({
    queryKey: ["hos", "reception", date],
    queryFn: () => fn({ data: { date } }),
    refetchInterval: 45_000,
  });
}

export function useClinicSessions(clinicId, date) {
  const fn = useAction(getClinicSessions);
  return useQuery({
    queryKey: ["hos", "sessions", clinicId, date],
    queryFn: () => fn({ data: { clinicId, date } }),
    enabled: !!clinicId && !!date,
  });
}

export function useClinics() {
  const fn = useAction(getClinics);
  return useQuery({ queryKey: ["hos", "clinics"], queryFn: () => fn() });
}

export function useDoctorQueue() {
  const fn = useAction(getDoctorQueue);
  return useQuery({
    queryKey: ["hos", "queue", "doctor"],
    queryFn: () => fn(),
    refetchInterval: 20_000,
  });
}

export function useTriageWorklist() {
  const fn = useAction(getTriageWorklist);
  return useQuery({
    queryKey: ["hos", "queue", "triage"],
    queryFn: () => fn(),
    refetchInterval: 20_000,
  });
}

export function useConsultation(encounterId) {
  const fn = useAction(getConsultation);
  return useQuery({
    queryKey: ["hos", "consult", encounterId],
    queryFn: () => fn({ data: { encounterId } }),
    enabled: !!encounterId,
  });
}

export function useTimeline(patientId) {
  const fn = useAction(getTimeline);
  return useQuery({
    queryKey: ["hos", "timeline", patientId],
    queryFn: () => fn({ data: { patientId } }),
    enabled: !!patientId,
  });
}

export function useMyTasks(enabled = true) {
  const fn = useAction(getMyTasks);
  return useQuery({
    queryKey: ["hos", "tasks"],
    queryFn: () => fn(),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useNoteTemplates() {
  const fn = useAction(getTemplates);
  return useQuery({ queryKey: ["hos", "templates"], queryFn: () => fn() });
}

export function useCashierConsole() {
  const fn = useAction(getCashierConsole);
  return useQuery({
    queryKey: ["hos", "cashier"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function usePatientAccount(patientId) {
  const fn = useAction(getPatientAccountView);
  return useQuery({
    queryKey: ["hos", "account", patientId],
    queryFn: () => fn({ data: { patientId } }),
    enabled: !!patientId,
  });
}

export function useFinanceBoard(date) {
  const fn = useAction(getFinanceBoard);
  return useQuery({
    queryKey: ["hos", "finance", date],
    queryFn: () => fn({ data: { date } }),
  });
}

export function useApprovals() {
  const fn = useAction(getApprovals);
  return useQuery({
    queryKey: ["hos", "approvals"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function usePriceLists() {
  const fn = useAction(listPriceLists);
  return useQuery({ queryKey: ["hos", "price-lists"], queryFn: () => fn() });
}

export function useImagingCatalogue() {
  const fn = useAction(getImagingCatalogue);
  return useQuery({
    queryKey: ["hos", "imaging", "catalogue"],
    queryFn: () => fn(),
    staleTime: 60_000,
  });
}

export function useImagingBoard() {
  const fn = useAction(getImagingBoard);
  return useQuery({
    queryKey: ["hos", "imaging", "board"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function useImagingWorklist() {
  const fn = useAction(getRadiographerWorklist);
  return useQuery({
    queryKey: ["hos", "imaging", "worklist"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function useReportingWorklist() {
  const fn = useAction(getReportingWorklist);
  return useQuery({
    queryKey: ["hos", "imaging", "reporting"],
    queryFn: () => fn(),
    refetchInterval: 45_000,
  });
}

export function useImagingStudy(orderId) {
  const fn = useAction(getImagingStudy);
  return useQuery({
    queryKey: ["hos", "imaging", "study", orderId],
    queryFn: () => fn({ data: { orderId } }),
    enabled: !!orderId,
  });
}

export function useCriticalFindings() {
  const fn = useAction(listCriticalFindings);
  return useQuery({
    queryKey: ["hos", "imaging", "critical"],
    queryFn: () => fn(),
    refetchInterval: 30_000,
  });
}

export function useReleaseRequests() {
  const fn = useAction(listReleaseRequests);
  return useQuery({
    queryKey: ["hos", "imaging", "release"],
    queryFn: () => fn(),
    refetchInterval: 60_000,
  });
}

export function useTeleradiology() {
  const fn = useAction(listTeleradiology);
  return useQuery({ queryKey: ["hos", "imaging", "teleradiology"], queryFn: () => fn() });
}

export function useDoseReport(month) {
  const fn = useAction(getDoseReport);
  return useQuery({
    queryKey: ["hos", "imaging", "dose", month],
    queryFn: () => fn({ data: { month } }),
  });
}

export function useImagingReconciliation() {
  const fn = useAction(listReconciliation);
  return useQuery({
    queryKey: ["hos", "imaging", "reconcile"],
    queryFn: () => fn(),
    refetchInterval: 60_000,
  });
}

export function useMySecurity() {
  const fn = useAction(getMySecurity);
  return useQuery({ queryKey: ["hos", "security", "me"], queryFn: () => fn() });
}

export function useStaffSecurity() {
  const fn = useAction(getStaffSecurity);
  return useQuery({
    queryKey: ["hos", "security", "staff"],
    queryFn: () => fn(),
    refetchInterval: 60_000,
  });
}