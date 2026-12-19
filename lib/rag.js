const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";
const EMBEDDING_MODEL = "text-embedding-3-small";

const DEFAULT_STARTER_FOLLOWUPS = [
  "Compare Dr. Susan White and Prof. Kevin White",
  "Recommend a supportive CS 330 professor",
  "Which professors have the highest star ratings?",
];

/**
 * Normalizes a Pinecone match or fetched record into a clean source object.
 */
export function normalizePineconeRecord(record) {
  const metadata = record?.metadata || {};
  const rawStars = metadata.Stars ?? metadata.stars;
  const stars =
    typeof rawStars === "number"
      ? rawStars
      : rawStars !== undefined && rawStars !== null && !Number.isNaN(Number(rawStars))
      ? Number(rawStars)
      : null;

  return {
    id: record.id,
    professor: record.id,
    subject: metadata.subject || "N/A",
    stars,
    review: metadata.review || "",
    score: typeof record.score === "number" ? Number(record.score.toFixed(3)) : null,
  };
}

function normalizeCourseCode(text) {
  return String(text || "")
    .toUpperCase()
    .replace(/\s+/g, "");
}

function stripTitle(name) {
  return String(name || "")
    .replace(/^(dr\.?|prof\.?|professor)\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .trim()
    .toLowerCase();
}

function recordMatchesCourse(record, courseCode) {
  const normalizedTarget = normalizeCourseCode(courseCode);
  const subjectPrefix = normalizeCourseCode(record.subject.split(" - ")[0]);
  const fullSubject = normalizeCourseCode(record.subject);
  return (
    subjectPrefix === normalizedTarget ||
    fullSubject.includes(normalizedTarget)
  );
}

function recordMatchesProfessor(record, queryName) {
  const candidate = stripTitle(record.professor);
  const target = stripTitle(queryName);
  if (!target) return false;
  if (candidate === target || candidate.includes(target)) return true;

  // Match on full tokens (e.g., "White" or "Susan White")
  const targetTokens = target.split(/\s+/).filter(Boolean);
  const candidateTokens = candidate.split(/\s+/).filter(Boolean);
  return targetTokens.every((tok) => candidateTokens.some((c) => c === tok));
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Rewrites follow-up questions using conversation history and extracts entities/intent.
 */
export async function analyzeConversationQuery(openai, messages) {
  const recentMessages = messages.slice(-8).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content || "").slice(0, 1200),
  }));
  const latestText = (recentMessages[recentMessages.length - 1]?.content || "").trim();

  // Fast-path for short standalone greetings only (not "Hi, compare X and Y")
  if (/^(hi|hello|hey|greetings|good\s*(morning|afternoon|evening)|thanks|thank\s*you)[!.\s]*$/i.test(latestText)) {
    return {
      isGreeting: true,
      standaloneQuery: latestText,
      professorNames: [],
      courseCodes: [],
      intent: "general",
    };
  }

  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You analyze a Rate My Professor chatbot conversation to prepare a vector database search.
Return a JSON object with:
- "isGreeting": boolean (true ONLY if the latest user message is purely a greeting/thanks with no question or request)
- "standaloneQuery": string (rewrite the latest user message into a self-contained search query by resolving any pronouns or references like "she", "him", "that professor", "both of them", "that class" using earlier messages)
- "professorNames": string[] (explicit professor names mentioned in the latest message or resolved from conversation history; empty array if none)
- "courseCodes": string[] (explicit course codes like "CS 112", "CS 330", "MATH 113" mentioned or resolved from history; normalize with a space like "CS 112"; empty array if none)
- "intent": "compare" | "recommend" | "lookup" | "general"`,
      },
      ...recentMessages,
    ],
  });

  const parsed = parseJsonSafe(completion.choices?.[0]?.message?.content || "");
  return {
    isGreeting: Boolean(parsed?.isGreeting),
    standaloneQuery: (parsed?.standaloneQuery || latestText).trim(),
    professorNames: Array.isArray(parsed?.professorNames)
      ? parsed.professorNames.map((n) => String(n).trim()).filter(Boolean)
      : [],
    courseCodes: Array.isArray(parsed?.courseCodes)
      ? parsed.courseCodes.map((c) => String(c).trim()).filter(Boolean)
      : [],
    intent: ["compare", "recommend", "lookup", "general"].includes(parsed?.intent)
      ? parsed.intent
      : "general",
  };
}

/**
 * Retrieves relevant professor records from Pinecone using semantic search plus exact ID/course matching.
 */
export async function retrieveFromPinecone({ openai, index, analysis }) {
  const embeddingResp = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: analysis.standaloneQuery,
  });

  const vector = embeddingResp.data?.[0]?.embedding;
  if (!vector) {
    throw new Error("Failed to generate embedding.");
  }

  // Query topK=500 so we capture all professor names and course codes across the expanded dataset
  const queryResults = await index.query({
    topK: 500,
    includeMetadata: true,
    vector,
  });

  const allRecords = (queryResults?.matches || []).map(normalizePineconeRecord);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));

  // Also attempt direct Pinecone fetch by ID if specific professor names were requested
  if (analysis.professorNames.length > 0) {
    const missingExactIds = analysis.professorNames.filter((name) => !recordById.has(name));
    if (missingExactIds.length > 0) {
      try {
        const fetched = await index.fetch(missingExactIds);
        Object.values(fetched?.records || {}).forEach((rec) => {
          if (rec?.id && !recordById.has(rec.id)) {
            const normalized = normalizePineconeRecord(rec);
            recordById.set(rec.id, normalized);
            allRecords.push(normalized);
          }
        });
      } catch {
        // Ignore fetch errors for partial/non-exact names; fuzzy match below still handles them
      }
    }
  }

  const availableCourses = Array.from(
    new Set(
      allRecords
        .map((r) => r.subject.split(" - ")[0]?.trim())
        .filter((c) => c && c !== "N/A")
    )
  ).sort();

  const missingProfessors = [];
  const missingCourses = [];
  const selectedMap = new Map();

  // 1. Match explicitly requested professor names
  if (analysis.professorNames.length > 0) {
    for (const reqName of analysis.professorNames) {
      const matched = allRecords.filter((rec) => recordMatchesProfessor(rec, reqName));
      if (matched.length === 0) {
        missingProfessors.push(reqName);
      } else {
        matched.forEach((rec) => selectedMap.set(rec.id, rec));
      }
    }
  }

  // 2. Match explicitly requested course codes
  if (analysis.courseCodes.length > 0) {
    for (const reqCourse of analysis.courseCodes) {
      const matched = allRecords.filter((rec) => recordMatchesCourse(rec, reqCourse));
      if (matched.length === 0) {
        missingCourses.push(reqCourse);
      } else {
        // If professors were also specified, keep intersection or add course matches when general/compare
        if (
          analysis.professorNames.length === 0 ||
          (analysis.intent === "compare" && selectedMap.size < 2)
        ) {
          matched.forEach((rec) => selectedMap.set(rec.id, rec));
        }
      }
    }
  }

  let selectedRecords = Array.from(selectedMap.values());

  // 3. Fall back to top semantic matches (or top-rated matches if asking about ratings)
  if (
    selectedRecords.length === 0 &&
    missingCourses.length === 0 &&
    missingProfessors.length === 0
  ) {
    const asksAboutRatings = /\b(highest|top[\s-]?rated|best\s*rated|most\s*stars?|rating|stars?)\b/i.test(
      analysis.standaloneQuery
    );
    const pool = asksAboutRatings
      ? [...allRecords].sort((a, b) => (b.stars ?? -1) - (a.stars ?? -1) || (b.score ?? 0) - (a.score ?? 0))
      : allRecords;
    const limit = analysis.intent === "compare" || analysis.intent === "recommend" || asksAboutRatings ? 5 : 4;
    selectedRecords = pool.slice(0, limit);
  } else if (selectedRecords.length > 6) {
    selectedRecords = selectedRecords.slice(0, 6);
  }

  const topScore = allRecords[0]?.score ?? 0;

  return {
    sources: selectedRecords,
    availableCourses,
    missingProfessors,
    missingCourses,
    topScore,
  };
}

/**
 * Generates a strictly grounded answer, insufficient-data flag, and 3 follow-up questions.
 */
export async function generateGroundedReply({
  openai,
  messages,
  analysis,
  retrieval,
}) {
  const { sources, availableCourses, missingProfessors, missingCourses, topScore } =
    retrieval;

  const recentMessages = messages.slice(-8).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content || ""),
  }));

  const contextBlock =
    sources.length > 0
      ? sources
          .map(
            (s, i) =>
              `[Record ${i + 1}] Professor: ${s.professor} | Subject: ${s.subject} | Stars: ${
                s.stars ?? "N/A"
              } | Review: "${s.review}"`
          )
          .join("\n")
      : "No matching records found in Pinecone.";

  const retrievalWarnings = [
    missingCourses.length > 0
      ? `Requested course(s) not found in Pinecone: ${missingCourses.join(", ")}.`
      : "",
    missingProfessors.length > 0
      ? `Requested professor(s) not found in Pinecone: ${missingProfessors.join(", ")}.`
      : "",
    `Available courses in dataset: ${availableCourses.join(", ") || "None"}.`,
    `Top semantic similarity score: ${topScore}.`,
  ]
    .filter(Boolean)
    .join("\n");

  const systemPrompt = `You are the George Mason University (GMU) Rate My Professor assistant.

STRICT GROUNDING RULES:
1. You must ONLY use facts from the RETRIEVED PINECONE RECORDS below and prior messages in this conversation.
2. NEVER fabricate or guess professor names, courses, star ratings, exam formats, homework load, attendance policies, office hours, textbooks, or review details not explicitly stated in the retrieved records.
3. Each record only contains: Professor name, Subject (course), Stars (numeric rating out of 5), and a short Student Review.

BEHAVIOR BY TASK:
- CONVERSATION MEMORY: Use conversation history so follow-up questions work naturally without the user repeating names or courses.
- PROFESSOR COMPARISON: When comparing two or more professors, include a clean Markdown table comparing ONLY attributes present in the dataset:
  | Professor | Course | Stars | Student Review |
  | --- | --- | --- | --- |
  Follow the table with a brief 1-3 sentence grounded comparison. If one requested professor is missing from Pinecone, state that clearly and only include found professors in the table.
- PERSONALIZED RECOMMENDATIONS: When the user describes learning preferences (e.g. supportive teaching, clear explanations, practical projects, challenging vs accessible), recommend the best-matching professors from the retrieved records and briefly explain why each matches based ONLY on their review, subject, and star rating.
- INSUFFICIENT DATA HANDLING: Set "insufficientData": true if:
  * Requested course(s) or professor(s) were not found in Pinecone, OR
  * No relevant records were retrieved, OR
  * The user asks about details absent from the retrieved reviews (e.g. exam dates, attendance policy, curve, textbook, office hours, non-CS departments).
  When insufficientData is true, honestly state what is missing (do NOT guess or invent!), share whatever partial matching info exists if any, and suggest valid alternative topics/courses from the available dataset (${availableCourses.join(", ")}).

OUTPUT FORMAT:
Return a valid JSON object with exactly these keys:
{
  "answer": "Markdown-formatted response string",
  "insufficientData": boolean,
  "followUps": ["Question 1?", "Question 2?", "Question 3?"]
}
- "followUps" MUST contain exactly 3 concise, relevant, natural next questions grounded ONLY in the retrieved records and available courses (${availableCourses.join(", ")}).
- CRITICAL for "followUps": Every follow-up question MUST be answerable from the dataset (professor names, courses ${availableCourses.join(", ")}, star ratings, or student review summaries). NEVER suggest follow-up questions about exam formats, grading curves, attendance policies, office hours, homework deadlines, or textbooks.`;

  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      ...recentMessages.slice(0, -1),
      {
        role: "user",
        content: `User message: ${recentMessages[recentMessages.length - 1]?.content || ""}
Detected intent: ${analysis.intent}

RETRIEVAL DIAGNOSTICS:
${retrievalWarnings}

RETRIEVED PINECONE RECORDS:
${contextBlock}`,
      },
    ],
  });

  const parsed = parseJsonSafe(completion.choices?.[0]?.message?.content || "");
  const answer =
    typeof parsed?.answer === "string" && parsed.answer.trim()
      ? parsed.answer.trim()
      : "I found limited information for that query. Please try asking about one of the available CS courses or professors.";

  const deterministicInsufficient =
    sources.length === 0 ||
    missingCourses.length > 0 ||
    missingProfessors.length > 0;

  const insufficientData = Boolean(parsed?.insufficientData) || deterministicInsufficient;

  let followUps = Array.isArray(parsed?.followUps)
    ? parsed.followUps.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
    : [];

  while (followUps.length < 3) {
    const fallback = DEFAULT_STARTER_FOLLOWUPS[followUps.length];
    if (fallback && !followUps.includes(fallback)) {
      followUps.push(fallback);
    } else {
      break;
    }
  }

  return {
    message: answer,
    sources,
    followUps,
    insufficientData,
  };
}

export { DEFAULT_STARTER_FOLLOWUPS };
