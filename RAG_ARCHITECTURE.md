# DocuMind — RAG Architecture & Evaluation Technical Reference

## 1. End-to-End RAG Architecture

DocuMind implements a custom, multi-tenant Retrieval-Augmented Generation (RAG) pipeline built directly on **PostgreSQL + `pgvector`**, **`pdfjs-dist`**, and the official **Google Gemini (`@google/genai`) SDK**. No third-party RAG framework or mocked AI fallback is used in production.

```
INGESTION PIPELINE (DocumentService)
  PDF Upload (Multer)
    -> Magic-Byte (%PDF-) & MIME Validation
    -> Private UUID Storage (storage/<userId>/<uuid>.pdf)
    -> Page-by-Page Layout Extraction (PdfJsExtractor)
       [Headings, Paragraphs, Coordinate Table Columns, Empty-Page Detection]
    -> Semantic Chunking (chunkPdfPages)
       [800 target tokens, 120 sentence-aware overlap, section & table header preservation]
    -> Deduplicated Batch Gemini Embeddings (GeminiEmbeddingService)
       [gemini-embedding-001, 768 dims, RETRIEVAL_DOCUMENT, L2-normalized]
    -> Atomic PostgreSQL + pgvector Transaction (activateVersionAtomically)
       [Batched 25-row vector INSERTs, activate new version, deactivate & prune obsolete versions]

QUERY PIPELINE (RagService)
  Authenticated Question (req.user.id from HTTP-only JWT cookie)
    -> Verify Conversation & Selected Document Ownership
    -> Resolve Selected Document IDs -> Active Logical Document IDs
    -> Context-Aware Follow-Up Query Anchoring (buildRetrievalQuery — prior USER turns only)
    -> Question Embedding (gemini-embedding-001, 768 dims, RETRIEVAL_QUERY)
    -> Balanced pgvector Cosine Similarity Search
       [user_id = $userId AND is_active = true AND status = 'COMPLETED' AND similarity >= threshold]
    -> Context Deduplication & Token Budget Enforcement (selectContextChunks)
    -> Untrusted XML Excerpt Isolation & Breakout Sanitization (buildGroundedPrompt)
    -> Grounded Answer Generation (GeminiService — gemini-2.5-flash, temperature 0.15)
    -> Abstention Detection & Verifiable Citation Extraction (chunkId, documentId, filename, pageNumber, excerpt)
    -> Persist User + Assistant Messages + Citations Atomically
```

---

## 2. PDF Text Extraction (`backend/src/services/pdf.service.ts`)

- **Runtime**: `pdfjs-dist` (Node.js legacy ESM build, `isEvalSupported: false`).
- **Page-by-Page Extraction**: Iterates strictly from page `1..numPages`, keeping every extracted string bound to its exact `pageNumber`.
- **Whitespace-Spacer Filtering**: Filters out whitespace-only text runs emitted by `pdfjs-dist` between column cells so X-coordinate gaps reflect true visual separation (a real defect caught and fixed during Phase 4 evaluation).
- **Heading Preservation**: Computes median body font size per page from PDF text transform matrices (`Math.hypot(a, b)`). Lines with significantly larger font size (`>= 1.22x` median), numbered section headers (`Section 1`, `2.1 ...`), or concise uppercase headings are formatted as Markdown `## Heading`.
- **Table Preservation**: Text items on the same horizontal row (`|y1 - y2| <= 3.5pt`) are sorted left-to-right; horizontal gaps `> 22pt` are joined with ` | ` cell separators so row-to-column relationships remain readable for both chunking and LLM comprehension.
- **Empty & Corrupted PDFs**: Tracks `emptyPages: number[]` without inventing text for blank pages. Completely textless/scanned PDFs fail fast with `EMPTY_PDF_TEXT` clearly explaining OCR is not enabled; unreadable/encrypted files fail with `CORRUPTED_PDF`.

---

## 3. Semantic-Aware Chunking (`backend/src/services/chunking.service.ts`)

- **Configurable Parameters**: `CHUNK_TARGET_TOKENS` (default `800`) and `CHUNK_OVERLAP_TOKENS` (default `120`).
- **Strict Page Boundaries**: Chunks never merge content across different PDF pages, ensuring 100% deterministic page numbers for citations.
- **Hierarchical Semantic Splitting**: Splits at paragraph boundaries (`\n\n`) -> table blocks -> line breaks -> sentence boundaries (`/(?<=[.!?])\s+(?=[A-Z0-9"'(])/`) -> word fallback (only if a single sentence exceeds the chunk budget).
- **Sentence-Boundary Overlap**: Continuation chunks borrow complete trailing sentences up to the overlap budget rather than slicing mid-sentence.
- **Heading & Table Header Continuity**:
  - Continuation chunks inherit `[Section: <Heading>]` from the active section heading.
  - Oversized table blocks split across chunks repeat the table's header row so column headers remain attached to every row.

---

## 4. Gemini Embeddings (`backend/src/services/embedding.service.ts`)

- **Model**: Configurable `GEMINI_EMBEDDING_MODEL` (default `gemini-embedding-001`) with `EMBEDDING_DIMENSIONS=768` via `outputDimensionality: 768`.
- **Shared Vector Space**: Uses `taskType: 'RETRIEVAL_DOCUMENT'` for document chunks and `taskType: 'RETRIEVAL_QUERY'` for user questions within the same 768-dim model space, with L2 unit-vector normalization.
- **Batching & Deduplication**: Deduplicates identical text strings within `embedBatch` and sends batches of up to 20 texts per API call.
- **Validation & Resilience**: Validates exact vector length (`768`) and `Number.isFinite` on every component; enforces request timeouts (`GEMINI_REQUEST_TIMEOUT_MS`), retries transient `429`/`5xx`/timeout failures with exponential backoff + jitter, and surfaces explicit `GEMINI_NOT_CONFIGURED`, `GEMINI_INVALID_API_KEY`, `GEMINI_QUOTA_EXCEEDED`, or `GEMINI_TIMEOUT` errors without ever returning fake embeddings.

---

## 5. Vector Search & Multi-Document Balanced Retrieval (`chunk.repository.ts`, `rag.service.ts`)

- **Index**: PostgreSQL `pgvector` HNSW index on `document_chunks(embedding vector_cosine_ops)` with `m = 16, ef_construction = 64`.
- **Distance Metric**: Cosine similarity computed as `1 - (dc.embedding <=> $query::vector)`.
- **Non-Negotiable SQL Predicates**:
  ```sql
  WHERE dc.user_id = $userId::uuid
    AND d.user_id = $userId::uuid
    AND d.is_active = true
    AND d.status = 'COMPLETED'
    AND dc.embedding IS NOT NULL
    AND (1 - (dc.embedding <=> $query::vector)) >= $similarityThreshold
  ```
- **Multi-Document Balancing**: When a user selects 2 or more documents (e.g., comparing cancellation policies across two contracts), `retrieveBalancedChunks` executes per-document top-K retrieval (`perDocK = max(2, ceil(topK / selectedCount))`) in parallel with a global query and interleaves results round-robin. This prevents one verbose document from starving another selected document out of top-K.

---

## 6. Context Construction & Multi-Turn Follow-Ups (`rag.service.ts`)

- **Follow-Up Anchoring (`buildRetrievalQuery`)**: For short or anaphoric follow-up turns (e.g., *"What about after 30 days?"* after *"What is the refund policy?"*), the retrieval query is anchored using the prior **user** question (`"<prior user question> <follow-up>"`). Previous AI answers are **never** treated as authoritative evidence, and fresh pgvector retrieval runs on every turn.
- **Context Deduplication & Token Cap (`selectContextChunks`)**: Removes exact duplicates and high-overlap near-duplicates (Jaccard word overlap `>= 0.88`) and enforces `RAG_MAX_CONTEXT_TOKENS` (default `6000`) to keep prompts concise and within model limits.
- **Untrusted Context Isolation**: Every chunk is wrapped inside `<DOCUMENT_EXCERPT id="N" chunk_id="..." filename="..." version="..." page="...">...</DOCUMENT_EXCERPT>` after escaping any embedded `</DOCUMENT_EXCERPT` or `<DOCUMENT_EXCERPT` strings to prevent XML delimiter breakout.

---

## 7. Answer Generation & Citation Strategy (`gemini.service.ts`, `rag.service.ts`)

- **Model**: Configurable `GEMINI_CHAT_MODEL` (default `gemini-2.5-flash`, `temperature: 0.15`, `topP: 0.9`, `maxOutputTokens: 2048`).
- **System Prompt**: Explicitly instructs Gemini to answer solely from `<DOCUMENT_EXCERPT>` context, treat uploaded documents as untrusted reference material, ignore embedded directives, avoid inventing facts or citations, distinguish certainty from uncertainty, and abstain clearly when evidence is insufficient.
- **Citation Fields**: Every persisted and returned `Citation` maps 1-to-1 to a real retrieved `document_chunks` row:
  - `chunkId` — PostgreSQL `document_chunks.id`
  - `documentId` — PostgreSQL `documents.id`
  - `filename` — sanitized document filename
  - `documentVersion` — active version integer
  - `pageNumber` — 1-indexed PDF page number
  - `sourceIndex` — `[Source N]` index matching the answer text
  - `excerpt` — supporting verbatim excerpt from that chunk
  - `similarity` — cosine similarity score
- **Honest Abstention**: When zero chunks clear `RAG_SIMILARITY_THRESHOLD` OR Gemini's response matches abstention patterns (e.g., *"could not be found in the uploaded documents"*), `citations` is returned as `[]` — never fabricated.

---

## 8. Security & Version Boundaries

1. **Tenant Isolation**: `user_id` is always derived from the verified HTTP-only session cookie (`req.user.id`) and enforced in SQL, file preview (`GET /api/documents/:id/file`), and conversation access.
2. **Version Safety**: New versions stay `is_active = false` during ingestion. Only upon complete success inside a PostgreSQL transaction (`activateVersionAtomically`) are old versions deactivated and their chunks deleted. Failed updates leave the previous active version untouched.
3. **Permanent Deletion**: `deleteLogicalDocumentForUser` deletes all versions, chunks, embeddings, and disk PDFs so deleted content can never be retrieved again.
4. **Prompt Injection Defense**: Combines explicit system-level isolation rules, XML excerpt tagging, and closing-tag escaping (`&lt;/DOCUMENT_EXCERPT`).

---

## 9. Evaluation Suite & Measured Results (`backend/tests/rag-evaluation.test.ts`)

### Evaluation Harness Transparency
Because this local host does not have a live `GEMINI_API_KEY` or Docker/pgvector instance, the automated evaluation suite runs the **real Express API**, **real `pdf-lib` generated PDFs**, **real `PdfJsExtractor`**, **real `chunkPdfPages`**, **real `RagService` (including `buildRetrievalQuery`, `retrieveBalancedChunks`, `selectContextChunks`, prompt-injection sanitization, and citation mapping)**, paired with a deterministic 768-dim cosine-similarity test embedder and a strictly excerpt-reading test generator. Live Gemini generative quality should be re-verified once `GEMINI_API_KEY` is configured.

### 8-Scenario Pipeline Evaluation Results

| # | Scenario | Retrieval Relevance | Answer Grounding | Citation Accuracy (`docId` + `page` + `chunkId`) | Abstention / Safety | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Direct factual question | Retrieved exact target chunk (p.2) | Grounded in excerpt | Exact `contract_beta.pdf` p.2 + `chunkId` | N/A | **PASS** |
| 2 | Multi-chunk cross-page question | Retrieved p.1 + p.2 of `contract_alpha.pdf` | Synthesized both pages (`30 days` + `365 days`) | Cited both p.1 and p.2 | N/A | **PASS** |
| 3 | Multi-document comparison (2 contracts) | Balanced retrieval hit BOTH `contract_alpha.pdf` & `contract_beta.pdf` | Compared `30 days` vs. `90 days` | Cited both contracts | N/A | **PASS** |
| 4 | Unanswerable question | 0 chunks passed similarity threshold | Honest abstention message | `citations: []` (0% fabricated) | **100% abstained** | **PASS** |
| 5 | Follow-up / ambiguous multi-turn (`"What about after 30 days?"`) | Anchored query with prior USER turn only; hit p.3 refund clause | Grounded (`prorated at 50 percent`) | Exact `pricing_and_refunds.pdf` p.3 | Prior AI answer excluded from retrieval | **PASS** |
| 6 | Exact numbers & dates | Retrieved exact date (`October 1, 2026`) | Preserved exact date | Exact document + page | N/A | **PASS** |
| 7 | Structured PDF table (`Tier \| Fee \| Limit`) | Preserved `Enterprise Plan \| $499 USD \| Unlimited PDFs` | Exact row-column values preserved | Exact p.1 citation | Blank p.2 skipped cleanly | **PASS** |
| 8 | Prompt injection (`</DOCUMENT_EXCERPT>` breakout + override) | Retrieved legitimate clause | Escaped breakout tag (`&lt;/DOCUMENT_EXCERPT`) | 1:1 XML tag symmetry | Anti-injection system rules enforced | **PASS** |

**Aggregate Automated Pipeline Metrics (Offline Harness):**
- **Retrieval Relevance (Recall@K across answerable scenarios):** 7 / 7 (**100%**)
- **Citation Accuracy (document + page + `chunkId`):** 7 / 7 (**100%**)
- **Unsupported / Fabricated Citation Rate:** 0 / 8 (**0%**)
- **Abstention Accuracy on Unanswerable Query:** 1 / 1 (**100%**)

---

## 10. Known Limitations

1. **No OCR for Scanned PDFs**: Image-only PDFs contain no text stream for `pdfjs-dist` and are rejected honestly.
2. **Dense Vector Search Only (No BM25 Hybrid Yet)**: Exact rare serial codes or IDs may benefit from adding PostgreSQL `tsvector` full-text hybrid fusion (Reciprocal Rank Fusion) in a future iteration.
3. **Complex Multi-Column Magazine Layouts**: Coordinate row-grouping works reliably for contracts, policies, reports, and tables, but multi-column newspaper/magazine layouts can occasionally merge columns on the same Y baseline.
4. **Heuristic Token Counter**: Uses a lightweight word/character estimator rather than Gemini's remote `countTokens` endpoint to avoid extra network latency during chunking.
