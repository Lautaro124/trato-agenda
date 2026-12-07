-- Los embeddings pasan de openai/text-embedding-3-small a
-- qwen/qwen3-embedding-8b. La columna sigue en 1536 dimensiones, pero los
-- vectores de un modelo no se pueden comparar con los del otro, y
-- "embeddingHash" es sólo del texto: no detecta que cambió el modelo.
-- Se borran y el indexador los recalcula; mientras tanto, la búsqueda sigue
-- por texto. No cambia "updatedAt" ni ningún dato del producto.
UPDATE "Producto"
SET "embedding" = NULL, "embeddingHash" = NULL
WHERE "embedding" IS NOT NULL OR "embeddingHash" IS NOT NULL;
