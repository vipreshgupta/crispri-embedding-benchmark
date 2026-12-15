## Does a view earn its place?

The table below removes one embedding from the fusion, or adds one, and reruns it. A row that is **better than
the full fusion** means that view was doing harm; a row at the same level means it added nothing.

Two bases are shown: concatenation with a kNN head, and attention pooling with its linear head. The added
views are a second text model, a random embedding and STRING with the genes shuffled — the last two carry no
gene information and are there to show what noise does to the fusion.
