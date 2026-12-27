"use client";

import BookingRulesForm from "@/components/portal-desk/BookingRulesForm";
import EntranceCode from "@/components/portal-desk/EntranceCode";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import { useBookingRules } from "@/lib/portal/usePortal";

function BookingRulesPage() {
  const { data, error } = useBookingRules();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Online booking" description="Which sessions patients can book themselves, and the rules they see." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && <BookingRulesForm rules={data.rules} sessions={data.sessions} />}
      {data && <EntranceCode token={data.rules.entrance_token} />}
    </div>
  );
}

export default BookingRulesPage;
