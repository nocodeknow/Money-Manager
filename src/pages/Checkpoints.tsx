import { Card, PageHeader } from "../components/ui";
import { CheckpointsCard } from "../features/checkpoints/checkpoints";

export default function CheckpointsPage() {
  return (
    <>
      <PageHeader title="Checkpoints" subtitle="Reconcile your books and review checkpoint history." />
      <Card className="min-w-0 overflow-hidden rounded-2xl shadow-none">
        <CheckpointsCard />
      </Card>
    </>
  );
}
