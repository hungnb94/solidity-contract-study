type LogFields = Record<string, unknown>;

export type Logger = ReturnType<typeof createLogger>;

export function createLogger(write: (line: string) => void = (line) => process.stdout.write(line)) {
  const log = (level: "info" | "error", event: string, fields: LogFields = {}) => {
    const entry = { time: new Date().toISOString(), level, event, ...fields };
    write(`${JSON.stringify(entry, toLoggable)}\n`);
  };

  return {
    info: (event: string, fields?: LogFields) => log("info", event, fields),
    error: (event: string, fields?: LogFields) => log("error", event, fields),
  };
}

function toLoggable(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) {
    // The full message of an ethers error can contain the RPC URL and its key.
    const { shortMessage } = value as { shortMessage?: string };
    return { name: value.name, message: shortMessage ?? value.message };
  }
  return value;
}
