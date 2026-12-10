Which knockdowns can be predicted from the gene's embedding? The tables below split the knockdowns of a
line by **response strength** and by **response group**, and show how much an embedding gains over
[[model:train_mean]] on the same knockdowns.

## Read the gain, not the raw score

A single knockdown's [[metric:pds_cosine]] says as much about the knockdown as about the model:

- **Strong responses are easy for everyone.** The stronger a knockdown's response, the higher even Train
  Mean scores on it, although Train Mean knows nothing about the gene. The Spearman correlation between
  response strength and Train Mean's pds is 0.67 in [[line:k562]], 0.86 in [[line:rpe1]], 0.81 in
  [[line:hepg2]] and 0.65 in [[line:jurkat]]. In RPE1, Train Mean's pds rises from about 0.19 in the
  weakest quarter of the knockdowns to about 0.81 in the strongest.
- **The gain of a good embedding is roughly flat across strength.** STRING's gain over Train Mean is
  about the same in every strength quarter (K562: +0.17, +0.21, +0.21, +0.18 from the weakest to the
  strongest quarter); its correlation with strength is close to 0 in K562, HepG2 and Jurkat (0.05 to
  0.09) and 0.23 in RPE1. So the raw per-knockdown score mostly tells you how strong the response is; the gain tells you
  what the embedding adds.

That is why the tables show the **paired gain over Train Mean** and not the raw score. The same caution
applies to the [[page:single/distributions|per-knockdown spread]] and the
[[page:genes/explorer|gene explorer]]: a high value there is not, on its own, a sign that the embedding
"knows" that gene.

## Large groups of similar knockdowns cap pds

pds asks whether the prediction is closer to its own knockdown than to every other knockdown. When many
knockdowns have nearly the same response, even a prediction of the right kind of response is about as
close to the other members as to its own, so it cannot rank its own first. In RPE1, 344 knockdowns form
one group named "Mitochondrial Translation", with weak and alike responses (the weakest group of the
line); STRING's mean pds there is only about 0.26 (Train Mean about 0.18). Most likely the members simply cannot be told apart: a low pds in
such a group does not mean that the kind of response was missed.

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
