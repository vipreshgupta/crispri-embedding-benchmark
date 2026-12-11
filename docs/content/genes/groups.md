Which knockdowns can be predicted from the gene's embedding? The tables below split the knockdowns of a
line by **response strength** and by **response group**, and show how much an embedding gains over
[[model:train_mean]] on the same knockdowns.

## Read the gain, not the raw score

A single knockdown's [[metric:pds_cosine]] says as much about the knockdown as about the model:

- **Strong responses are easy for everyone.** The stronger a knockdown's response, the higher even Train
  Mean scores on it, although Train Mean knows nothing about the gene. The Spearman correlation between
  response strength and Train Mean's pds is 0.69 in [[line:k562]], 0.86 in [[line:rpe1]], 0.83 in
  [[line:hepg2]] and 0.68 in [[line:jurkat]]. In RPE1, Train Mean's pds rises from about 0.19 in the
  weakest quarter of the knockdowns to about 0.81 in the strongest.
- **The gain of a good embedding varies far less with strength than the raw score.** From the weakest
  to the strongest quarter, Train Mean's pds rises 2.4- to 4.2-fold, while STRING's gain over Train Mean
  stays in a narrow band (K562: +0.15, +0.21, +0.22, +0.19 from the weakest to the strongest quarter). The
  gain is smallest in the weakest quarter in every line, and its correlation with strength is close to 0
  in K562, HepG2 and Jurkat (0.07 to 0.10) and 0.24 in RPE1. So the raw per-knockdown score mostly tells you how strong the response is; the gain tells you
  what the embedding adds.

That is why the tables show the **paired gain over Train Mean** and not the raw score. The same caution
applies to the [[page:single/distributions|per-knockdown spread]] and the
[[page:genes/explorer|gene explorer]]: a high value there is not, on its own, a sign that the embedding
"knows" that gene.

## Weak responses cap pds

pds asks whether the prediction is closer to its own knockdown's real response than to the other
knockdowns' (a random prediction scores 0.5 on average). A weak measured response is mostly sampling
noise, so even a prediction of the right kind of response is far from it, and closer to many stronger
responses of other knockdowns. In RPE1, 344 knockdowns form one group named "Mitochondrial Translation",
the weakest group of the line; STRING's mean pds there is only about 0.26 (Train Mean about 0.18), below
the 0.5 of a random prediction. The group's size cannot explain this: even if every prediction were closer
to all the other members of its group than to any other knockdown, its pds would still be at least about
0.77 (1 − 343/1,498). Most of the drop comes from the weak, noise-dominated responses, so a low pds here
does not by itself show that the embedding missed the kind of response.

## Which groups gain most

- **Large gains** come from groups with a clear biological theme, for example Mitochondrial Translation in
  K562 (STRING +0.43 over Train Mean), Jurkat (+0.31) and HepG2 (+0.27), protein glycosylation in Jurkat
  (+0.31), HepG2 (+0.29) and RPE1 (+0.27), and mRNA splicing in K562 (+0.26).
- **Ribosome biogenesis groups** reach a pds of 0.79 to 0.96 with STRING (for example ribosome biogenesis
  in RPE1 0.90, small-subunit biogenesis in K562 0.96), but Train Mean is already high there (0.63 to
  0.88: strong, shared responses), so the gain is smaller (+0.04 to +0.19).
- **"No clear GO theme" groups** stay low (STRING pds about 0.3 to 0.5 in those with 80 knockdowns or
  more): they are often weak responses without a shared function.

## Caveats

- Group names are automatic GO labels, not curated annotations; see the caveats on the
  [[page:genes/umap|UMAP explorer]].
- Only the knockdowns with all nine fusion embeddings are included (the alignment gene set), and values
  are means over the seeds. The intervals are 95% bootstrap intervals over knockdowns.
