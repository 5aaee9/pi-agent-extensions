import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isAskParamsSchemaValid } from "./schema.ts";
import { collectValidationIssues } from "./state/normalize.ts";
import type { AskParams } from "./types.ts";

const ASK_PAYLOAD_ENTRY_TYPE = "ask:payload";
const ASK_PAYLOAD_ENTRY_VERSION = 1;

export type AskPayloadSource = "answer-extraction" | "tool";

interface AskPayloadEntryData {
  params: AskParams;
  source: AskPayloadSource;
  sourceEntryId?: string;
  timestamp: number;
  version: typeof ASK_PAYLOAD_ENTRY_VERSION;
}

export function appendAskPayload(
  pi: Pick<ExtensionAPI, "appendEntry">,
  data: Omit<AskPayloadEntryData, "timestamp" | "version">,
): void {
  pi.appendEntry(ASK_PAYLOAD_ENTRY_TYPE, {
    version: ASK_PAYLOAD_ENTRY_VERSION,
    timestamp: Date.now(),
    ...data,
  });
}

export function findLatestPayloadInCurrentBranch(
  ctx: Pick<ExtensionContext, "sessionManager">,
  source: AskPayloadSource,
): { data?: AskPayloadEntryData; invalidMatchFound: boolean } {
  const branch = ctx.sessionManager.getBranch();
  let invalidMatchFound = false;

  for (let index = branch.length - 1; index >= 0; index--) {
    const data = getAskPayloadEntryData(branch[index]);
    if (data?.source !== source) {
      continue;
    }
    if (isValidAskPayloadData(data)) {
      return { data, invalidMatchFound };
    }
    invalidMatchFound = true;
  }
  return { invalidMatchFound };
}

export function getAskPayloadEntryData(entry: unknown): Partial<AskPayloadEntryData> | undefined {
  if (
    !entry ||
    typeof entry !== "object" ||
    (entry as { type?: unknown }).type !== "custom" ||
    (entry as { customType?: unknown }).customType !== ASK_PAYLOAD_ENTRY_TYPE
  ) {
    return;
  }
  return (entry as { data?: Partial<AskPayloadEntryData> }).data;
}

export function isValidAskPayloadData(data: unknown): data is AskPayloadEntryData {
  if (!(data && typeof data === "object")) {
    return false;
  }
  const payload = data as Partial<AskPayloadEntryData>;
  if (
    payload.version !== ASK_PAYLOAD_ENTRY_VERSION ||
    (payload.source !== "tool" && payload.source !== "answer-extraction")
  ) {
    return false;
  }
  return (
    isAskParamsSchemaValid(payload.params) &&
    collectValidationIssues(payload.params, {
      allowFreeform: payload.source === "answer-extraction",
    }).length === 0
  );
}
