import { useEffect, useState } from "react";
import type { ClassificationActivity, ClassificationStatus } from "../../../shared/live-classification";
import type { RawEventStatus } from "../../../shared/raw-ingest";
import { Button, Modal, Tabs } from "../../components/ui";
import { apiRepository } from "../../data/repository";

const api = apiRepository.classification;
const statusLabels: Record<ClassificationStatus, string> = {
  processed: "Sent to Inbox",
  ignored: "Ignored",
  pending: "Kept pending",
  error: "Failed",
};
const emptyMessages: Record<RawEventStatus, string> = {
  pending: "No pending alerts.",
  processed: "No alerts sent to Inbox.",
  ignored: "No ignored alerts.",
};
const dateTime = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function ClassificationActivityDialog({
  onClose,
  onClassified,
}: {
  onClose: () => void;
  onClassified: () => void;
}) {
  const [tab, setTab] = useState<RawEventStatus>("pending");
  const [data, setData] = useState<ClassificationActivity | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState<"run" | "load" | null>(null);

  useEffect(() => {
    let active = true;
    void api.loadActivity(tab).then(
      (result) => {
        if (active) setData(result);
      },
      (failure: Error) => {
        if (active) setError(failure.message);
      },
    );
    return () => {
      active = false;
    };
  }, [tab, refresh]);

  const reload = () => {
    setError("");
    setData(null);
    setRefresh((n) => n + 1);
  };

  async function loadMore(cursor: string) {
    setBusy("load");
    setError("");
    try {
      const result = await api.loadActivity(tab, cursor);
      setData((current) => current && { ...result, events: [...current.events, ...result.events] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load more alerts.");
    } finally {
      setBusy(null);
    }
  }

  async function classifyPending() {
    setError("");
    setBusy("run");
    try {
      let cursor: string | undefined;
      do {
        const result = await api.run(cursor);
        cursor = result.nextCursor ?? undefined;
      } while (cursor);
      setData(await api.loadActivity(tab));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not classify pending alerts.");
    } finally {
      setBusy(null);
      onClassified();
    }
  }

  return (
    <Modal
      title="Classification activity"
      onClose={onClose}
      width="max-w-3xl"
      scrollBody
      busy={Boolean(busy)}
      footer={
        <>
          <Button variant="secondary" onClick={reload} disabled={Boolean(busy)}>
            Refresh
          </Button>
          <Button
            variant="primary"
            loading={busy === "run"}
            disabled={Boolean(busy) || !data?.canClassify || data.pendingCount === 0}
            onClick={() => void classifyPending()}
          >
            Classify pending now
          </Button>
        </>
      }
    >
      {data && (
        <div className="mb-4 space-y-1 text-sm text-sand-11">
          <p>
            {data.pendingCount} pending · Last result {data.lastStatus ? statusLabels[data.lastStatus] : "—"}
            {data.lastFinishedAt ? ` · ${dateTime(data.lastFinishedAt)}` : ""}
          </p>
          {data.lastError && <p className="text-red-11">{data.lastError}</p>}
          {!data.canClassify && (
            <p>Enable live classification and agent imports in Settings to classify pending alerts.</p>
          )}
        </div>
      )}
      <Tabs
        idPrefix="classification"
        label="Classification status"
        tabs={[
          { value: "pending", label: "Unclassified" },
          { value: "processed", label: "Classified" },
          { value: "ignored", label: "Ignored" },
        ]}
        value={tab}
        onChange={(next: RawEventStatus) => {
          if (busy || next === tab) return;
          setError("");
          setData(null);
          setTab(next);
        }}
      />
      <div role="tabpanel" id="classification-panel" aria-labelledby={`classification-tab-${tab}`}>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-11">
            {error}
          </p>
        )}
        {!data && !error && (
          <p role="status" className="py-4 text-sm text-sand-11">
            Loading alerts…
          </p>
        )}
        {data && data.events.length === 0 && (
          <p className="py-4 text-sm text-sand-11">{emptyMessages[tab]}</p>
        )}
        {data && (
          <ul className="divide-y divide-sand-5">
            {data.events.map((event) => (
              <li key={event.id} className="py-3 text-sm">
                <details>
                  <summary className="cursor-pointer break-words text-sand-12">
                    {event.subject || event.sender || event.bodyText.replace(/\s+/g, " ").slice(0, 100)}
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sand-12">{event.bodyText}</p>
                </details>
                <p className="mt-1 break-words text-xs text-sand-11">
                  {event.source} · {dateTime(event.processedAt ?? event.receivedAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {data?.nextCursor && (
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            disabled={Boolean(busy)}
            loading={busy === "load"}
            onClick={() => void loadMore(data.nextCursor!)}
          >
            Load more
          </Button>
        )}
      </div>
    </Modal>
  );
}
