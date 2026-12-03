## Decisions

Keep each child in Pi's text mode so Pi selects its final answer and maps failure, abort and output-length stops to process exit codes. In hosts with usage accounting, load a probe-only extension that writes a single structured usage record to stderr when an assistant message completes. Streaming updates, reasoning and system prompts do not consume the existing one-MiB output budget.

Process usage for each attempt before deciding to retry. Pass the child provider, response model (or selected model when absent) and usage object to Pi. A cancelled session cannot receive late entries. Keep the existing output limit and timeout. Only complete records can yield usage.
