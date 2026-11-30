# Track queue outcomes

**Scenario:** A person cancels while a topic is downloading. The topic should remain available for a later retry.

Incorrect illustrative example. The catch block marks the topic complete for every interruption, including cancellation.

```ts
try {
  await downloadTopic(topic);
} catch {
  markCompleted(topic);
}
```

Better illustrative example. The coordinator distinguishes cancellation from completion. Failure classification is omitted here and remains necessary in the real queue.

```ts
const attempt = await runTopic(topic);
if (attempt.status === "cancelled") return "stop";
if (attempt.status === "completed") markCompleted(topic);
```

The actual queue also pauses after two consecutive access denials. A failed individual topic can be recorded while the queue proceeds to the next topic.
