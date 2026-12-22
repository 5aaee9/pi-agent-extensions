# Tasks

## 1. Package and host contracts

- [x] 1.1 Create the package skeleton from the closest existing dsh package: manifest, Loader patch, build and test configuration, licence, root workspace entry, lockfile.
- [x] 1.2 In a real `dsh web` page, show that a placeholder with the id `activity` replaces the built-in control and that a `betterTps` projection value reaches it. Revise the design before continuing if either fails.

## 2. Measurement

- [x] 2.1 Implement the token estimator with results independent of fragment size.
- [x] 2.2 Implement request timing, thinking and output phases, stalls and the live window.
- [x] 2.3 Implement settled TPS, burst detection, throughput, token counts and calibration samples.

## 3. Host projection

- [x] 3.1 Fold requests, retries, compactions, interruptions and routes into per-model averages and ratios, skipping malformed records.
- [x] 3.2 Publish a view whose reference changes only when a displayed value changes.
- [x] 3.3 Test through the pinned session store and projection registry with recorded streams of known timing, including restart and checkpoint restore.
- [x] 3.4 Store one record per turn in the `better_tps` storage domain; test it across a restart, an interrupted turn and a fork.
- [x] 3.5 Measure the first-open cost of a long log and record the result here. Result: 100 turns, 1,000 requests of 30 s and 1.5 million fragments fold in about 0.57 s, once.

## 4. Composer control

- [x] 4.1 Drive live figures from the session event source, including replay after a reconnect, with a timer only while a request is in flight.
- [x] 4.2 Render the status line from HTML elements and icons for waiting, streaming, tool and idle states, the compact form, narrow windows and the dialog, with English and Chinese labels and an error boundary.
- [x] 4.3 Test in Chromium against a local model server with paced replies: waiting, streaming, hidden reasoning, pause, burst, tool call, stop, reload during a stream, display mode, and removal of the plugin.

## 5. Documentation and release

- [x] 5.1 Write the package README, including the measurement rules, the credit to `pi-tps` and the known limits, and add the root README row.
- [x] 5.2 Write the release smoke script and record a `minor` release intent.
- [x] 5.3 Run format, lint, typecheck, build and the host tests; install the package into a throwaway dsh profile and run the browser tests and the smoke script there. Done with an installed DSH 0.3.0-rc.2.
- [ ] 5.4 Run the browser tests and the smoke script on the pinned DSH 0.3.0-rc.4. Left to the pull request's CI: rc.4 does not start with the Node builds of the development machine (`node-addon-require-builtin unsupported`).
- [x] 5.5 Archive the change and run the release gate on the committed branch.
