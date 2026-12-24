"use client";

import { useNoteTemplates } from "@/lib/hospital/queries";
import PageHeader from "@/components/ui-kit/PageHeader";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import TemplateEditor from "@/components/consult/TemplateEditor";


function TemplatesPage() {
  const { data, isLoading, error } = useNoteTemplates();

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Administration"
        title="Note templates"
        description="The shape of a consultation note: which fields a clinician sees, in what order, and whether they are free text or a choice. Changes are configuration, not code."
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6">
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-8 w-72 animate-pulse rounded bg-muted" />
            <div className="h-72 animate-pulse rounded-xl bg-muted" />
          </div>
        ) : (
          data && <TemplateEditor templates={data.resolved} saved={data.saved} />
        )}
      </div>
    </div>
  );
}

export default TemplatesPage;
