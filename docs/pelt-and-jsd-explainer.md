# PELT & Jensen-Shannon Divergence — How Musical Eras Works

This document explains the two statistical methods behind the Musical Eras feature, grounded entirely in the structure of your listening data.

---

## The Problem We're Solving

Your listening history is a continuous stream of events. Over time, the music you reach for changes — sometimes gradually, sometimes sharply. The goal is to find those shifts automatically and mark them as era boundaries, without you having to define them manually.

We need an algorithm that can answer: **"At which points in time did your listening taste change significantly?"**

---

## Step 1 — Turning Listens Into Weekly Distributions

Before any algorithm runs, we convert raw listen events into a structured time series.

Each week becomes a **probability distribution over artists** — a vector that describes how your listening was spread across artists that week.

**Example:**

| Week | Frank Ocean | SZA | Daniel Caesar | Other |
|------|-------------|-----|---------------|-------|
| Week 1 | 0.42 | 0.31 | 0.15 | 0.12 |
| Week 2 | 0.38 | 0.35 | 0.18 | 0.09 |
| Week 3 | 0.05 | 0.08 | 0.02 | 0.85 |
| Week 4 | 0.04 | 0.06 | 0.01 | 0.89 |

Weeks 1–2 look similar. Week 3 looks very different — something shifted. PELT is what finds that boundary precisely.

The full artist space is large (every artist you have ever listened to), so distributions are sparse vectors. Artists not listened to in a given week receive a small smoothing value (Laplace smoothing) rather than exactly zero, which prevents the divergence calculation from breaking on unseen artists.

---

## Part 1 — Jensen-Shannon Divergence (JSD)

Jensen-Shannon Divergence is how we **measure the distance between two listening distributions**. It answers: "How different is this week's listening from that week's?"

### The Intuition

Imagine Week 1 as a playlist that is 42% Frank Ocean, 31% SZA, and so on. Week 3 is almost entirely other artists. If you overlay those two playlists, they barely overlap. JSD quantifies that non-overlap as a number between 0 and 1:

- **JSD = 0.0** — identical distributions (you listened to exactly the same mix of artists)
- **JSD = 1.0** — completely non-overlapping distributions (no shared listening at all)
- **JSD ≈ 0.05–0.15** — normal week-to-week variation
- **JSD ≈ 0.3+** — significant taste shift, candidate era boundary

### Why JSD and Not Something Simpler?

JSD has three properties that make it right for this use case:

1. **Symmetric** — the distance from Week A to Week B equals the distance from Week B to Week A. Direction doesn't matter.
2. **Bounded** — always between 0 and 1, so thresholds are interpretable across different listening volumes.
3. **Handles sparse data well** — unlike some divergences, it does not blow up to infinity when one distribution assigns zero probability to an artist the other does.

### How JSD Is Computed

For two distributions P and Q, JSD is computed via their average M = (P + Q) / 2:

```
JSD(P, Q) = (KL(P || M) + KL(Q || M)) / 2
```

Where KL is Kullback-Leibler divergence. In practice, `scipy.spatial.distance.jensenshannon(p, q)` computes this directly. We use the **square root** of JSD to get a proper metric (the Jensen-Shannon distance), which is what `scipy` returns by default.

**In your data, we compute JSD between adjacent weekly windows**, not just adjacent weeks. A rolling window of `window_days` (default: 30 days / ~4 weeks) smooths over noisy individual weeks before comparing segments.

---

## Part 2 — PELT (Pruned Exact Linear Time)

JSD tells us how different any two windows are. PELT uses that measure to find the **optimal set of changepoints** across your entire listening history — the specific weeks where your taste demonstrably shifted.

### The Core Idea

PELT is a **dynamic programming algorithm** that finds the segmentation of your time series that minimises a total cost. The cost of a segment is the internal JSD spread across that segment — how much the listening distributions within that era vary from each other. A good era has low internal spread (consistent taste) and high separation from adjacent eras (clear taste shift at the boundary).

A **penalty** term is added for each changepoint introduced. This prevents the algorithm from declaring a new era every single week — it must be worth it. The penalty (`β`) is the key configurable parameter.

### PELT's Efficiency: The Pruning Step

Naively finding the optimal segmentation requires checking every possible combination of breakpoints — exponential time. PELT achieves **linear time** (O(n)) by pruning candidate split points that can never be part of the optimal solution.

**The pruning rule:** If a candidate changepoint location `t` has already accumulated higher cost than any other candidate up to the current time step, it cannot improve the solution going forward — it is discarded permanently.

This is what the diagram below illustrates:

```
                    ┌─────────────────────────────────────┐
                    │         LOAD ORDERED SEQUENCE        │
                    │  Weekly artist distributions, Week 1 │
                    │  through present. n = total weeks.   │
                    └──────────────────┬──────────────────┘
                                       │
                                       ▼
                    ┌─────────────────────────────────────┐
              ┌────►│      EVALUATE CANDIDATE SPLITS       │
              │     │  For each active candidate split     │
              │     │  point t, compute:                   │
              │     │  cost(segment) + β (penalty)         │
              │     │  using JSD as the segment cost.      │
              │     └──────────────────┬──────────────────┘
              │                        │
              │                        ▼
              │     ┌─────────────────────────────────────┐
              │     │       IS CANDIDATE PRUNABLE?         │
              │     │  Can this split point t ever lead    │
              │     │  to a better solution than the       │
              │     │  current best?                       │
              │     └────────┬─────────────────┬──────────┘
              │              │ YES             │ NO
              │              ▼                 │
              │     ┌────────────────┐         │ RETAIN
              │     │ PRUNE DEAD END │         │ ACTIVE
              │     │ Discard t from │         │ CANDIDATE
              │     │ candidate set. │         │
              │     │ It cannot be   │         │
              │     │ optimal.       │         │
              │     └────────────────┘         │
              │                                ▼
              │     ┌─────────────────────────────────────┐
              │     │       MORE OBSERVATIONS LEFT?        │
              │     │  Have we processed all n weeks?      │
              │     └────────┬─────────────────┬──────────┘
              │              │ YES             │ NO
              └──────────────┘                 │ SEQUENCE
              ADVANCE TIME STEP                │ COMPLETE
                                               ▼
                    ┌─────────────────────────────────────┐
                    │      OUTPUT OPTIMAL CHANGEPOINTS     │
                    │  Returns the week indices where era  │
                    │  boundaries occur — the final set of │
                    │  penalised segmentation breakpoints. │
                    └─────────────────────────────────────┘
```

### Applied to Your Listening Data

| PELT concept | In your data |
|---|---|
| Ordered sequence | Weekly listening distributions, oldest → newest |
| Observation | One week's artist probability vector |
| Segment cost | Mean JSD between all distribution pairs within an era |
| Penalty β | Stored in `analytics_config` as `era_detection.js_divergence_threshold` |
| Changepoint | A week where your taste demonstrably shifted — an era boundary |
| Pruning | Candidate boundary weeks discarded when they cannot improve the optimal partition |
| Output | List of boundary dates → stored in `musical_eras` |

### Minimum Segment Length

A constraint is applied: no era can be shorter than `era_detection.min_segment_days` (default: 14 days). This prevents the algorithm from detecting a "new era" from a single week of unusual listening — a binge of one artist during a long drive, for example.

Similarly, the algorithm only runs when there is at least `cold_start.musical_eras_days` (default: 90 days) of history with an average of `cold_start.musical_eras_min_weekly_listens` (default: 20) listens per week. Below this threshold, the signal is too sparse to be meaningful.

---

## How They Work Together

```
listens table
     │
     │  GROUP BY week, artist
     │  Compute distribution vectors
     ▼
Weekly artist distributions
[Week 1: {Frank Ocean: 0.42, SZA: 0.31, ...}]
[Week 2: {Frank Ocean: 0.38, SZA: 0.35, ...}]
[Week 3: {Other artists: 0.85, ...          }]
[Week N: ...]
     │
     │  Apply rolling window (window_days)
     │  Smooth with Laplace prior
     ▼
Smoothed distribution series (n observations)
     │
     │  PELT algorithm
     │  Cost function = JSD between segment distributions
     │  Penalty = era_detection.js_divergence_threshold
     │  Min segment = era_detection.min_segment_days
     ▼
Changepoint indices
[Week 3, Week 17, Week 31, ...]
     │
     │  Convert to date ranges
     │  Compute era statistics (dominant artists, diversity, listens)
     ▼
era_detection_runs row (logged for reproducibility)
     │
     │  If was_applied = true
     ▼
musical_eras rows
[Era 1: 2026-12-14 → 2027-01-20, title: null (user to name)]
[Era 2: 2027-01-21 → 2027-03-10, title: null                ]
[Era 3: 2027-03-11 → ongoing,    title: null                ]
```

---

## Configurable Parameters

All thresholds are stored in `analytics_config` and can be updated without redeployment:

| Parameter | Default | Effect |
|---|---|---|
| `era_detection.js_divergence_threshold` | `0.1` | Penalty β — higher = fewer, broader eras |
| `era_detection.min_segment_days` | `14` | Minimum era length — prevents noise eras |
| `era_detection.window_days` | `30` | Rolling window size for smoothing |
| `cold_start.musical_eras_days` | `90` | Minimum history before detection runs |
| `cold_start.musical_eras_min_weekly_listens` | `20` | Minimum weekly volume for valid signal |

---

## What the Algorithm Will Not Do

- It will not invent an era when no meaningful shift exists. If your taste is consistent throughout a period, PELT returns a single segment with no boundaries.
- It will not name eras. `title` and `description` in `musical_eras` are always null until you fill them in.
- It will not use AI to interpret your listening. The labels are yours.
- It will not overwrite your manually edited era titles when re-detection runs. `was_applied = true` only updates boundary dates and statistics, never user-authored fields.

---

## Python Implementation Reference

```python
import ruptures as rpt
import numpy as np
from scipy.spatial.distance import jensenshannon

# distributions: np.ndarray of shape (n_weeks, n_artists)
# Each row is a probability vector summing to 1.

def compute_era_boundaries(distributions: np.ndarray, penalty: float, min_segment: int) -> list[int]:
    """
    Returns week indices where era boundaries occur.
    Uses PELT with a custom JSD-based cost function.
    """
    algo = rpt.Pelt(model="rbf", min_size=min_segment).fit(distributions)
    breakpoints = algo.predict(pen=penalty)
    return breakpoints[:-1]  # last element is always n (end of series)
```

The `rbf` cost model approximates Gaussian cost on the distribution space. For the final implementation, a custom cost class using JSD directly will be evaluated in the exploration notebooks before being promoted to `analytics/models/eras.py`.

---

*This document is a living reference. Update it as the exploration notebooks in `analytics/notebooks/` refine the parameter choices.*
