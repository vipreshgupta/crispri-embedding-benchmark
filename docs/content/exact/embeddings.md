<details>
<summary>Exact details - how each embedding is made and prepared</summary>

**Matching a knockdown to a vector.** Only by the screen's own Ensembl gene id (version removed); there is
no symbol fallback. A knockdown without a vector is predicted by Train Mean (and counted as a fallback).
Three ids cause most strict-id misses: HSPA14 (the screen's id differs from the one in every static table),
SOD2 and F8A1 (ids that are not genes of Ensembl 109).

**Static tables** (embpy's dataset on Hugging Face, `theislab/Embpy_Data`; the packages record no release
of their source data), used as distributed unless noted:

- *STRING functional* (512 dimensions) and *STRING node2vec* (128): protein embeddings mapped to genes
  with Ensembl 109 (a gene with several proteins keeps the smallest protein id).
- *GenePT* (3,072, unit-length rows) and *GenePT scaled* (the same vectors with every dimension z-scored
  over the genes). The *dedup* versions remove every gene whose vector is byte-identical to another
  gene's in the full table (alias collisions): 217 knockdown genes each.
- *WikiCrow* (4,096, every dimension z-scored).
- *DepMap 1,178* (CRISPR gene effects; each column - a cell line - z-scored over the genes; genes with
  any missing value dropped) and *DepMap 205* (205 columns without missing values, each identical to a
  column of the 1,178 table). The columns carry no cell-line labels.
- *PoPS* (256 principal-component scores of PoPS gene features), *Omics* (256; origin not recorded),
  *gene2vec* (200, co-expression).

**Computed here** with embpy's model wrappers (float32, last layer, no normalisation):

- *BERT base uncased* (768) and *MiniLM-L6-v2* (384) on the text "Gene ⟨symbol⟩: ⟨full name⟩.
  ⟨summary⟩" from MyGene.info, looked up by the Ensembl id; no text exceeds the 510-token window. Pooling:
  the [CLS] state, the mean, maximum or minimum over the word pieces ([CLS], [SEP] and padding excluded),
  or the last word piece.
- *ESM2* 650M (1,280), 150M (640), 35M (480) and 8M (320) on the UniProt protein (accession from
  MyGene.info by the Ensembl id): the canonical isoform, or the plain mean of every isoform's vector. Long
  proteins run in consecutive windows of 1,024 residues. Pooling: the first window's `<cls>` state, or
  mean / max / min / last over the residues of all windows.
- *HyenaDNA small 32k* (256) on Ensembl 109 GRCh38 DNA: the whole gene span, the canonical transcript's
  exons, or its introns (minus-strand genes reverse-complemented), in consecutive windows of 32,769 bases.
  Pooling: mean / max / min / last over the bases (no [CLS]: the model is causal).

**Variants and sets.** ESM2 10 per size (2 isoform options × 5 poolings), HyenaDNA 12 (3 regions ×
4 poolings), BERT and MiniLM 5 each, 12 static tables: 74 tables. With control PCA and three random sets,
78 sets per line. The site shows 20 embeddings: 19 models, each with its variant chosen per outer fold,
and control PCA.

- *Control PCA*: PCA with 50 components (seed 0) of log(1 + counts per 10,000) of the 4,000 evaluation
  controls, centred; a knockdown's vector is its gene's loading row, so only knockdowns whose gene is in
  the panel have one.
- *Random*: per gene and seed, 128 independent standard-normal values from a generator seeded with the
  SHA-256 hash of "⟨seed⟩:⟨symbol⟩" (seeds 0, 1, 2); every gene covered, identical in all lines.

**Post-processing** (8 options, chosen in the inner cross-validation): optional L2 normalisation of each
row, then optional z-scoring of each column (population SD; constant columns only centred), then optional
PCA to 50 components (exact SVD), in that order, computed in float64. Fitted on the outer training
knockdowns that have a vector (their vectors only, never responses), also inside the inner
cross-validation.

| Embedding | Knockdowns without a vector: K562 / RPE1 / HepG2 / Jurkat |
|---|---|
| STRING functional, node2vec | 14 / 16 / 16 / 18 |
| GenePT | 79 / 77 / 80 / 103 |
| GenePT dedup | 232 / 241 / 216 / 266 |
| GenePT scaled | 27 / 29 / 30 / 32 |
| WikiCrow | 113 / 122 / 122 / 104 |
| DepMap 1,178 | 38 / 49 / 55 / 47 |
| DepMap 205 | 15 / 17 / 19 / 18 |
| PoPS | 54 / 58 / 49 / 54 |
| Omics | 1 / 1 / 1 / 1 |
| gene2vec | 45 / 60 / 54 / 73 |
| BERT, MiniLM, HyenaDNA (gene span, exons) | 1 / 1 / 2 / 2 |
| HyenaDNA introns | 21 / 13 / 15 / 19 |
| ESM2 (every size) | 0 |

</details>
