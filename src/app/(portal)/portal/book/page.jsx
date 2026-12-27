"use client";

import { useSearchParams } from "next/navigation";
import BookingForm from "@/components/portal/BookingForm";
import PersonPage from "@/components/portal/PersonPage";

const text = (value) => (typeof value === "string" ? value : undefined);

function BookPage() {
  const params = useSearchParams();
  const move = params.get("move") || undefined;
  const clinic = params.get("clinic") || undefined;
  return <PersonPage title={move ? "Change the time" : "Book an appointment"}>{(person) => <BookingForm person={person} move={move} startClinic={clinic} />}</PersonPage>;
}

export default BookPage;
