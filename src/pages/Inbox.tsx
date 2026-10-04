import { ArrowRight, Inbox } from "lucide-react";
import { Button, Card, EmptyState, PageHeader } from "../components/ui";
import { useNavigation } from "../navigation";

export default function InboxPage() {
  const { navigate } = useNavigation();
  return (
    <>
      <PageHeader title="Review inbox" />
      <Card>
        <EmptyState
          icon={Inbox}
          title="Nothing to review"
          body="New transaction imports will appear here when import support is connected."
          action={
            <Button variant="secondary" onClick={() => navigate("transactions")}>
              View transactions <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          }
        />
      </Card>
    </>
  );
}
