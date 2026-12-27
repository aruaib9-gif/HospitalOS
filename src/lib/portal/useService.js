// Messages, feedback, complaints and data requests: reads for both sides.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { getComplaint, getVisitFeedback, listComplaints } from "@/lib/portal/complaintDesk";
import { getCorrectionRecords, listAmendments, listCorrections } from "@/lib/portal/correctionDesk";
import { getInboxConversation, listInbox } from "@/lib/portal/messageDesk";
import { getComplaints, getFeedback } from "@/lib/portal/portalFeedback";
import { getConversation, getMessageForm, getMessages } from "@/lib/portal/portalMessages";
import { getRequests } from "@/lib/portal/portalRequests";
import { getRequest, listRequests } from "@/lib/portal/requestDesk";
import { getServiceRules } from "@/lib/portal/serviceRules";
import { usePortalQuery } from "@/lib/portal/usePortal";

// A list read one page at a time. `data` is the first page with every loaded
// item, so counts stay with the list.
function usePages(serverFn, key, data, options) {
  const fn = useAction(serverFn);
  const query = useInfiniteQuery({
    queryKey: ["portal", ...key, data],
    queryFn: ({ pageParam }) => fn({ data: { ...data, ...(pageParam ? { cursor: pageParam } : {}) } }),
    initialPageParam: "",
    getNextPageParam: (page) => page.next || undefined,
    retry: false,
    ...options,
  });
  const pages = query.data?.pages;
  return { ...query, data: pages && { ...pages[0], items: pages.flatMap((p) => p.items) } };
}

export const useMessages = (patientId) => usePages(getMessages, ["messages"], { patientId }, { refetchInterval: 300_000, staleTime: 30_000 });
export const useMessageForm = (patientId) => usePortalQuery(getMessageForm, ["message-form", patientId], { patientId });
export const useConversation = (patientId, conversationId) => usePortalQuery(getConversation, ["conversation", patientId, conversationId], { patientId, conversationId }, { refetchInterval: 300_000, staleTime: 30_000 });
export const useFeedback = (patientId, options) => usePortalQuery(getFeedback, ["feedback", patientId], { patientId }, options);
export const useMyComplaints = (patientId) => usePortalQuery(getComplaints, ["my-complaints", patientId], { patientId });
export const useMyRequests = (patientId, options) => usePortalQuery(getRequests, ["my-requests", patientId], { patientId }, options);

export const useInbox = (filters) => usePages(listInbox, ["inbox"], filters, { refetchInterval: 180_000, staleTime: 30_000 });
export const useInboxConversation = (conversationId) => usePortalQuery(getInboxConversation, ["inbox-conversation", conversationId], { conversationId }, { refetchInterval: 300_000, staleTime: 30_000 });
export const useComplaints = (filters) => usePages(listComplaints, ["complaints"], filters);
export const useComplaint = (complaintId) => usePortalQuery(getComplaint, ["complaint", complaintId], { complaintId });
export const useVisitFeedback = () => usePortalQuery(getVisitFeedback, ["visit-feedback"]);
export const useRequests = (filters) => usePages(listRequests, ["requests"], filters);
export const useRequest = (requestId) => usePortalQuery(getRequest, ["request", requestId], { requestId });
export const useCorrections = () => usePortalQuery(listCorrections, ["corrections"]);
export const useCorrectionRecords = (requestId, options) => usePortalQuery(getCorrectionRecords, ["correction-records", requestId], { requestId }, options);
export const useAmendments = (patientId, encounterId = "") => usePortalQuery(listAmendments, ["amendments", patientId, encounterId], { patientId, encounterId });
export const useServiceRules = () => usePortalQuery(getServiceRules, ["service-rules"]);
