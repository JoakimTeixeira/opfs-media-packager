# Track queue outcomes

When a person cancels while a Topic is downloading, the Track queue must keep that Topic unfinished so it remains available when the person resumes the Track.

The following incorrect example catches every rejection from `downloadTopic` (the operation that downloads a Topic) and calls `markCompleted` (the queue update that records the Topic as complete). That makes cancellation look like success:

```typescript
interface Topic {
  title: string;
}

declare function downloadTopic(topic: Topic): Promise<void>;
declare function markCompleted(topic: Topic): void;

async function downloadAndRecord(topic: Topic): Promise<void> {
  try {
    await downloadTopic(topic);
  } catch {
    markCompleted(topic);
  }
}
```

The declarations give the example enough context to identify the Topic and the two queue operations. They describe the operations' inputs and results, while their implementations belong to the extension. Cancellation must remain distinct from completion or failure, so the queue handles the Topic result directly. This small TypeScript example maps three outcomes to queue actions. The real coordinator also classifies failures and decides when to pause the queue.

```typescript
type TopicOutcome = "completed" | "cancelled" | "failed";
type QueueAction = "mark-complete" | "keep-unfinished" | "apply-failure-policy";

function queueAction(outcome: TopicOutcome): QueueAction {
  if (outcome === "cancelled") return "keep-unfinished";
  if (outcome === "completed") return "mark-complete";

  return "apply-failure-policy";
}

queueAction("cancelled"); // "keep-unfinished"
```

For the input `cancelled`, the function returns `keep-unfinished`, which leaves the Topic available for resume.

The download coordinator schedules Topics and saves each result. It can record one Topic's failure and continue, while a broader failure pauses the queue. The [design guideline](../design-guidelines.md#give-each-topic-result-one-queue-action) explains how those outcomes differ.
