## Decisions

- **Medians and a middle-80 % range, not averages.** Across weeks, a few stalled requests would move an average. The range shows how even a model is.
- **Provider and model form one row.** The same model through two providers is one of the comparisons people want most.
- **Ten requests before ranking.** Fewer say little. Unranked models stay visible with the reason, so nobody wonders where they went.
- **The host summarises.** The browser gets a few numbers per model and day instead of every request. The browser sends its time zone, because days are the user's days.
- **One colour.** The bars compare one figure, so colour would only repeat the order.
- **Opening Settings on the page.** DSH has no call for this. The link uses the settings shell's own store, as `dsh-autocompact` does, and is left out where that store cannot be found.

## Risks

All records are read for each request. They are already in memory in DSH's storage service, and one entry per request stays small for years of use.
