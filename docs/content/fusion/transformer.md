**What this page shows.** The transformer fusion: the one model on this site in which the embeddings of a
gene exchange information through **self-attention**. The diagram below goes through it layer by layer;
hover a box for details.

## How it works

1. **Tokens.** Each of the nine embeddings of a gene becomes one token, made of its own linear layer (50 → 128)
   plus a learned "embedding type" vector that tells the network which embedding the token came from.
2. **CLS token.** A learned extra token is put in front, giving 10 tokens per gene. It has no input of its
   own; it collects information from the others and becomes the gene's summary.
3. **Encoder.** One or two standard transformer encoder layers with layer normalisation before each block
   (pre-norm): self-attention with 4 heads, then a feed-forward block (128 → 256 → 128), each with a
   residual connection and dropout (0.1 or 0.3). Two layers were chosen in 34 of the 36 folds.
4. **Masked padding.** A missing embedding is a padding token that no other token can attend to.
5. **Output.** The CLS token's output goes through a final layer normalisation and a linear head
   (128 → 50) that predicts the shift of expression in PCA-50 space, applied to real control cells.

With two layers the network has about 332,000 parameters. It is trained like attention pooling - squared
error of each training knockdown's average shift, AdamW, full batch, early stopping on the inner folds -
and the final model trains for about 75 epochs.

**Self-attention, not cross-attention.** Every token attends to every other token of the *same* gene.
There is no cross-attention anywhere on this site: each prediction has a single input, the gene's
embeddings, so there is nothing else to attend to.

## Results

| | [[metric:pds_cosine]] | [[metric:delta_pearson]] | [[metric:pooled_r2]] |
|---|---|---|---|
| [[model:fusion_transformer_linear]] | {{v:fusion_transformer_linear:pds_cosine:all}} | {{v:fusion_transformer_linear:delta_pearson:all}} | {{v:fusion_transformer_linear:pooled_r2:all}} |
| [[model:fusion_attention_linear]] | {{v:fusion_attention_linear:pds_cosine:all}} | {{v:fusion_attention_linear:delta_pearson:all}} | {{v:fusion_attention_linear:pooled_r2:all}} |
| [[model:fusion_concat_linear_linear]] | {{v:fusion_concat_linear_linear:pds_cosine:all}} | {{v:fusion_concat_linear_linear:delta_pearson:all}} | {{v:fusion_concat_linear_linear:pooled_r2:all}} |
| [[model:fusion_attention_knn]] | {{v:fusion_attention_knn:pds_cosine:all}} | {{v:fusion_attention_knn:delta_pearson:all}} | {{v:fusion_attention_knn:pooled_r2:all}} |

All four lines, mean ± SD over 3 seeds; click a value for the per-line numbers.

- **More machinery, same place.** With about four times the parameters of attention pooling, the
  transformer lands where every linear-head model lands, including the plain concatenation with a linear
  head and no fusion network at all.
- **The limit is the head, not the way the embeddings are mixed.** The kNN head on the attention network's
  fused vector does better on the pattern of the change; see [[page:fusion/heads|Heads matter most]].

## Caveats

- One small grid was tried (1 or 2 layers × dropout 0.1 or 0.3, width 128, 4 heads); larger networks and
  other training targets were not tested.
- The DE metrics of the fusion runs exist for seed 0 only.
