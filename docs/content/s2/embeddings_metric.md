## The same runs, one metric at a time

The matrix above puts four metrics side by side. This table takes one metric at a time, over all eight,
and can show each embedding's **difference to the training average** instead of its value.

Each row is one embedding, each column group one cell line and the mean of the four. The head (kNN or ridge),
its parameter and the preprocessing are **chosen inside every fold**, so a row is "this embedding, used as well
as the inner cross-validation could".

The two control rows at the bottom — a random vector per gene, and the line's own control cells put through
the same PCA — carry no information about which gene was knocked down, so they should sit at a guess. Read
every real embedding against them, not against zero.
