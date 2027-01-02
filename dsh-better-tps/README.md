# @indexyz/dsh-better-tps

Live and average sustained delivery speed under the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) composer: tokens per second (TPS) and time to first token (TTFT) for the request in flight, beside the averages of the model serving it.

dsh's own figure divides all output of a session by all time since each first token. It has no live value, mixes models, and counts network stalls as generation. This plugin replaces that control and measures each model request separately.

## Install

This release supports dsh `>=0.4.0-rc.1 <0.5.0-0`. For dsh 0.3.x, install
`@indexyz/dsh-better-tps@0.3.0`.

```bash
dsh plugin --profile web add @indexyz/dsh-better-tps
```

From a checkout, build first, because a `link:` install reads the files on disk:

```bash
npm install
npm run build --workspace @indexyz/dsh-better-tps
dsh plugin --profile web add ./dsh-better-tps
```

Restart the Harness and refresh the page. Existing sessions show averages at once, because dsh has already recorded the timing of their replies; the new rules are applied when the session log is replayed.

To get the built-in control back, run `dsh plugin --profile web remove @indexyz/dsh-better-tps` and restart.

## What it shows

| State             | Figures                                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Request in flight | Live TPS and TTFT, each beside the model's average; output tokens; thinking tokens and time; the request's number from the second |
| Tools running     | Average TPS and TTFT; time since the turn started; requests and output tokens of the turn so far                                  |
| Between turns     | Average TPS and TTFT; turns and their total time; requests, output tokens and thinking tokens of the session                      |

The first icon tells whether a turn is running, completed, or did not complete. Point at a figure to see its name. Live figures are green from 75 % of the average, amber from 40 %, and red below; TTFT is compared the other way round. A lightning icon marks throughput instead of generation speed when the model has no timed rate yet (see below).

Click the control for the details: both figures compared with their averages, the current request, and the session's steps, LLM time, tool time, input and cache tokens. Once the model has ten measured requests in the last 30 days, the details also say how much slower or faster it is now than usual. **Compare all models** opens the page below.

**Settings → Performance & usage** applies here too: _Compact_ shows only TPS and TTFT inline. Clicking the control still opens the details dialog in both modes. Labels are in English and Chinese.

## Compare models

**Settings → Model speed** ranks every provider and model you used on this machine, over all sessions, by output speed or by time to first token, for the last 7 or 30 days or all time.

- The bar is the median. The line across it covers the middle 80 % of requests, so a long line means an uneven model.
- **Details** shows the figure per day, thinking and answer speed, how often the output paused, and when you last used the model.
- A model is ranked once it has ten requests that have the figure. Below the ranking, the page lists the others and says why: too few timed requests, or replies that arrive in one piece and have no speed.
- Speed figures use records measured with the sustained basis. Records written by earlier versions still count toward requests, TTFT, stalls and the burst count, but no longer enter the speed ranking.

The page reads the stored records described below, so turns from before the plugin was installed are missing. Interrupted requests are left out.

## How it measures

- **TTFT** runs from the start of the request to its first token, thinking included.
- **Sustained TPS** measures delivery at the client over the request, not server decode speed. Visible timing starts at the end of the opening arrival batch and runs to the last visible fragment, including pauses; the opening batch's tokens are excluded from the timed numerator. Stalls of 500 ms or more stay in the sustained time but are left out of the output-span diagnostic.
- **Thinking:** when the very first block is streamed reasoning with enough timing evidence (a full second, or five separated batches over at least 50 ms with 32 estimated tokens), the whole reply is timed from TTFT to the last content fragment, thinking included. A hidden block first disqualifies that basis. Later thinking adds elapsed visible-delivery time without contributing thinking tokens.
- **Usage:** settled speed prefers the provider-reported output tokens, else calibrated estimates. With a positive reasoning count, visible timing subtracts it; without one after observed thinking, raw visible estimates are used for speed while billing keeps the reported total.
- **Evidence:** a visible stream is rated only with at least five arrival batches, four separated gaps covering at least half the span, at least 50 ms of span, and either 32 timed tokens or a full second. Too little evidence leaves TPS empty rather than guessing.
- **Bursts:** a reply with at least 50 visible tokens is `few-batches` when its arrivals all fall together or fewer than five batches span under 50 ms; a timed rate above 10 000 tokens per second is `rate`. Bursts have no TPS.
- **Throughput:** settled bursts and settled replies without sustained TPS but at least 50 visible tokens record throughput: total output tokens divided by the whole request time. It feeds the fallback average shown with the lightning icon while the model has no sustained TPS average.
- **Live TPS** uses the trailing five seconds, silence included; a pause lowers it as it enters the window. It appears once the stream has the required evidence, estimates tokens from the text and corrects the estimate with the model's earlier reported counts in the session. During qualifying streamed thinking it shows calibrated thinking tokens over thinking time so far.
- **Stored diagnostics:** `activeTps` applies the adaptive 300 ms–1.5 s startup and recovery filter for diagnostics only; `endToEndTps` divides output by whole request time; `stallRatio` is stalled time over sustained time; `outputTps` and `thinkingTps` require a full second of their phase. None replaces sustained TPS.
- **Averages** belong to one provider and model in one session. The first ten requests count equally; later ones move the average by a tenth, and outliers are limited. Sustained TPS feeds the TPS average; fallback throughput feeds the throughput average; TTFT always counts; interrupted requests and failed attempts are left out.

### DSH timestamp limit

dsh records stream timestamps as whole milliseconds. The plugin therefore batches fragments in the same millisecond and treats distinct milliseconds as separated arrivals. Unlike `pi-tps`, it cannot distinguish a real sub-millisecond stream from a client queue draining in sub-millisecond steps: both appear as millisecond-spaced batches. A flush spread across multiple milliseconds can also raise the live and settled rate.

## Stored records

After each turn the plugin saves the details of every request: TTFT, thinking and output time, sustained generation time and generated tokens, speeds, active and phase diagnostics, token counts, stalls, burst flag and reason, and the sustained rate basis. The files contain no message text:

```text
<dsh home>/storages/better_tps/sessions/<session id>.json
```

The Model speed page is built from these files. Entries written by earlier versions (string burst reasons and no sustained marker) are still read: their burst flag, requests, TTFT and stalls are kept, while their speed figures are ignored. Turns that ended before the plugin was installed have no record there, although they count in the session averages. The files stay when the plugin is removed or a session is deleted; you can delete them while the Harness is stopped.

## Limits

- A model that thinks without streaming, announcing or counting its thinking gets a TPS that is too high, because hidden tokens cannot be assigned a duration. The plugin does not guess hidden thinking.
- The first request of a model in a session has a less exact live TPS, because there is no earlier count to correct it with.
- With untimed thinking, live visible speed uses raw estimates even when the model has a calibration ratio; settled usage can still correct the record.
- A buffered reply spread over more than one millisecond can be rated as streaming, and a genuinely fast stream in sub-millisecond steps cannot be told apart from such a buffer.
- Another plugin that replaces the same `activity` control conflicts with this one; dsh shows only one of them.

## Development

```bash
npm run check --workspace @indexyz/dsh-better-tps
node dsh-better-tps/test/smoke-release.ts dsh-better-tps
```

The tests need the Chromium build of the pinned Playwright. They run the real host with a local model endpoint that replies at a known pace.

## Credits and license

The measurement method and what the status line shows follow [`pi-tps`](https://github.com/ZeroClover/pi-extensions) by ZeroClover. This is an independent implementation for dsh and contains none of its code.

MIT. The icons come from dsh, also MIT.
