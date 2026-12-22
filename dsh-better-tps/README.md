# @indexyz/dsh-better-tps

Live and average speed under the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) composer: tokens per second (TPS) and time to first token (TTFT) for the request in flight, beside the averages of the model serving it.

dsh's own figure divides all output of a session by all time since each first token. It has no live value, mixes models, and counts network stalls. This plugin replaces that control and measures each model request separately.

## Install

This release supports dsh `>=0.3.0-rc.2 <0.4.0-0`.

```bash
dsh plugin --profile web add @indexyz/dsh-better-tps
```

From a checkout, build first, because a `link:` install reads the files on disk:

```bash
npm install
npm run build --workspace @indexyz/dsh-better-tps
dsh plugin --profile web add ./dsh-better-tps
```

Restart the Harness and refresh the page. Existing sessions show averages at once, because dsh has already recorded the timing of their replies.

To get the built-in control back, run `dsh plugin --profile web remove @indexyz/dsh-better-tps` and restart.

## What it shows

| State             | Figures                                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Request in flight | Live TPS and TTFT, each beside the model's average; output tokens; thinking tokens and time; the request's number from the second |
| Tools running     | Average TPS and TTFT; time since the turn started; requests and output tokens of the turn so far                                  |
| Between turns     | Average TPS and TTFT; turns and their total time; requests, output tokens and thinking tokens of the session                      |

The first icon tells whether a turn is running, completed, or did not complete. Point at a figure to see its name. Live figures are green from 75 % of the average, amber from 40 %, and red below; TTFT is compared the other way round. A lightning icon marks burst throughput (see below).

Click the control for the details: both figures compared with their averages, the current request, and the session's steps, LLM time, tool time, input and cache tokens. Once the model has ten measured requests in the last 30 days, the details also say how much slower or faster it is now than usual. **Compare all models** opens the page below.

**Settings → Performance & usage** applies here too: _Compact_ shows only TPS and TTFT. Labels are in English and Chinese.

## Compare models

**Settings → Model speed** ranks every provider and model you used on this machine, over all sessions, by output speed or by time to first token, for the last 7 or 30 days or all time.

- The bar is the median. The line across it covers the middle 80 % of requests, so a long line means an uneven model.
- **Details** shows the figure per day, thinking and answer speed, how often the output paused, and when you last used the model.
- A model is ranked once it has ten requests with the figure. Below the ranking, the page lists the others and says why: too few requests, or replies that arrive in one piece and have no speed.

The page reads the stored records described below, so turns from before the plugin was installed are missing. Interrupted requests are left out.

## How it measures

- **TTFT** runs from the start of the request to its first token, thinking included.
- **TPS** of a finished request uses the token count the provider reports. If the model thought, it is all output tokens divided by thinking time plus output time. Otherwise it covers only the time text was arriving.
- **Pauses** of 500 ms or more in the answer do not count as output time, and neither does text that was held back and then arrives at once.
- **Bursts:** when a provider or proxy delivers a reply in a few large pieces, its speed cannot be measured. The plugin then shows throughput: output tokens divided by the whole request time.
- **Live TPS** covers the last five seconds and appears after 1.5 seconds of output. It estimates tokens from the text and corrects the estimate with the counts reported for the model's earlier requests in the session.
- **Averages** belong to one provider and model in one session. The first ten requests count equally; later ones move the average by a tenth, and outliers are limited. Interrupted requests and failed attempts are left out.

## Stored records

After each turn the plugin saves the details of every request: TTFT, thinking and output time, speeds, token counts, stalls and burst reason. The files contain no message text:

```text
<dsh home>/storages/better_tps/sessions/<session id>.json
```

The Model speed page is built from these files. Turns that ended before the plugin was installed have no record there, although they count in the averages. The files stay when the plugin is removed or a session is deleted; you can delete them while the Harness is stopped.

## Limits

- A model that thinks without streaming, announcing or counting its thinking gets a TPS that is too high. The plugin does not guess hidden thinking.
- The first request of a model in a session has a less exact live TPS, because there is no earlier count to correct it with.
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
