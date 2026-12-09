## Two prediction heads

A **head** turns the embedding of a new gene into predicted cells. Both heads below output real-looking
single cells, so the prediction can be scored exactly like real data.

**kNN - borrow the cells of similar knockdowns.** Find the *k* training knockdowns whose genes are closest
to the new gene in the embedding. Each predicted cell is a real cell of one of these *k* knockdowns, picked
at random. *k* is chosen from 1, 2, 3, 5, 10, 20 and 50.

**Ridge - shift control cells.** Learn a linear map (ridge regression) from the embedding to the
knockdown's shift in expression, measured in a 50-dimensional PCA space of log-normalised expression
fitted on the fold's training and control cells. Each training cell contributes its own shift (the cell
minus a random control cell of the same batch), weighted so that every knockdown counts equally. To
predict, the shift is applied to real control cells: each cell's counts are scaled gene by gene, so genes
a cell does not express stay at zero. The ridge strength α is chosen from 0.1, 1, 10, 100, 1,000 and
10,000.

## Choosing the settings

For each embedding and outer fold, the inner cross-validation ([[page:setup/splits|Splits]]) tries every
combination of head, *k* or α, preprocessing (L2 normalisation, z-score, PCA to 50 dimensions) and model
variant, and scores its predicted cells by their **energy distance** to the real cells of the
inner-validation knockdowns. The choice has two steps: within each variant, the head, parameter and
preprocessing with the lowest energy on the knockdowns the variant covers; then the variant with the
lowest energy when Train Mean's energy is counted for the knockdowns it does not cover. The winner is used
for the outer fold.

**kNN wins almost everywhere: 841 of the 864 fold choices (97%).** Without the random embeddings,
control-cell PCA and Best single, which always chose kNN, it is 661 of 684. Genes that are close in a
useful embedding tend to have similar knockdown responses, and the kNN head uses that directly: its
predicted cells are real cells of the most similar training knockdowns. All 23 ridge choices are DepMap:
both versions in [[line:k562]] ([[model:depmap_1178]] 9 of 9 folds, [[model:depmap_205]] 8 of 9) and
[[model:depmap_1178]] in [[line:jurkat]] (6 of 9).

## Best single (chosen per fold)

[[model:best_single]] is not one embedding. In each outer fold it is the single embedding (with its chosen
settings) whose inner energy distance was lowest - a choice made on the training knockdowns only, as a user
without access to the test knockdowns would make it. In [[line:rpe1]] the training folds mostly pick
DepMap, usually the 205-line version ([[model:depmap_205]]: 6 of 9 folds, [[model:depmap_1178]] 2); in the
other lines mostly STRING node2vec. The random embeddings and control-cell PCA are not candidates.

Choosing by inner energy distance does not always pick the embedding that is best on pds: STRING
functional alone scores {{v:string_functional:pds_cosine:all}}, higher than Best single
({{v:best_single:pds_cosine:all}}), mainly because Best single picks DepMap in RPE1
({{v:best_single:pds_cosine:rpe1}} vs {{v:string_functional:pds_cosine:rpe1}}).

## The table below

One row per model, cell line, seed and fold: the head, its parameter (*k* or α), the model variant and the
inner energy distance of the choice. Use it to see how stable a model's choices are.
