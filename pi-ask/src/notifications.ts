import { exec } from "node:child_process";
import { promisify } from "node:util";
import type { AskConfig } from "./config/schema.ts";
import type { AskQuestion } from "./types.ts";

const execAsync = promisify(exec);
const DEFAULT_TITLE = "pi ask";
const EVENT = "question.waiting";
const MAX_MESSAGE_LENGTH = 120;
const COMMAND_TIMEOUT_MS = 5000;
const WHITESPACE_PATTERN = /\s+/gu;
const OSC_CONTROL_PATTERN = /\p{Control}/gu;

interface AskNotificationPayload {
  event: typeof EVENT;
  message: string;
  title: string;
}

interface NotificationAttempt {
  channel: string;
  error?: string;
  status: "attempted" | "failed" | "skipped";
}

export function createQuestionWaitingNotification(
  question: Pick<AskQuestion, "label" | "prompt">,
): AskNotificationPayload {
  const message = `Question waiting: ${singleLine(question.label || question.prompt)}`;
  return {
    event: EVENT,
    title: DEFAULT_TITLE,
    message:
      message.length <= MAX_MESSAGE_LENGTH
        ? message
        : `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`,
  };
}

export async function notifyQuestionWaiting(
  config: AskConfig,
  payload: AskNotificationPayload,
  signal?: AbortSignal,
): Promise<NotificationAttempt[]> {
  if (!config.notifications.enabled) {
    return [{ channel: "notifications", status: "skipped" }];
  }
  const attempts: NotificationAttempt[] = [];
  for (const channel of config.notifications.channels) {
    attempts.push(await notifyChannel(channel, payload, signal));
  }
  return attempts;
}

async function notifyChannel(
  channel: AskConfig["notifications"]["channels"][number],
  payload: AskNotificationPayload,
  signal?: AbortSignal,
): Promise<NotificationAttempt> {
  const type = typeof channel === "string" ? channel : channel.type;
  if (signal?.aborted || (type !== "command" && !process.stdout.isTTY)) {
    return { channel: type, status: "skipped" };
  }
  try {
    switch (type) {
      case "bell":
        process.stdout.write("\x07");
        return { channel: type, status: "attempted" };
      case "osc9":
        process.stdout.write(`\x1b]9;${sanitizeOsc(payload.message)}\x07`);
        return { channel: type, status: "attempted" };
      case "osc777":
        process.stdout.write(
          `\x1b]777;notify;${sanitizeOsc(payload.title).replaceAll(";", ":")};${sanitizeOsc(payload.message).replaceAll(";", ":")}\x07`,
        );
        return { channel: type, status: "attempted" };
      case "command": {
        if (typeof channel === "string") {
          return { channel: type, status: "failed", error: "Missing command" };
        }
        await execAsync(channel.command, {
          env: {
            ...process.env,
            ASK_NOTIFY_EVENT: payload.event,
            ASK_NOTIFY_MESSAGE: payload.message,
            ASK_NOTIFY_TITLE: payload.title,
          },
          timeout: COMMAND_TIMEOUT_MS,
        });
        return { channel: type, status: "attempted" };
      }
      default:
        return { channel: String(type), status: "skipped" };
    }
  } catch (error) {
    return {
      channel: type,
      error: error instanceof Error ? error.message : String(error),
      status: "failed",
    };
  }
}

function singleLine(value: string): string {
  return value.replace(WHITESPACE_PATTERN, " ").trim();
}

function sanitizeOsc(value: string): string {
  return singleLine(value).replace(OSC_CONTROL_PATTERN, "");
}
