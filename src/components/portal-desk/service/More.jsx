import Button from "@/components/ui-kit/Button";

export default function More({ query }) {
  if (!query.hasNextPage) return null;
  return (
    <div className="border-t border-border px-5 py-3">
      <Button variant="outline" size="sm" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
        Show more
      </Button>
    </div>
  );
}
