import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function boundaryMetadata(pi: ExtensionAPI): void {
  pi.on("turn_end", (event) => ({
    entries: [...event.entries, { type: "custom", customType: "boundary-probe", data: {} }],
  }));
}
