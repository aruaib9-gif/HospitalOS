"use client";

import AppointmentList from "@/components/portal/AppointmentList";
import PersonPage from "@/components/portal/PersonPage";

const Page = () => <PersonPage title="Appointments">{(person) => <AppointmentList person={person} />}</PersonPage>;

export default Page;
