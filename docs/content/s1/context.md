The only thing a model can know about a new cell line is its **control expression**: the average expression
of its control cells, which every screen measures. It is reduced to two numbers (a PCA of the training
lines' control means) and given to the ridge as **Ridge + control**: the two numbers sit next to the
embedding, which adds a shift per line, the same for every knockdown. The table starts with the difference
to plain ridge with the same embedding.
