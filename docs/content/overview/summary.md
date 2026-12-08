> **Bottom line.** Can a gene's embedding predict how cells respond when that gene is knocked down?
> **Yes, partly.** From the embedding alone, the best single embedding, [[model:string_functional]], gets
> {{g:string_functional:pds_cosine:all}} of the way from [[model:train_mean]] (a baseline that knows
> nothing about the gene) to the [[model:upper_bound]] (the noise ceiling) on identity,
> {{g:string_functional:delta_pearson:all}} on the pattern of the change and
> {{g:string_functional:de_wilcoxon_overlap:all}} on the significant genes. Fusion adds little on top.
>
> - **Function beats sequence.** Embeddings of what a gene does carry the signal: STRING reaches
>   {{v:string_functional:pds_cosine:all}} on [[metric:pds_cosine]], against {{v:train_mean:pds_cosine:all}}
>   for Train Mean. The protein-sequence model [[model:esm2_650m]] carries a small but clear signal
>   ({{v:esm2_650m:pds_cosine:all}}); the DNA model [[model:hyenadna]] is at chance
>   ({{v:hyenadna:pds_cosine:all}}).
> - **Fusion: a small, consistent gain.** The best fusion on identity, [[model:fusion_mkl_knn]]
>   ({{v:fusion_mkl_knn:pds_cosine:all}}), beats STRING alone by
>   {{d:fusion_mkl_knn:string_functional:pds_cosine:all}}, in every cell line; most fusions stay at
>   STRING's level. The lowest error comes from attention pooling trained
>   on pseudobulks ([[metric:pooled_r2]] {{v:fusion_attention_mean_linear:pooled_r2:all}}, STRING
>   {{v:string_functional:pooled_r2:all}}).
> - **The head matters more than the fusion method.** Heads that borrow real cells of similar knockdowns
>   (kNN) keep identity; heads that shift control cells and are trained on single cells lose the pattern
>   of the change.
>
> → [[page:single/matrix|Results]] · [[page:overview/guide|How to read this site]] ·
> [[page:overview/limitations|Limitations]]

## Start here

1. **[[page:overview/summary|Summary]]** (this page, 2 min) - the answer, the headline numbers and the
   key findings.
2. **[[page:setup/task|Task & pipeline]] and [[page:setup/metrics|Metrics]]** (5 min) - what is
   predicted, from what, and how it is scored.
3. **[[page:single/matrix|Single-embedding matrix]]** (5 min) - all 20 embeddings in four cell lines.
4. **[[page:fusion/matrix|Fusion matrix]]** (5 min) - every way of combining nine embeddings.
5. **[[page:alignment/overview|What alignment shows]] and
   [[page:alignment/vs-prediction|Alignment vs prediction]]** (5 min) - why some embeddings work better
   than others.

## Background

Measuring how cells respond to every possible gene knockdown is slow and costly. This site asks whether
**gene embeddings** - vectors that summarise what is known about a gene from protein networks, text,
fitness screens or its sequence - can predict the response to a knockdown that was never measured.

The data are the Replogle–Nadig CRISPRi Perturb-seq screens of essential genes in four human cell lines
([[line:k562]], [[line:rpe1]], [[line:hepg2]], [[line:jurkat]]). For each held-out knockdown a model
outputs predicted single cells, which Cell Eval 2 scores against the real cells. Twenty single embeddings
and 28 fusion runs (14 techniques) are compared with [[model:train_mean]] and with the
[[model:upper_bound]]. Numbers are mean ± SD over 3 random splits; "X% of the way" places a model
between Train Mean (0%) and the Upper Bound (100%).
