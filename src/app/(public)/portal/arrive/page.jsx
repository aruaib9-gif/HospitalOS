"use client";

// Opened by the code on the hospital entrance. Keeps the code on this phone,
// then goes on to today's visit, through sign-in if needed.
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { saveEntranceCode } from "@/lib/portal/entranceCode";

function ArrivePage() {
  const router = useRouter();
  useEffect(() => {
    const token = window.location.hash.slice(1);
    if (token) saveEntranceCode(token);
    router.replace("/portal/visit");
  }, [router]);
  return <p className="p-8 text-center text-[17px]">Opening your visit...</p>;
}

export default ArrivePage;
