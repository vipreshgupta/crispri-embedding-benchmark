The attention pooling network (diagram below - hover a layer for details) gives each of the nine
embeddings a weight per gene and sums them. Its kNN version reaches STRING's level on identity; its
linear head falls short. Below the diagram: the learned weights, what they mean, and a test that adds an
identity term to the loss.
