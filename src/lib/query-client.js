import { QueryClient } from "@tanstack/react-query";

// One client per router: on the server getRouter() runs per request, so a shared
// client would render one visitor's cached query data into another visitor's page.
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // A burst of reads can hit the platform's per-caller request ceiling for a
        // few seconds. That is a wait, not a failure: back off and retry quietly
        // instead of painting an error card over a page that is about to load.
        retry: (attempt, error) => {
          const message = String(error?.message || "");
          if (/rate limit/i.test(message)) return attempt < 4;
          return attempt < 2;
        },
        retryDelay: (attempt) => Math.min(2_000 * 2 ** attempt, 20_000),
      },
    },
  });