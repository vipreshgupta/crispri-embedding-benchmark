The only thing a model can know about a new cell line is its **control expression**: the average expression
of its control cells, which every screen measures. It is reduced to two numbers (a PCA of the training
lines' control means) and given to the ridge in two ways. **Ridge + control** adds the two numbers next to
the embedding: a shift per line, the same for every knockdown. **Ridge + control × embedding** also adds
their products with the embedding, so the effect of each embedding feature can change with the line. The
table starts with the difference to plain ridge with the same embedding.
