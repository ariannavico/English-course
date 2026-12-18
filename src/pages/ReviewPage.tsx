import { PageHeader } from "@/components/layout/PageHeader";
import { ReviewRunner } from "@/features/review/ReviewRunner";

/** Spaced-repetition review at /review. Works through the items you added to
 * review from any study section, on two independent tracks. */
export function ReviewPage() {
  return (
    <div className="stack">
      <PageHeader
        title="Review"
        description="Go back over what you added to review, spaced out over time, on two skills: recognising and producing."
      />
      <ReviewRunner />
    </div>
  );
}
