"use client";

// The waiting area screen: ticket numbers and rooms, nothing else.
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { chime, unlockChime } from "@/lib/chime";
import { getDisplay } from "@/lib/hospital/flowPublic";
import { POLL_MS, useNow } from "@/lib/hospital/flowQueries";
import { cn } from "@/lib/utils";

function DisplayPage() {
  const { token } = useParams();
  const load = useAction(getDisplay);
  const [started, setStarted] = useState(false);
  const query = useQuery({ queryKey: ["display", token], queryFn: () => load({ data: { token } }), refetchInterval: POLL_MS, refetchIntervalInBackground: true });
  const { data } = query;
  const now = useNow(5000);

  const calls = (data?.calls || []).filter((c) => data?.point_ids?.includes(c.point_id)).slice(0, 6);

  // A new call, or a recall of the same ticket, rings once.
  const latest = calls.filter((c) => c.calling).map((c) => c.at).sort().pop() || "";
  const rung = useRef("");
  useEffect(() => {
    if (latest > rung.current) {
      if (rung.current || started) chime();
      rung.current = latest;
    }
  }, [latest, started]);

  const start = () => {
    unlockChime();
    document.documentElement.requestFullscreen?.().catch(() => {});
    setStarted(true);
  };

  if (data?.missing) return <Message text="This screen has been removed. Ask an administrator for a new link." />;
  if (!data) return <Message text={query.error ? "Cannot reach the hospital system. Trying again." : "Loading"} />;

  return (
    <main className="flex min-h-screen flex-col bg-sidebar p-[3vw] text-sidebar-accent-foreground">
      <header className="flex items-baseline justify-between text-[2vw] text-sidebar-foreground">
        <span>{data.facility}</span>
        <span className="tnum">{new Date(now).toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" })}</span>
      </header>
      {!calls.length ? (
        <p className="m-auto text-[4vw]">Please wait for your number</p>
      ) : (
        <ul className="mt-[2vw] flex flex-1 flex-col gap-[1vw]">
          {calls.map((c) => {
            const fresh = c.calling && now - new Date(c.at).getTime() < 30_000;
            return (
              <li key={`${c.ticket}-${c.point_id}`} className={cn("flex items-center justify-between gap-[3vw] rounded-[1vw] px-[3vw] py-[1.2vw]", c.calling ? "bg-sidebar-primary text-sidebar-primary-foreground" : "bg-sidebar-accent", fresh && "motion-safe:animate-pulse")}>
                <span className="text-[7vw] font-bold leading-none tnum">{c.ticket}</span>
                <span className="text-right text-[4vw] font-semibold leading-tight">
                  {c.room}
                  {c.floor && <span className="block text-[2.2vw] font-normal">{c.floor}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {query.isError && <p className="mt-[1vw] text-[1.6vw] text-sidebar-foreground">Cannot reach the hospital system. Trying again.</p>}
      {!started && (
        <button type="button" onClick={start} className="fixed bottom-6 right-6 rounded-xl bg-card px-6 py-4 text-[18px] font-medium text-foreground">
          Start screen with sound
        </button>
      )}
    </main>
  );
}

function Message({ text }) {
  return <main className="grid min-h-screen place-items-center bg-sidebar p-10 text-center text-[3vw] text-sidebar-accent-foreground">{text}</main>;
}

export default DisplayPage;
