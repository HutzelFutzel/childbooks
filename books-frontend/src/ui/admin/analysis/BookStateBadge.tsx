import { CircleCheck, PencilLine } from "lucide-react";
import { Badge } from "../../components/Badge";
import { fmtDateTime } from "./format";

/**
 * Where a book stands commercially: a draft until it is paid for (print order or
 * ebook), then ready. One badge, used by the Library list and the book viewer, so
 * the two always say the same thing.
 */
export function BookStateBadge({ ordered, orderedAt }: { ordered: boolean; orderedAt: number | null }) {
  if (ordered) {
    return (
      <Badge
        tone="success"
        title={orderedAt ? `Paid for ${fmtDateTime(orderedAt)}` : "Paid for"}
        className="px-2 py-0.5 text-[11px]"
      >
        <CircleCheck className="size-3" />
        Ready
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" title="Not paid for yet" className="px-2 py-0.5 text-[11px]">
      <PencilLine className="size-3" />
      Draft
    </Badge>
  );
}
