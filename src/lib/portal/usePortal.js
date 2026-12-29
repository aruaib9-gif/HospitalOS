import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { postJson, useAction } from "@/lib/rpc";

import { getMyProxies, getPersonRecord, getPortalHome, getPortalSecurity } from "@/lib/portal/portalPatient";
import { getAppointments, getBookingChoices, getFreeSlots } from "@/lib/portal/portalBooking";
import { getPrivacy, getProfile } from "@/lib/portal/portalProfile";
import { getBookingRules, listSubmissions } from "@/lib/portal/portalReview";
import { getVisit } from "@/lib/portal/portalVisit";
import { getPortalDesk, getPortalRules, listPreregistrations } from "@/lib/portal/portalStaff";
import { textFor } from "@/lib/portal/portalText";
import { listPatientDocuments } from "@/lib/portal/documentDesk";
import { getDocuments } from "@/lib/portal/portalDocuments";
import { getBills } from "@/lib/portal/portalBills";
import { getMedicines } from "@/lib/portal/portalMedicines";
import { getPayment } from "@/lib/portal/portalPay";
import { getResults } from "@/lib/portal/portalResults";
import { getReleaseState, listHeldResults } from "@/lib/portal/releaseDesk";
import { getExplanations, getReleaseRules } from "@/lib/portal/releaseRules";
import { listRepeatRequests } from "@/lib/portal/repeatDesk";

const LANGUAGE_KEY = "portal.language";

export function usePortalText() {
  const [language, setLanguage] = useState("en");
  useEffect(() => setLanguage(window.localStorage.getItem(LANGUAGE_KEY) || "en"), []);
  const choose = (next) => {
    window.localStorage.setItem(LANGUAGE_KEY, next);
    setLanguage(next);
  };
  return { language, choose, t: textFor(language) };
}

// Ends this sign-in and comes back to the same page after a new one.
export async function signInAgain(path = window.location.pathname + window.location.search) {
  await postJson("/api/auth/logout", {}).catch(() => {}); // Already signed out, or offline: sign in again all the same.
  try {
    const channel = new BroadcastChannel("hos-auth");
    channel.postMessage({ type: "signed-out" });
    channel.close();
  } catch {
    // Older browsers: other tabs find out at their next request.
  }
  window.location.replace(`/login?returnTo=${encodeURIComponent(path)}`);
}

export function usePortalQuery(serverFn, key, data, options) {
  const fn = useAction(serverFn);
  return useQuery({ queryKey: ["portal", ...key], queryFn: () => fn(data ? { data } : undefined), retry: false, ...options });
}

export const usePortalHome = () => usePortalQuery(getPortalHome, ["home"], null, { refetchInterval: 300_000, staleTime: 30_000 });
export const usePersonRecord = (patientId) => usePortalQuery(getPersonRecord, ["record", patientId], { patientId }, { staleTime: 60_000 });
export const useMyProxies = () => usePortalQuery(getMyProxies, ["proxies"]);
export const usePortalSecurity = () => usePortalQuery(getPortalSecurity, ["security"]);

// The server's reads are limited for the whole app together, so portal pages
// refresh slowly by themselves and at once when the patient does something.
export const useAppointments = (patientId) => usePortalQuery(getAppointments, ["appointments", patientId], { patientId }, { refetchInterval: 300_000, staleTime: 30_000 });
export const useBookingChoices = (patientId) => usePortalQuery(getBookingChoices, ["choices", patientId], { patientId });
export const useFreeSlots = (choice) => usePortalQuery(getFreeSlots, ["slots", choice], choice, { enabled: !!choice.clinicId });
export const useVisit = (patientId, options) => usePortalQuery(getVisit, ["visit", patientId], { patientId }, options);
export const useProfile = (patientId) => usePortalQuery(getProfile, ["profile", patientId], { patientId }, { enabled: !!patientId });
export const usePrivacy = (patientId, options) => usePortalQuery(getPrivacy, ["privacy", patientId], { patientId }, options);

export const useResults = (patientId) => usePortalQuery(getResults, ["results", patientId], { patientId }, { staleTime: 60_000 });
export const useMedicines = (patientId) => usePortalQuery(getMedicines, ["medicines", patientId], { patientId }, { staleTime: 60_000 });
export const useDocuments = (patientId) => usePortalQuery(getDocuments, ["documents", patientId], { patientId }, { staleTime: 60_000 });

export const useBills = (patientId, options) => usePortalQuery(getBills, ["bills", patientId], { patientId }, { staleTime: 30_000, refetchInterval: (query) => (query.state.data?.attempts?.some((a) => a.state === "confirming") ? 15_000 : false), ...options });
export const usePayment = (reference, options) => usePortalQuery(getPayment, ["payment", reference], { reference }, options);

export const useHeldResults = () => usePortalQuery(listHeldResults, ["held"], null, { refetchInterval: 120_000 });
export const useReleaseState = (orderId, options) => usePortalQuery(getReleaseState, ["release", orderId], { orderId }, options);
export const useReleaseRules = () => usePortalQuery(getReleaseRules, ["release-rules"]);
export const useExplanations = () => usePortalQuery(getExplanations, ["explanations"]);
export const useRepeatRequests = () => usePortalQuery(listRepeatRequests, ["repeats"], null, { refetchInterval: 120_000 });
export const usePatientDocuments = (encounterId) => usePortalQuery(listPatientDocuments, ["encounter-documents", encounterId], { encounterId });

export const useSubmissions = (group) => usePortalQuery(listSubmissions, ["submissions", group], { group }, { refetchInterval: 60_000 });
export const useBookingRules = () => usePortalQuery(getBookingRules, ["booking-rules"]);
export const usePortalDesk = (patientId) => usePortalQuery(getPortalDesk, ["desk", patientId], { patientId });
export const usePreregistrations = () => usePortalQuery(listPreregistrations, ["waiting"], null, { refetchInterval: 60_000 });
export const usePortalRules = () => usePortalQuery(getPortalRules, ["rules"]);

export function usePortalAction(serverFn, onSuccess) {
  const fn = useAction(serverFn);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data) => fn(data ? { data } : undefined),
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["portal"] });
      onSuccess?.(result, variables);
    },
  });
}
