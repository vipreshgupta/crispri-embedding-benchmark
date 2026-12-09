**What this page shows.** Control runs that change one thing about a fusion and keep everything else
fixed, for two fusions: concatenation with the kNN head ([[model:fusion_concat_knn]]) and attention pooling
with the linear head ([[model:fusion_attention_linear]]).

- **Leave one embedding out** (9 runs each): the fusion without STRING, without DepMap, and so on. If the
  score drops, the left-out embedding was helping.
- **Without HyenaDNA + gene2vec**: the two weakest embeddings removed together.
- **DepMap without this line**: DepMap's columns for the screened cell line removed (for K562 also a
  K562-derived line; for RPE1, five RPE1-derived clones) - does DepMap help only because it contains
  knockout data from the same cells?
- **+ MiniLM**: a tenth embedding (a general sentence model on the gene's text).
- **+ random embedding** and **+ shuffled STRING**: capacity checks. Both add an input with no real
  information (shuffled STRING keeps STRING's structure but assigns it to the wrong genes). A fusion that
  is robust should not change; one that overfits would get worse.

**How to read the charts.** Each bar is the control run *minus* its base run (4-line mean), on the metric
chosen above the chart. For a metric where higher is better, such as pds cosine, below zero means the change
hurt and above zero that it helped; for an error metric (lower is better) it is the other way round. Bars
near zero: no effect.

## Main messages

The leave-one-out runs exist for seed 0 only, so they are compared here with the base run's seed 0
(typed values, all-lines mean of seed 0); the other control runs with the base run's 3-seed mean.

- **Concatenation needs STRING most** - without it [[metric:pds_cosine]] drops from 0.619 to 0.601
  (seed 0; [[model:ctrl_concat_knn__minus_string_functional]]).
- **HyenaDNA hurts plain concatenation**: without it the score goes up from 0.619 to 0.637 (seed 0;
  [[model:ctrl_concat_knn__minus_hyenadna]]). Without HyenaDNA and gene2vec, over 3 seeds:
  {{v:ctrl_concat_knn__minus_hyenadna_gene2vec:pds_cosine:all}}, against
  {{v:fusion_concat_knn:pds_cosine:all}} for the base run.
- **Attention pooling relies most on DepMap and STRING**: base 0.607 (seed 0), without DepMap 0.597,
  without STRING 0.599. Adding a random or shuffled embedding barely changes it
  ({{v:ctrl_attention_linear__plus_random:pds_cosine:all}} and
  {{v:ctrl_attention_linear__plus_shuffled_string_functional:pds_cosine:all}}, base
  {{v:fusion_attention_linear:pds_cosine:all}}).
- **DepMap's contribution does not come from the screened line itself**: removing that line's columns
  changes almost nothing ({{v:ctrl_concat_knn__minus_depmap_line:pds_cosine:all}} for concatenation, base
  {{v:fusion_concat_knn:pds_cosine:all}}).

## Caveats

- Leave-one-out runs exist for **seed 0 only**; their bars are the difference to the base run's seed 0,
  with no ±. The other control runs have 3 seeds and are paired with the base run seed by seed.
  Differences smaller than the base run's spread between seeds (about 0.003 on pds cosine) are not
  meaningful.
- Control runs were scored with the fast metric set: they have **no DE metrics** and no combined scores.
- Similar control runs exist for concatenation with the ridge head and for concatenation with a linear head;
  they are in the [[page:fusion/all-runs|All runs]] table.
