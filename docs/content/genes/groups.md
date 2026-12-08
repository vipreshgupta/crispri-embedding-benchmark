Which knockdowns can be predicted from the gene's embedding? The tables below split the knockdowns of a
line by **response strength** and by **response group**, and show how much an embedding gains over
[[model:train_mean]] on the same knockdowns.

## Read the gain, not the raw score

A single knockdown's [[metric:pds_cosine]] says as much about the knockdown as about the model:

- **Strong responses are easy for everyone.** The stronger a knockdown's response, the higher even Train
  Mean scores on it, although Train Mean knows nothing about the gene. The Spearman correlation between
  response strength and Train Mean's pds is 0.60 in [[line:k562]], 0.87 in [[line:rpe1]], 0.74 in
  [[line:hepg2]] and 0.59 in [[line:jurkat]]. In RPE1, Train Mean's pds rises from about 0.20 in the
  weakest quarter of the knockdowns to about 0.81 in the strongest.
- **The gain of a good embedding is roughly flat across strength.** STRING's gain over Train Mean is
  about the same in every strength quarter (K562: +0.18, +0.20, +0.22, +0.17 from the weakest to the
  strongest quarter); its correlation with strength is close to 0 in K562, HepG2 and Jurkat and 0.21 in
  RPE1. So the raw per-knockdown score mostly tells you how strong the response is; the gain tells you
  what the embedding adds.

That is why the tables show the **paired gain over Train Mean** and not the raw score. The same caution
applies to the [[page:single/distributions|per-knockdown spread]] and the
[[page:genes/explorer|gene explorer]]: a high value there is not, on its own, a sign that the embedding
"knows" that gene.

## Large groups of similar knockdowns cap pds

pds asks whether the prediction is closer to its own knockdown than to every other knockdown. When many
knockdowns have nearly the same response, even a prediction of the right kind of response is about as
close to the other members as to its own, so it cannot rank its own first. In RPE1, 300 knockdowns form
one group named "Mitochondrial Translation", with weak and alike responses; STRING's mean pds there is
only about 0.27 (Train Mean about 0.18). Most likely the members simply cannot be told apart: a low pds in
such a group does not mean that the kind of response was missed.

## Which groups gain most

- **Large gains** come from groups with a clear biological theme, for example Mitochondrial Translation in
  K562 (STRING +0.41 over Train Mean) and Jurkat (+0.30), mRNA splicing in K562 (+0.27), tRNA
  modification in Jurkat (+0.27) and protein glycosylation in HepG2 (+0.26).
- **Groups such as ribosome biogenesis and the spliceosome** often reach a pds of 0.85 to 0.95 with
  STRING (for example ribosome biogenesis in RPE1 0.93, small-subunit biogenesis in K562 0.94), but
  Train Mean is already high there (strong, shared responses), so the gain is smaller.
- **"No clear GO theme" groups** stay low (STRING pds about 0.3 to 0.55 in the large ones): they are often
  weak responses without a shared function.

## Caveats

- Group names are automatic GO labels, not curated annotations; see the caveats on the
  [[page:genes/umap|UMAP explorer]].
- Only the knockdowns with all nine fusion embeddings are included (the alignment gene set), and values
  are means over the seeds. The intervals are 95% bootstrap intervals over knockdowns.
