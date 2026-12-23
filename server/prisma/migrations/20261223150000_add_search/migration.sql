-- Accent-free copies of titles and messages, searched with LIKE '%word%' (ADR-0007).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "titleSearch" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Message" ADD COLUMN "searchText" TEXT NOT NULL DEFAULT '';

-- Existing rows: the same steps as normalizeSearch() in server/src/search/normalize.ts.
UPDATE "Conversation" SET "titleSearch" = lower(translate(
  regexp_replace(normalize("title", NFD), '[\u0300-\u036f]', '', 'g'), 'đĐ', 'dd'));

UPDATE "Message" SET "searchText" = lower(translate(
  regexp_replace(normalize(COALESCE((
    SELECT string_agg(part->>'text', '' ORDER BY n)
    FROM jsonb_array_elements("parts") WITH ORDINALITY AS t(part, n)
    WHERE part->>'type' = 'text'
  ), ''), NFD), '[\u0300-\u036f]', '', 'g'), 'đĐ', 'dd'))
WHERE jsonb_typeof("parts") = 'array';

-- CreateIndex
CREATE INDEX "Conversation_titleSearch_idx" ON "Conversation" USING GIN ("titleSearch" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Message_searchText_idx" ON "Message" USING GIN ("searchText" gin_trgm_ops);
