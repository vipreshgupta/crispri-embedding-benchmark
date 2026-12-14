## In short

- **Ridge λ** without the control expression: {{s1k:ridge}}. None at the edge of the grid.
- **Ridge λ** with the control expression: {{s1k:ctx}}. {{s1c:edge:ctx}} choices sit at the smallest λ of
  the grid; the inner score is flat there, so a wider grid would change nothing (see the checks).
- **kNN k**: {{s1k:knn}}. A large k averages many neighbours and moves the prediction towards the training
  average - the choice for the embeddings with little information.
- **One donor line**: the measured change of the most similar line can beat the average of all three - [[line:k562]] and
  [[line:jurkat]], the two blood lines, are each other's best donor.
- **Checks**: {{s1c:passed}} automatic checks passed and {{s1c:failed}} failed; an independent re-check
  rebuilt the pipeline and found no bug.
