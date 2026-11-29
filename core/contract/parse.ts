import { issueKind } from "./errors";
import { tasks, type TaskName, type TaskRequestOf, type TaskResponseOf } from "./tasks";

export type SchemaIssue = "too_large" | "invalid_request";

export type ParseResult<T> = { ok: true; data: T } | { ok: false; issue: SchemaIssue };

export function parseTaskRequest<N extends TaskName>(name: N, data: unknown): ParseResult<TaskRequestOf<N>> {
  const parsed = tasks[name].request.safeParse(data);
  if (!parsed.success) return { ok: false, issue: issueKind(parsed.error) };
  return { ok: true, data: parsed.data as TaskRequestOf<N> };
}

export function parseTaskResponse<N extends TaskName>(
  name: N,
  request: TaskRequestOf<N>,
  data: unknown,
): ParseResult<TaskResponseOf<N>> {
  const task = tasks[name];
  const parsed = task.response.safeParse(data);
  if (!parsed.success) return { ok: false, issue: issueKind(parsed.error) };
  if (!task.idsHold(request as never, parsed.data as never)) {
    return { ok: false, issue: "invalid_request" };
  }
  return { ok: true, data: parsed.data as TaskResponseOf<N> };
}
