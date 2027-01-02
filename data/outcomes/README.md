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

`schema_version` is 9. Field names are stable: a rename, a removal or a change of meaning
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
  forecast from the last close, with the closed days' reports given to the forecaster as context.
- **Probabilistic forecast.** A separate forecaster gives, per index, five probabilities for the
  band the size of the move falls in (`prob_band_1` to `prob_band_5`) and three for its direction
  (`prob_up`, `prob_down`, `prob_flat`). `expected_move_level` is the most probable band (a tie
  goes to the band with the larger base rate, then the lower level) and `forecast_tilt` is the
  most probable direction when it leads the next by the tilt margin in config, otherwise neutral;
  the verdicts below are computed from those two derived values. Reports from before this have
  a level and a tilt but no probabilities.
- **Statistical model.** Since the forecaster prompt version of Jan 1, 2027 the size forecast starts
  from a statistical model's band probabilities (`model_prob_band_*`), made from market data up to
  the last close, and the forecaster moves them only for the news (`shift_band_*` is how far).
  `condition` is the label Python sets from `model_large_or_bigger`. On a morning the model could
  not run (`model_status` is `unavailable`) the forecaster starts from the base rates. The model
  is scored on its own as `baseline_model_rps_size`. Direction starts from `model_prob_up`,
  `model_prob_down` and `model_prob_flat`: flat is the part of the model's size probabilities
  inside the flat band, and the rest is split like the base rates for up and down; that starting
  point is scored as `baseline_model_brier_direction`.
- **The morning model.** Where an index's ETF has a pre-market reading at most 20 minutes old at
  the cutoff (`morning_status` is `ok`), the starting probabilities are the morning model's
  (`morning_prob_*`): the same model with one more input, the size of that reading relative to
  the typical move (`premarket_gap_to_typical`), and a direction split moved toward the reading's
  side. Its coefficients are fitted in the evening on gaps at the open. The condition label stays
  with the evening model. It is scored as `baseline_morning_rps_size` and
  `baseline_morning_brier_direction`; `shift_band_*` is then measured from it.
- **Base rates and futures.** Before that, the forecaster started from the base rates of the index's sessions
  before the report day (`base_rate_band_*`, `base_rate_up`, `base_rate_down`, `base_rate_flat`,
  counted with `forecast_flat_band_pct`) and is given the freshest pre-market
  reading, a future or an ETF, with its time and age (`futures_*`), and the day's scheduled events
  (`events_ahead` counts those still to come).
- **Scores.** For a scored day, `rps_size` is the ranked probability score of the band
  probabilities and `brier_direction` the Brier score of the direction probabilities, where the
  outcome is flat when `change_pct_graded` is inside `forecast_flat_band_pct`. Lower is better.
  Three baselines are scored the same way on the same day: the base rates as probabilities
  (`baseline_base_rate_*`), and all probability on what the pre-market reading shows, its sign for
  direction and its band for size (`baseline_futures_*`, empty without a quote). The base rates
  are whole percentages, so the baseline uses them divided by their sum.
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
| `forecaster_prompt_version` | text | Version of the index forecaster's prompt, in the same form. "unknown" for a report saved before versions were recorded; empty when the day has no forecast from the separate forecaster. | `prompts.forecaster` |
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
| `prob_band_1` | probability | The forecaster's probability that the size of the move falls in band 1 (Very small). The five sum to 1. Empty for reports from before the probabilistic forecast. expected_move_level is the most probable band. | `indexes[].forecast.band_probs[0]` |
| `prob_band_2` | probability | The forecaster's probability that the size of the move falls in band 2 (Typical). The five sum to 1. Empty for reports from before the probabilistic forecast. expected_move_level is the most probable band. | `indexes[].forecast.band_probs[1]` |
| `prob_band_3` | probability | The forecaster's probability that the size of the move falls in band 3 (Large). The five sum to 1. Empty for reports from before the probabilistic forecast. expected_move_level is the most probable band. | `indexes[].forecast.band_probs[2]` |
| `prob_band_4` | probability | The forecaster's probability that the size of the move falls in band 4 (Very large). The five sum to 1. Empty for reports from before the probabilistic forecast. expected_move_level is the most probable band. | `indexes[].forecast.band_probs[3]` |
| `prob_band_5` | probability | The forecaster's probability that the size of the move falls in band 5 (Extreme). The five sum to 1. Empty for reports from before the probabilistic forecast. expected_move_level is the most probable band. | `indexes[].forecast.band_probs[4]` |
| `prob_up` | probability | The forecaster's probability that the index closes up by at least the flat band. | `indexes[].forecast.direction_probs.up` |
| `prob_down` | probability | The forecaster's probability that the index closes down by at least the flat band. | `indexes[].forecast.direction_probs.down` |
| `prob_flat` | probability | The forecaster's probability that the change is inside the flat band. The three sum to 1. forecast_tilt is the most probable of the three when it leads the next by the tilt margin, otherwise neutral. | `indexes[].forecast.direction_probs.flat` |
| `base_rate_band_1` | percent | Base rate given to the forecaster: the share of the index's sessions before the report day whose move fell in band 1, by that day's band edges. Whole percent. | `indexes[].inputs.base_rate_bands_pct[0]` |
| `base_rate_band_2` | percent | Base rate given to the forecaster: the share of the index's sessions before the report day whose move fell in band 2, by that day's band edges. Whole percent. | `indexes[].inputs.base_rate_bands_pct[1]` |
| `base_rate_band_3` | percent | Base rate given to the forecaster: the share of the index's sessions before the report day whose move fell in band 3, by that day's band edges. Whole percent. | `indexes[].inputs.base_rate_bands_pct[2]` |
| `base_rate_band_4` | percent | Base rate given to the forecaster: the share of the index's sessions before the report day whose move fell in band 4, by that day's band edges. Whole percent. | `indexes[].inputs.base_rate_bands_pct[3]` |
| `base_rate_band_5` | percent | Base rate given to the forecaster: the share of the index's sessions before the report day whose move fell in band 5, by that day's band edges. Whole percent. | `indexes[].inputs.base_rate_bands_pct[4]` |
| `base_rate_up` | percent | Base rate given to the forecaster: the share of those sessions that closed up by at least the flat band. Whole percent. | `indexes[].inputs.base_rate_direction_pct.up` |
| `base_rate_down` | percent | The same for sessions that closed down. | `indexes[].inputs.base_rate_direction_pct.down` |
| `base_rate_flat` | percent | The same for sessions inside the flat band. | `indexes[].inputs.base_rate_direction_pct.flat` |
| `forecast_flat_band_pct` | percent | The flat band the direction base rates were counted with and the direction probabilities are scored against: the config value on the morning of the report. | `indexes[].inputs.flat_band_pct` |
| `model_status` | text | The statistical size model on that morning: ok, or unavailable when it could not run (the forecaster then started from the base rates, and the day is not in the model's record). Empty for reports from before the model. | `indexes[].model.status` |
| `model_prob_band_1` | probability | The statistical model's probability that the size of the move falls in band 1 (Very small): the forecaster's starting point. From market data through the prior close only. The five sum to 1. | `indexes[].model.band_probs[0]` |
| `model_prob_band_2` | probability | The statistical model's probability that the size of the move falls in band 2 (Typical): the forecaster's starting point. From market data through the prior close only. The five sum to 1. | `indexes[].model.band_probs[1]` |
| `model_prob_band_3` | probability | The statistical model's probability that the size of the move falls in band 3 (Large): the forecaster's starting point. From market data through the prior close only. The five sum to 1. | `indexes[].model.band_probs[2]` |
| `model_prob_band_4` | probability | The statistical model's probability that the size of the move falls in band 4 (Very large): the forecaster's starting point. From market data through the prior close only. The five sum to 1. | `indexes[].model.band_probs[3]` |
| `model_prob_band_5` | probability | The statistical model's probability that the size of the move falls in band 5 (Extreme): the forecaster's starting point. From market data through the prior close only. The five sum to 1. | `indexes[].model.band_probs[4]` |
| `model_large_or_bigger` | probability | The model's probability of a Large-or-bigger move: bands 3 to 5 together. | `indexes[].model.large_or_bigger` |
| `model_prob_up` | probability | The direction starting point given to the forecaster when the model ran: what is left after model_prob_flat, split between up and down in the proportion of base_rate_up and base_rate_down. | `indexes[].model.direction_probs.up` |
| `model_prob_down` | probability | The same for a close down. | `indexes[].model.direction_probs.down` |
| `model_prob_flat` | probability | The probability of a flat close that agrees with the model's size probabilities: the part of them inside the flat band, taking moves as spread evenly inside a band. | `indexes[].model.direction_probs.flat` |
| `condition` | label | Market conditions, set by Python from model_large_or_bigger with thresholds fixed on Jan 1, 2027 (25%, 40%, 55%): calm, normal, elevated or stressed. | `indexes[].model.condition` |
| `shift_band_1` | probability | How far the forecaster moved band 1 from its starting probability, as stored with the forecast: prob_band_1 minus morning_prob_band_1 where the morning model ran for the index, otherwise minus model_prob_band_1, each as shown to the forecaster in whole percent. The five sum to 0. | `indexes[].model.shift[0]` |
| `shift_band_2` | probability | How far the forecaster moved band 2 from its starting probability, as stored with the forecast: prob_band_2 minus morning_prob_band_2 where the morning model ran for the index, otherwise minus model_prob_band_2, each as shown to the forecaster in whole percent. The five sum to 0. | `indexes[].model.shift[1]` |
| `shift_band_3` | probability | How far the forecaster moved band 3 from its starting probability, as stored with the forecast: prob_band_3 minus morning_prob_band_3 where the morning model ran for the index, otherwise minus model_prob_band_3, each as shown to the forecaster in whole percent. The five sum to 0. | `indexes[].model.shift[2]` |
| `shift_band_4` | probability | How far the forecaster moved band 4 from its starting probability, as stored with the forecast: prob_band_4 minus morning_prob_band_4 where the morning model ran for the index, otherwise minus model_prob_band_4, each as shown to the forecaster in whole percent. The five sum to 0. | `indexes[].model.shift[3]` |
| `shift_band_5` | probability | How far the forecaster moved band 5 from its starting probability, as stored with the forecast: prob_band_5 minus morning_prob_band_5 where the morning model ran for the index, otherwise minus model_prob_band_5, each as shown to the forecaster in whole percent. The five sum to 0. | `indexes[].model.shift[4]` |
| `morning_status` | text | The morning model for this index: ok when its starting probabilities include the pre-market reading, fallback when no reading of its ETF was recent enough (the index then started from the evening model), unavailable when the morning model could not run at all. Empty for reports from before the morning model. | `indexes[].morning.status` |
| `morning_prob_band_1` | probability | The morning model's probability for band 1 (Very small): the evening model's six inputs plus the size of the pre-market reading relative to the typical move. The forecaster's starting point when morning_status is ok. | `indexes[].morning.band_probs[0]` |
| `morning_prob_band_2` | probability | The morning model's probability for band 2 (Typical): the evening model's six inputs plus the size of the pre-market reading relative to the typical move. The forecaster's starting point when morning_status is ok. | `indexes[].morning.band_probs[1]` |
| `morning_prob_band_3` | probability | The morning model's probability for band 3 (Large): the evening model's six inputs plus the size of the pre-market reading relative to the typical move. The forecaster's starting point when morning_status is ok. | `indexes[].morning.band_probs[2]` |
| `morning_prob_band_4` | probability | The morning model's probability for band 4 (Very large): the evening model's six inputs plus the size of the pre-market reading relative to the typical move. The forecaster's starting point when morning_status is ok. | `indexes[].morning.band_probs[3]` |
| `morning_prob_band_5` | probability | The morning model's probability for band 5 (Extreme): the evening model's six inputs plus the size of the pre-market reading relative to the typical move. The forecaster's starting point when morning_status is ok. | `indexes[].morning.band_probs[4]` |
| `morning_prob_up` | probability | The morning model's direction starting point: what is left after morning_prob_flat, split between up and down like the base rates and moved toward the side of the pre-market reading. | `indexes[].morning.direction_probs.up` |
| `morning_prob_down` | probability | The same for a close down. | `indexes[].morning.direction_probs.down` |
| `morning_prob_flat` | probability | The part of the morning model's size probabilities inside the flat band. | `indexes[].morning.direction_probs.flat` |
| `premarket_gap_pct` | percent | The pre-market reading the morning model used: the index's ETF against its last 4:00 PM ET close, less a dividend paid that day. | `indexes[].morning.gap_pct` |
| `premarket_gap_to_typical` | ratio | premarket_gap_pct divided by typical_move_pct, with its sign. | `indexes[].morning.gap_to_typical` |
| `premarket_age_minutes` | minutes | How old that reading was at the forecast cutoff. | `indexes[].morning.age_minutes` |
| `futures_change_pct` | percent | The pre-market reading given to the forecaster: the change of the index future from its prior settlement or, since schema 6, of an ETF on the index from its last 4:00 p.m. close, whichever was fresher. Empty when there was none. | `indexes[].inputs.futures_change_pct` |
| `futures_quote_time` | UTC time | Time of that reading. | `indexes[].inputs.futures_quote_time` |
| `futures_symbol` | text | What the reading is of: ES=F, NQ=F, YM=F or RTY=F (futures), or SPY, QQQ, DIA or IWM (ETFs). | `indexes[].inputs.futures_symbol` |
| `futures_age_minutes` | minutes | Age of the reading at the forecast cutoff. | `indexes[].inputs.futures_age_minutes` |
| `events_ahead` | count | Scheduled events given to the forecaster that were still to come at the forecast cutoff. Empty when no list was collected. | `indexes[].inputs.events_ahead` |
| `major_events_ahead` | count | Those of them that are major: a Fed decision, Fed minutes, CPI, PCE, the jobs report or GDP. Empty when no list was collected. | `indexes[].inputs.major_events_ahead` |
| `small_band_flag` | true/false | Review flag, set only when a major event was still pending: true when the forecast put more than the base rate on the smallest band (prob_band_1 above base_rate_band_1), false when it did not. Empty when no major event was pending, or without a forecast or base rate. | `indexes[].review.small_band_flag` |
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
| `rps_size` | score | Ranked probability score of the five band probabilities against the band the move fell in: the squared differences of the cumulative probabilities over the first four bands, divided by four. 0 is perfect, 1 is worst; lower is better. Empty unless the day is scored. | `indexes[].scores.rps_size` |
| `brier_direction` | score | Brier score of the up, down, flat probabilities: the sum of the three squared differences from what happened. 0 is perfect, 2 is worst; lower is better. Empty unless the day is scored. | `indexes[].scores.brier_direction` |
| `baseline_base_rate_rps_size` | score | The same ranked probability score for a forecast equal to the size base rates of that morning. | `indexes[].scores.baseline_base_rate_rps_size` |
| `baseline_base_rate_brier_direction` | score | The same Brier score for a forecast equal to the direction base rates of that morning. | `indexes[].scores.baseline_base_rate_brier_direction` |
| `baseline_futures_brier_direction` | score | The same Brier score for a forecast with all probability on the sign of the futures change, or on flat when that change is inside the flat band. Empty when there was no quote. | `indexes[].scores.baseline_futures_brier_direction` |
| `baseline_futures_rps_size` | score | The same ranked probability score for a forecast with all probability on the band the size of the futures change falls in. Empty when there was no quote. | `indexes[].scores.baseline_futures_rps_size` |
| `baseline_model_rps_size` | score | The same ranked probability score for the statistical model's probabilities (model_prob_band_1 to 5). Empty when the model did not run. | `indexes[].scores.baseline_model_rps_size` |
| `baseline_model_brier_direction` | score | The same Brier score for the direction starting point (model_prob_up, model_prob_down, model_prob_flat). Empty when the model did not run. | `indexes[].scores.baseline_model_brier_direction` |
| `baseline_morning_rps_size` | score | The same ranked probability score for the morning model's probabilities (morning_prob_band_1 to 5). Empty unless morning_status is ok. | `indexes[].scores.baseline_morning_rps_size` |
| `baseline_morning_brier_direction` | score | The same Brier score for the morning model's direction (morning_prob_up, morning_prob_down, morning_prob_flat). Empty unless morning_status is ok. | `indexes[].scores.baseline_morning_brier_direction` |
| `size_error_levels` | levels | expected_move_level - actual_move_level when there is a size verdict: positive means the forecast was too high. | `indexes[].verdicts.size_error_levels` |
| `scored` | true/false | True when the report has a forecast and was generated before the 9:30 ET open of session_date. | `flags.scored` |
| `not_scored_reason` | text | written_after_open, no_forecast or market_closed_on_report_day; empty when scored. | `flags.not_scored_reason` |
| `in_track_record` | true/false | True when the row counts in the track record on the index page. | `flags.in_track_record` |
| `not_in_record_reason` | text | written_after_open, no_forecast or market_closed_on_report_day; empty when counted. | `flags.not_in_record_reason` |
