"use client";

import HomeCards from "@/components/portal/HomeCards";
import PersonPage from "@/components/portal/PersonPage";
import PersonRecord from "@/components/portal/PersonRecord";
import ServiceLinks from "@/components/portal/service/ServiceLinks";

const Page = () => (
    <PersonPage>
      {(person, home) => (
        <>
          <HomeCards person={person} notices={home.notices} />
          <ServiceLinks person={person} />
          {person.scope === "full" && <PersonRecord person={person} />}
        </>
      )}
    </PersonPage>
  );

export default Page;
