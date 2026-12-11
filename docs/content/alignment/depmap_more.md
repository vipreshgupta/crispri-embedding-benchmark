## Why strength

DepMap records how much knocking out a gene hurts the growth of each of its cell lines (here 1,178 lines,
z-scored per line across genes, so negative means more essential than the line's average gene). Essential
genes tend to give
strong knockdown responses, and the large-scale structure of the response space is to a good part "how
strongly does this knockdown change the cells". DepMap captures much of that.

## Three pieces of evidence

1. **Essentiality follows strength.** The Spearman correlation between DepMap's mean gene effect (more
   negative = more essential) and the response strength of the knockdown is −0.486 in [[line:k562]],
   −0.600 in [[line:rpe1]], −0.532 in [[line:hepg2]] and −0.450 in [[line:jurkat]]: essential genes give
   strong responses.
2. **DepMap predicts strength; the others barely do.** A ridge regression from each embedding to the rank
   of the response strength (5-fold cross-validation, chart above) reaches a Spearman correlation of about
   0.48 with DepMap, against about 0.14 with STRING and 0.09 to 0.10 with GenePT, omics and WikiCrow,
   averaged over the lines; the other embeddings do worse.
3. **Strength explains only part of the lead.** Splitting the knockdowns at the median strength, DepMap
   keeps its lead over STRING on QSI and TSI in the weaker half of all four lines (for example K562: QSI
   0.558 for DepMap, 0.534 for STRING). In the stronger half it keeps it in RPE1, and in HepG2 on QSI only
   (TSI 0.548 against 0.550), and loses it in K562 and Jurkat: 6 of the 8 line × half cells on QSI, 5 of
   8 on TSI.

**So**: DepMap's global alignment is partly response strength - real information about a knockdown, but
not the information that tells knockdowns apart, which is what the kNN head and the identity metrics need
(compare its results in the [[page:single/matrix|benchmark]]). What else drives its global lead is open.

## How to read the chart

One bar per embedding: the cross-validated Spearman correlation between predicted and real response
strength (its rank), per cell line. 0 = no information about strength.

## Method

- **Genes**: per line, the knockdowns whose gene has all nine fusion embeddings.
- **Response strength**: the length (L2 norm) of the knockdown's delta vector (mean log-normalised
  expression of its cells minus that of the control cells), the knocked-down genes' own columns removed, not
  centred, with its expected sampling noise removed: √max(‖delta‖² − noise², 0), where noise² is the sum
  over genes of the knockdown's and the control cells' variance divided by their numbers of cells. Without
  this, knockdowns with few or variable cells would look stronger than they are. 0 = no response above the
  noise (about 2 to 4% of the knockdowns, 21 to 48 per line).
- **Prediction**: ridge regression (penalty 10 × the number of training knockdowns) on each embedding as
  the fusions see it (z-score, PCA 50) to the rank of the strength (scaled to 0-1); 5-fold
  cross-validation with the same folds for every embedding; Spearman correlation of the out-of-fold
  predictions with the truth.
- **Halves**: QSI, TSI and shared neighbours of STRING and DepMap with the real responses on all
  knockdowns, the stronger half (strength at or above the median) and the weaker half.

Real data only: no predictions and no train/test split.

## Caveats

- The analysis explains the alignment results; it is not a prediction benchmark, and it uses only the
  knockdowns whose gene has all nine fusion embeddings.
- Response strength is measured one way here (the length of the delta vector over the gene panel, minus
  its sampling noise);
  the correlations are Spearman correlations, so only the ranking of strengths matters.
- Splitting into halves is a coarse test; removing strength from the measures directly is not done yet.
