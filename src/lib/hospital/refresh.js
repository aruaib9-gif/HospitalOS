// Departments, staff, clinics, sessions, rosters and bookings read each other's
// records, so a change to one refreshes every screen that shows them.
const LINKED = ["org", "team", "clinics", "sessions", "slots", "reception", "workforce"];

export const refreshSetup = (queryClient) => Promise.all(LINKED.map((key) => queryClient.invalidateQueries({ queryKey: ["hos", key] })));
