"use client";

import FullAccessPage from "@/components/portal/FullAccessPage";
import MedicinesView from "@/components/portal/MedicinesView";

const Page = () => <FullAccessPage title="Medicines">{(person) => <MedicinesView person={person} />}</FullAccessPage>;

export default Page;
