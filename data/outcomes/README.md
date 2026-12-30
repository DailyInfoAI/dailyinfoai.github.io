# Outcome data

One record per report day, with the forecast for each index, the inputs it was made with, what
the index did, and how the forecast was graded.

| File | Contents |
|---|---|
| `YYYY-MM-DD.json` | One report day: day-level fields, `session`, `flags`, and `indexes`, a list with one entry per index holding `forecast`, `inputs`, `actual` and `verdicts`. |
| `all.csv` | One row per report day and index, sorted by date and then index, with the columns below. Empty cells are unknown or not applicable. |
| `all.jsonl` | The same rows as JSON, one object per line, with `null` for empty. |
| `../market/indexes.json` | The price bars. `columns` in that file gives the column order: date, open, high, low, close, volume. |

**These files are derived.** They are rebuilt on every render from the saved reports
(`data/YYYY-MM-DD.json`) and the price bars (`data/market/indexes.json`), which are the only
source of truth. Do not edit them; a re-render overwrites them, and the same inputs always give
the same files.

`schema_version` is 4. Field names are stable: a rename, a removal or a change of meaning
raises the version; new fields may be added without raising it.

## Conventions

- Percent values are in percent, not fractions: `0.62` means 0.62%.
- Numbers are written as computed, not rounded for display. The exceptions are deliberate and
  named: `change_pct_graded` is `change_pct` rounded to two decimals, because that rounded value
  is what the page shows and what every band and verdict uses; and `typical_move_pct` and the
  band edges are stored as they were given to the agent, to two decimals.
- Prices are index points as the source reports them, to the cent.
- Times are UTC, `YYYY-MM-DDTHH:MM:SSZ`. Dates are US Eastern calendar dates.
- **Pending values are `null` (empty in the CSV), never missing.** Until the report's session has
  a stored close, `session`, every `actual` value, both verdicts and the flags are null.
- A verdict of `none` means no verdict applies (a mixed or neutral tilt, a report that is not
  scored, a day the market was closed). `null` means the outcome is not known yet.

## How each value is computed

- **Session.** The report date itself, once prices for all four indexes are stored for it.
- **Closed days.** Trading days are known in advance from a checked-in NYSE calendar (weekends
  and holidays; an early-close day is an ordinary trading day). The report for a closed day makes
  no index forecast and is never graded on a later session: `market_closed` is true, `holiday`
  names the holiday if there is one, every forecast, input and actual value is null, and both
  verdicts are `none`. This also applies to reports saved before this rule that did contain a
  forecast for a closed day: it is not exported. The first trading day after closed days is
  forecast from the last close, with the closed days' reports given to the writer as context.
- **Change.** `change_pct = (close / prev_close - 1) * 100`, where `prev_close` is the close of
  the session before.
- **Typical move.** The median absolute daily percent change over the 60 sessions before
  the report day, computed that morning from the stored prices. With too few sessions stored, a
  default from config is used (`default_used`).
- **Two scales.** `news_impact_level` is the agent's judgment of how broad the day's news is
  (1 Quiet, 2 Routine, 3 Notable, 4 Major, 5 Extreme) and is never graded. The expected-move
  levels (`expected_move_level`, `actual_move_level`) measure the size of an index's move and are
  what the size verdict compares. The two are independent.
- **Bands and expected-move levels.** The four band edges are multiples of the typical move (0.5x, 1.5x, 2.5x, 4x).
  A move's level is 1 plus the number of edges that its absolute size reaches, so a move exactly
  on an edge has the higher level: 1 Very small, 2 Typical, 3 Large, 4 Very large, 5 Extreme. The edges
  saved with the report are the ones the agent was given, and the report is always graded
  against those.
- **Direction verdict.** For a positive or negative forecast tilt: `matched` when
  `change_pct_graded` is at least `flat_band_pct` in the forecast direction, `missed` when it is
  at least that far the other way, `flat` when it is smaller than the band. `none` for a mixed or
  neutral tilt, for a report that is not scored, and when there is no forecast.
- **Size verdict.** `exact` when `expected_move_level` equals `actual_move_level`, `close` when they are
  one apart, `off` when two or more apart. `size_error_levels = expected_move_level - actual_move_level`:
  positive means overestimated. `none` when the report is not scored or has no level forecast.
- **Scored.** A report is scored when it has a forecast and was generated before the 9:30 ET
  open of its session. One generated at or after the open could have seen the day's moves, so it
  gets actual values but no verdicts (`not_scored_reason` is `written_after_open`). A day with no
  articles has no forecast (`no_forecast`).
- **Volume.** Stored as the source reports it, with one exception: `^RUT` (Russell 2000) is always null: Yahoo returns the S&P 500's volume for the Russell 2000, so none is stored. A warning is
  logged at fetch time if any two other indexes ever report identical volume on a day.
- **Track record.** A row counts (`in_track_record`) when the report is scored and the market
  was open on the report date. Weekend and holiday reports have no outcome, so they are never counted.

## Fields

Columns of `all.csv` and keys of `all.jsonl`, in order. The per-day JSON holds the same values,
grouped.

| Field | Unit | Meaning | In the per-day JSON |
|---|---|---|---|
| `schema_version` | integer | Version of these files' shape. It changes only when a field is renamed, removed or changes meaning. | `schema_version` |
| `date` | date | The report date (US Eastern). | `date` |
| `index` | key | sp500, nasdaq, dow or russell2000. | `indexes[].index` |
| `index_name` | text | The index's full name. | `indexes[].name` |
| `symbol` | text | The symbol used with the price source. | `indexes[].symbol` |
| `generated_at` | UTC time | When the report was generated. | `generated_at` |
| `window_start` | UTC time | Start of the news window the report covers. | `window_start` |
| `window_end` | UTC time | End of the news window. | `window_end` |
| `model` | text | The model that wrote the report; empty when there were no articles. | `model` |
| `writer_prompt_version` | text | Version of the writer's prompt: the date its text last changed and a hash of the text, as 2026-12-30.1a2b3c4d. "unknown" for a report saved before versions were recorded; empty when there were no articles. | `prompts.writer` |
| `verifier_prompt_version` | text | Version of the fact checker's prompt, in the same form. "unknown" for a report saved before versions were recorded; empty when the report was not verified. | `prompts.verifier` |
| `news_impact_level` | level 1-5 | News impact, the badge: how broad the day's news is, judged by the agent (1 Quiet, 2 Routine, 3 Notable, 4 Major, 5 Extreme). Not derived from the index levels. Empty when there were no articles. | `news_impact_level` |
| `overall_tilt` | tilt | The day's tilt: the S&P 500 forecast tilt. Empty when the market was closed that day. | `overall_tilt` |
| `items_critical` | count | Report items in the Critical tier. | `items.critical` |
| `items_high` | count | Report items in the High tier. | `items.high` |
| `items_medium` | count | Report items in the Medium tier. | `items.medium` |
| `items_low` | count | Report items in the Low tier. | `items.low` |
| `article_count` | count | Articles read for the report. | `article_count` |
| `story_count` | count | Report items after merging, all tiers. | `story_count` |
| `flat_band_pct` | percent | Config outcome_band_pct at render time: a move smaller than this is Flat for the direction verdict. | `flat_band_pct` |
| `forecast_tilt` | tilt | positive, negative, mixed or neutral. Empty when there is no forecast for this index. | `indexes[].forecast.tilt` |
| `expected_move_level` | level 1-5 | Expected move: the forecast size of the index's move (1 Very small, 2 Typical, 3 Large, 4 Very large, 5 Extreme). Empty when the report has no such forecast. | `indexes[].forecast.expected_move_level` |
| `forecast_reason` | text | The agent's one-sentence reason. | `indexes[].forecast.reason` |
| `typical_move_pct` | percent | The index's typical move given to the agent: the median absolute daily change over the sessions before the report day, rounded to two decimals as the agent saw it. | `indexes[].inputs.typical_move_pct` |
| `sessions_used` | count | Daily changes the typical move was computed from (60 normally). | `indexes[].inputs.sessions_used` |
| `default_used` | true/false | True when too few sessions were stored and the default from config was used instead. | `indexes[].inputs.default_used` |
| `band_edge_1_pct` | percent | Lower edge of level 2: moves below it are level 1. | `indexes[].inputs.band_edges_pct[0]` |
| `band_edge_2_pct` | percent | Lower edge of level 3. | `indexes[].inputs.band_edges_pct[1]` |
| `band_edge_3_pct` | percent | Lower edge of level 4. | `indexes[].inputs.band_edges_pct[2]` |
| `band_edge_4_pct` | percent | Lower edge of level 5: moves at or above it are level 5. | `indexes[].inputs.band_edges_pct[3]` |
| `session_date` | date | The trading session the outcome uses: the report date itself. Empty while pending and when the market was closed that day. | `session.date` |
| `market_closed` | true/false | True when the market was closed on the report date (a weekend or a holiday): there is no forecast and no outcome, so every forecast, input and actual value is empty. Known in advance from the trading calendar, so never empty. | `session.market_closed` |
| `holiday` | text | The holiday's name when the market was closed for one; empty on a weekend and on a trading day. | `session.holiday` |
| `prev_close` | index points | Close of the session before session_date. | `indexes[].actual.prev_close` |
| `open` | index points | Open on session_date. | `indexes[].actual.open` |
| `high` | index points | High on session_date. | `indexes[].actual.high` |
| `low` | index points | Low on session_date. | `indexes[].actual.low` |
| `close` | index points | Close on session_date. | `indexes[].actual.close` |
| `volume` | shares | Volume on session_date as the source reports it; empty when the source has none or it is known to be wrong (see Volume). | `indexes[].actual.volume` |
| `change_pct` | percent | (close / prev_close - 1) * 100, unrounded. | `indexes[].actual.change_pct` |
| `change_pct_graded` | percent | change_pct rounded to two decimals: the value shown on the page and the one every band and verdict uses. | `indexes[].actual.change_pct_graded` |
| `multiple_of_typical` | ratio | abs(change_pct_graded) / typical_move_pct, unrounded. | `indexes[].actual.multiple_of_typical` |
| `actual_move_level` | level 1-5 | The level of the actual move on the expected-move scale: 1 plus the number of band edges that abs(change_pct_graded) reaches. | `indexes[].actual.actual_move_level` |
| `direction_verdict` | verdict | matched, missed, flat or none. | `indexes[].verdicts.direction` |
| `size_verdict` | verdict | exact, close, off or none. | `indexes[].verdicts.size` |
| `size_error_levels` | levels | expected_move_level - actual_move_level when there is a size verdict: positive means the forecast was too high. | `indexes[].verdicts.size_error_levels` |
| `scored` | true/false | True when the report has a forecast and was generated before the 9:30 ET open of session_date. | `flags.scored` |
| `not_scored_reason` | text | written_after_open, no_forecast or market_closed_on_report_day; empty when scored. | `flags.not_scored_reason` |
| `in_track_record` | true/false | True when the row counts in the track record on the index page. | `flags.in_track_record` |
| `not_in_record_reason` | text | written_after_open, no_forecast or market_closed_on_report_day; empty when counted. | `flags.not_in_record_reason` |
