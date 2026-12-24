import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { getCredentialingDashboard, getStaffCredentials } from "@/lib/hospital/credentials";
import {
  getMySchedule,
  getRoster,
  getRosterBoard,
  getWhoIsOnNow,
} from "@/lib/hospital/roster";
import { getAttendanceBoard, getOvertimeReport } from "@/lib/hospital/attendance";
import { getColleagueShifts, listWorkforceRequests } from "@/lib/hospital/requests";
import { getWorkforceSettings } from "@/lib/hospital/workforceSettings";

const opts = (enabled = true) => ({ enabled, staleTime: 20_000, refetchOnWindowFocus: false });

export function useCredentialingDashboard(enabled = true) {
  const fn = useAction(getCredentialingDashboard);
  return useQuery({ queryKey: ["hos", "workforce", "credentials"], queryFn: () => fn(), ...opts(enabled) });
}

export function useStaffCredentials(staffId, enabled = true) {
  const fn = useAction(getStaffCredentials);
  return useQuery({
    queryKey: ["hos", "workforce", "credentials", staffId],
    queryFn: () => fn({ data: { staffId } }),
    ...opts(enabled && !!staffId),
  });
}

export function useRosterBoard(enabled = true) {
  const fn = useAction(getRosterBoard);
  return useQuery({ queryKey: ["hos", "workforce", "roster-board"], queryFn: () => fn(), ...opts(enabled) });
}

export function useRoster(rosterId, enabled = true) {
  const fn = useAction(getRoster);
  return useQuery({
    queryKey: ["hos", "workforce", "roster", rosterId],
    queryFn: () => fn({ data: { rosterId } }),
    ...opts(enabled && !!rosterId),
  });
}

export function useMySchedule(enabled = true) {
  const fn = useAction(getMySchedule);
  return useQuery({ queryKey: ["hos", "workforce", "my-schedule"], queryFn: () => fn(), ...opts(enabled) });
}

export function useWhoIsOnNow(enabled = true) {
  const fn = useAction(getWhoIsOnNow);
  return useQuery({
    queryKey: ["hos", "workforce", "on-now"],
    queryFn: () => fn(),
    enabled,
    staleTime: 30_000,
    refetchInterval: 120_000,
  });
}

export function useWorkforceRequests(enabled = true) {
  const fn = useAction(listWorkforceRequests);
  return useQuery({ queryKey: ["hos", "workforce", "requests"], queryFn: () => fn(), ...opts(enabled) });
}

export function useAttendanceBoard(date, enabled = true) {
  const fn = useAction(getAttendanceBoard);
  return useQuery({
    queryKey: ["hos", "workforce", "attendance", date],
    queryFn: () => fn({ data: { date } }),
    ...opts(enabled),
  });
}

export function useOvertimeReport(range, enabled = true) {
  const fn = useAction(getOvertimeReport);
  return useQuery({
    queryKey: ["hos", "workforce", "overtime", range.from, range.to],
    queryFn: () => fn({ data: range }),
    ...opts(enabled),
  });
}

export function useWorkforceSettings(enabled = true) {
  const fn = useAction(getWorkforceSettings);
  return useQuery({ queryKey: ["hos", "workforce", "settings"], queryFn: () => fn(), ...opts(enabled) });
}

export function useColleagueShifts(unitId, enabled = true) {
  const fn = useAction(getColleagueShifts);
  return useQuery({
    queryKey: ["hos", "workforce", "colleague-shifts", unitId],
    queryFn: () => fn({ data: { unitId } }),
    ...opts(enabled && !!unitId),
  });
}