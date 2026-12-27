import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { getGeminiClient, isGeminiConfigured } from "../research/geminiClient";
import {
  RAPIDTECH_KNOWLEDGE_BASE,
  type KnowledgeDocument,
} from "./knowledgeBase.data";

interface EmbeddedDoc {
  doc: KnowledgeDocument;
  vector: number[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function keywordScore(query: string, doc: KnowledgeDocument): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return 0;

  const haystack = `${doc.title} ${doc.tags.join(" ")} ${doc.content}`.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (doc.tags.some((t) => t.includes(token))) score += 3;
    else if (doc.title.toLowerCase().includes(token)) score += 2;
    else if (haystack.includes(token)) score += 1;
  }
  return score;
}

export class RagService {
  private indexCache: EmbeddedDoc[] | null = null;
  private indexPromise: Promise<EmbeddedDoc[] | null> | null = null;

  private async ensureVectorIndex(): Promise<EmbeddedDoc[] | null> {
    if (this.indexCache) return this.indexCache;
    if (!isGeminiConfigured()) return null;

    if (!this.indexPromise) {
      this.indexPromise = (async () => {
        try {
          const ai = getGeminiClient();
          const built: EmbeddedDoc[] = [];

          for (const doc of RAPIDTECH_KNOWLEDGE_BASE) {
            const resp = await ai.models.embedContent({
              model: env.GEMINI_EMBEDDING_MODEL,
              contents: `${doc.title}\n${doc.content}`,
            });
            const values = resp.embeddings?.[0]?.values;
            if (values && values.length > 0) {
              built.push({ doc, vector: values });
            }
          }

          if (built.length > 0) {
            this.indexCache = built;
            logger.info({ docs: built.length }, "RAG vector index initialized with Gemini embeddings");
            return built;
          }
          return null;
        } catch (err) {
          logger.warn(
            { err },
            "Gemini embedding index init failed; falling back to keyword RAG retrieval"
          );
          return null;
        } finally {
          this.indexPromise = null;
        }
      })();
    }

    return this.indexPromise;
  }

  /**
   * Retrieves the top-K most relevant RapidTech Labs documents (pricing, FAQs,
   * SLA terms, case studies, objection playbooks) using Gemini vector similarity
   * with automatic keyword-ranking fallback.
   */
  public async retrieve(
    query: string,
    offerHint?: string,
    topK: number = 4
  ): Promise<KnowledgeDocument[]> {
    const combinedQuery = offerHint ? `${offerHint} ${query}` : query;

    const index = await this.ensureVectorIndex();
    if (index && index.length > 0) {
      try {
        const ai = getGeminiClient();
        const qResp = await ai.models.embedContent({
          model: env.GEMINI_EMBEDDING_MODEL,
          contents: combinedQuery,
        });
        const qVec = qResp.embeddings?.[0]?.values;
        if (qVec && qVec.length > 0) {
          const ranked = index
            .map((entry) => ({
              doc: entry.doc,
              score:
                cosineSimilarity(qVec, entry.vector) +
                (keywordScore(combinedQuery, entry.doc) > 0 ? 0.05 : 0),
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, topK)
            .map((r) => r.doc);
          return ranked;
        }
      } catch (err) {
        logger.debug({ err }, "RAG query embedding failed; using keyword fallback");
      }
    }

    // Deterministic keyword fallback
    const fallbackRanked = RAPIDTECH_KNOWLEDGE_BASE.map((doc) => ({
      doc,
      score: keywordScore(combinedQuery, doc),
    }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((r) => r.doc);

    return fallbackRanked;
  }
}
