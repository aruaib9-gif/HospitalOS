import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";

import { getChargeBoard, getJourneyBoard } from "@/lib/hospital/flowBoard";
import { getFlowReport, getFlowSetup } from "@/lib/hospital/flowAdmin";
import { getRoom } from "@/lib/hospital/flowRoom";

// Queue screens keep themselves current by asking again every few seconds (the server shares the
// reads behind them between screens, see viewDay). A hidden tab stops asking.
export const POLL_MS = 4_000;
// A patient's own page asks gently, and quickly while a payment is holding them up.
export const patientPoll = (gentle) => (query) => (query.state.data?.view?.steps?.some((s) => s.key.startsWith("payment") && !["done", "skipped"].includes(s.state)) ? POLL_MS : gentle);

// `live` is false once the last check failed, so the screen can say it may be old.
function useFlowView(key, load) {
  const query = useQuery({ queryKey: ["hos", "flow", ...key], queryFn: load, refetchInterval: POLL_MS, retry: false });
  return { ...query, live: query.isSuccess };
}

export function useRoom() {
  const fn = useAction(getRoom);
  return useFlowView(["room"], () => fn());
}

export function useJourneyBoard() {
  const fn = useAction(getJourneyBoard);
  return useFlowView(["board"], () => fn());
}

export function useChargeBoard() {
  const fn = useAction(getChargeBoard);
  return useFlowView(["charge"], () => fn());
}

export function useFlowReport(date) {
  const fn = useAction(getFlowReport);
  return useQuery({ queryKey: ["hos", "flow", "report", date], queryFn: () => fn({ data: { date } }), refetchInterval: 60_000 });
}

export function useFlowSetup() {
  const fn = useAction(getFlowSetup);
  return useQuery({ queryKey: ["hos", "flow", "setup"], queryFn: () => fn() });
}

// Runs one flow action, then reloads every screen it can affect.
export function useFlowAction(serverFn, options = {}) {
  const fn = useAction(serverFn);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data) => fn(data === undefined ? undefined : { data }),
    onSuccess: (result, variables) => {
      for (const area of ["flow", "queue", "reception"]) queryClient.invalidateQueries({ queryKey: ["hos", area] });
      options.onSuccess?.(result, variables);
    },
  });
}

export function useNow(everyMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
