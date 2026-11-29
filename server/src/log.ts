export type LogEvent = {
  task: string;
  bytes: number;
  ms: number;
  status: number;
  inTokens?: number;
  outTokens?: number;
};

export function logTask(event: LogEvent): void {
  const line: Record<string, number | string> = {
    task: event.task,
    bytes: event.bytes,
    ms: event.ms,
    status: event.status,
  };
  if (event.inTokens !== undefined) line.inTokens = event.inTokens;
  if (event.outTokens !== undefined) line.outTokens = event.outTokens;
  console.log(JSON.stringify(line));
}
