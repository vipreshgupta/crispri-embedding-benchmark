## Why the controls gain too: memorisation

Every test knockdown was also measured in the training lines. So even a random vector that is fixed for each
gene works as a name tag for the knockdown: with a very small λ the ridge can partly memorise the training
responses of that knockdown. With the control expression the inner cross-validation often chose the
smallest λ of the grid ({{s1c:edge:ctx}} choices), and the random and shuffled controls rise from
{{s1v:emb__random_view,emb__shuffled-string_functional:pds_cosine:range}} with plain ridge to
{{s1v:emb_ctx_int__random_view,emb_ctx_int__shuffled-string_functional:pds_cosine:range}} with
ridge + control × embedding. Real embeddings get the same help, so their gain should be read against the
gain of the controls.

## Control expression alone

Without an embedding the control expression gives the same prediction for every knockdown of a line, so its
PDS stays at the level of a guess ({{s1v:ctx:pds_cosine:range}}). It predicts an average change for the
held-out line instead of the training average, which lowers the error a little (Delta MSE
{{s1d:ctx:train_mean:delta_mse:range}} against the training average).
