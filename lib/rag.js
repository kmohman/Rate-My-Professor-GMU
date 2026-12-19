import professorsDirectory from "../data/professors_directory.json";
import {
  buildProfessorProfile,
  normalizeReviewRecord,
  sanitizeReviewText,
  validateStructuredProfessorResponse,
} from "./professorStats.js";

const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";
const EMBEDDING_MODEL = "text-embedding-3-small";
export const PROFESSOR_NAMESPACE =
  process.env.PINECONE_PROFESSOR_NAMESPACE || "ns2";

export const DEFAULT_STARTER_FOLLOWUPS = [
  "Tell me about Dr. Susan White",
  "Compare Dr. Susan White and Prof. Kevin White",
  "Recommend a supportive CS 330 professor",
];

const DIRECTORY_PROFESSORS = Array.isArray(professorsDirectory?.professors)
  ? professorsDirectory.professors
  : [];

const DIRECTORY_BY_ID = new Map(
  DIRECTORY_PROFESSORS.map((p) => [p.professorId, p])
);

const AVAILABLE_COURSES = Array.from(
  new Set(DIRECTORY_PROFESSORS.map((p) => p.courseNumber).filter(Boolean))
).sort();

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeCourseCode(text) {
  return String(text || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function formatCourseCode(text) {
  const clean = normalizeCourseCode(text);
  const match = clean.match(/^([A-Z]+)(\d+[A-Z]?)$/);
  return match ? `${match[1]} ${match[2]}` : String(text || "").trim().toUpperCase();
}

function stripTitle(name) {
  return String(name || "")
    .replace(/^(dr\.?|prof\.?|professor)\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findDirectoryProfessorsByName(queryName, courseCodes = []) {
  const target = stripTitle(queryName);
  if (!target) return [];

  const exactMatches = [];
  const partialMatches = [];

  for (const prof of DIRECTORY_PROFESSORS) {
    const candidate = stripTitle(prof.professorName);
    if (!candidate) continue;

    if (candidate === target) {
      exactMatches.push(prof);
      continue;
    }

    const targetTokens = target.split(/\s+/).filter(Boolean);
    const candidateTokens = candidate.split(/\s+/).filter(Boolean);
    if (
      candidate.includes(target) ||
      (targetTokens.length > 0 &&
        targetTokens.every((tok) => candidateTokens.some((c) => c === tok)))
    ) {
      partialMatches.push(prof);
    }
  }

  let matches = exactMatches.length > 0 ? exactMatches : partialMatches;

  if (matches.length > 1 && courseCodes.length > 0) {
    const normalizedTargets = new Set(courseCodes.map(normalizeCourseCode));
    const narrowed = matches.filter((p) =>
      normalizedTargets.has(normalizeCourseCode(p.courseNumber))
    );
    if (narrowed.length > 0) {
      matches = narrowed;
    }
  }

  return matches;
}

function findDirectoryProfessorsByCourses(courseCodes = []) {
  const normalizedTargets = new Set(courseCodes.map(normalizeCourseCode));
  if (normalizedTargets.size === 0) return [];
  return DIRECTORY_PROFESSORS.filter((p) =>
    normalizedTargets.has(normalizeCourseCode(p.courseNumber))
  );
}

/**
 * Rewrites follow-up questions using conversation history and extracts entities/intent.
 */
export async function analyzeConversationQuery(openai, messages) {
  const recentMessages = (messages || []).slice(-10).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content || "").slice(0, 1500),
  }));
  const latestText = (
    recentMessages[recentMessages.length - 1]?.content || ""
  ).trim();

  if (
    /^(hi|hello|hey|greetings|good\s*(morning|afternoon|evening)|thanks|thank\s*you)[!.\s]*$/i.test(
      latestText
    )
  ) {
    return {
      isGreeting: true,
      standaloneQuery: latestText,
      professorNames: [],
      courseCodes: [],
      intent: "general",
      asksUnsupportedExternal: false,
    };
  }

  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You analyze a George Mason University (GMU) Rate My Professor chatbot conversation.
Available CS courses in this dataset: ${AVAILABLE_COURSES.join(", ")}.

Return a JSON object with:
- "isGreeting": boolean (true ONLY if the latest user message is purely a greeting/thanks with no question)
- "standaloneQuery": string (rewrite the latest message into a self-contained query resolving pronouns like "she", "him", "their", "this professor", "both of them", "that class" from earlier turns)
- "professorNames": string[] (explicit professor names in the latest message OR resolved from conversation history when user asks a follow-up about previously discussed professor(s); empty if asking generally or for recommendations across a course)
- "courseCodes": string[] (course codes like "CS 471", "CS 112" mentioned or resolved from history; normalize with a space like "CS 471")
- "intent": "professor" | "compare" | "recommend" | "general"
  * "professor": asking about one specific professor (including follow-ups like "How difficult are their exams?", "Show their lowest-rated reviews", "What do students say about grading?")
  * "compare": comparing 2 or more professors (e.g., "Compare Dr. White and Prof. Brown" or "Compare him with Prof. Kevin White")
  * "recommend": asking for recommendations or best/highest-rated/preference-based professors (e.g., "Who is the best professor for CS 471?", "Recommend a professor who gives manageable assignments")
  * "general": general question about the dataset, multiple unnamed professors, or unsupported/out-of-scope questions
- "asksUnsupportedExternal": boolean (true ONLY if asking about a non-GMU university, non-CS department, or factual logistics clearly absent from student reviews like exact syllabus dates, room numbers, or university registrar policies)`,
      },
      ...recentMessages,
    ],
  });

  const parsed = parseJsonSafe(completion.choices?.[0]?.message?.content || "");
  const allowedIntents = new Set(["professor", "compare", "recommend", "general"]);

  return {
    isGreeting: Boolean(parsed?.isGreeting),
    standaloneQuery: String(parsed?.standaloneQuery || latestText).trim(),
    professorNames: Array.isArray(parsed?.professorNames)
      ? parsed.professorNames.map((n) => String(n).trim()).filter(Boolean)
      : [],
    courseCodes: Array.isArray(parsed?.courseCodes)
      ? parsed.courseCodes.map(formatCourseCode).filter(Boolean)
      : [],
    intent: allowedIntents.has(parsed?.intent) ? parsed.intent : "general",
    asksUnsupportedExternal: Boolean(parsed?.asksUnsupportedExternal),
  };
}

async function fetchAllReviewsForProfessorIds({ index, vector, professorIds }) {
  if (!professorIds || professorIds.length === 0) return [];

  // Pinecone allows large topK with metadata $in filter; chunk by 15 profs (~225 max reviews) to ensure 100% completeness
  const allMatches = [];
  const chunkSize = 15;

  for (let i = 0; i < professorIds.length; i += chunkSize) {
    const batchIds = professorIds.slice(i, i + chunkSize);
    const res = await index.query({
      topK: 300,
      includeMetadata: true,
      vector,
      filter: { professorId: { $in: batchIds } },
    });
    if (Array.isArray(res?.matches)) {
      allMatches.push(...res.matches);
    }
  }

  return allMatches;
}

function dedupeNormalizedReviews(records) {
  const byReviewId = new Map();
  for (const rec of records) {
    const norm = normalizeReviewRecord(rec);
    const key = norm.reviewId || norm.id;
    const prev = byReviewId.get(key);
    if (!prev || (norm.score ?? -1) > (prev.score ?? -1)) {
      byReviewId.set(key, norm);
    }
  }
  return Array.from(byReviewId.values());
}

function groupReviewsByProfessor(reviews) {
  const grouped = new Map();
  for (const rev of reviews) {
    const pid = rev.professorId || rev.professorName;
    if (!grouped.has(pid)) grouped.set(pid, []);
    grouped.get(pid).push(rev);
  }
  return grouped;
}

async function retrieveProfessorProfiles({ openai, index, analysis }) {
  const matchedCourseSet = new Set();
  const missingCourses = [];

  for (const code of analysis.courseCodes) {
    const matches = findDirectoryProfessorsByCourses([code]);
    if (matches.length === 0) {
      missingCourses.push(code);
    } else {
      matches.forEach((m) => matchedCourseSet.add(m.courseNumber));
    }
  }

  const matchedProfessors = [];
  const missingProfessors = [];
  const seenProfIds = new Set();

  for (const reqName of analysis.professorNames) {
    const matches = findDirectoryProfessorsByName(reqName, analysis.courseCodes);
    if (matches.length === 0) {
      missingProfessors.push(reqName);
    } else {
      // Keep up to 3 if ambiguous last name, prioritizing exact match (already handled in helper)
      for (const m of matches.slice(0, 3)) {
        if (!seenProfIds.has(m.professorId)) {
          seenProfIds.add(m.professorId);
          matchedProfessors.push(m);
        }
      }
    }
  }

  if (
    missingCourses.length > 0 ||
    missingProfessors.length > 0 ||
    analysis.asksUnsupportedExternal
  ) {
    return {
      profiles: [],
      matchedProfessorIds: [],
      missingCourses,
      missingProfessors,
      semanticProfOrder: [],
    };
  }

  const embeddingResp = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: analysis.standaloneQuery || "GMU Computer Science professor reviews",
  });
  const vector = embeddingResp.data?.[0]?.embedding;
  if (!vector) {
    throw new Error("Failed to generate query embedding.");
  }

  let candidateProfIds = matchedProfessors.map((p) => p.professorId);
  const semanticProfOrder = [...candidateProfIds];
  const semanticMatches = [];

  // Run semantic search when we need discovery/recommendations/general context or a 2nd professor to compare
  const needsSemanticDiscovery =
    candidateProfIds.length === 0 ||
    (analysis.intent === "compare" && candidateProfIds.length < 2);

  if (needsSemanticDiscovery) {
    const courseFilter =
      matchedCourseSet.size > 0
        ? { courseNumber: { $in: Array.from(matchedCourseSet) } }
        : undefined;

    const discoveryRes = await index.query({
      topK: matchedCourseSet.size > 0 ? 150 : 90,
      includeMetadata: true,
      vector,
      ...(courseFilter ? { filter: courseFilter } : {}),
    });

    const discoveryReviews = dedupeNormalizedReviews(discoveryRes?.matches || []);
    semanticMatches.push(...discoveryReviews);

    // Rank unique professorIds by best semantic similarity and hit frequency
    const profAffinity = new Map();
    for (const r of discoveryReviews) {
      if (!r.professorId) continue;
      const cur = profAffinity.get(r.professorId) || {
        professorId: r.professorId,
        maxScore: 0,
        hits: 0,
      };
      cur.hits += 1;
      cur.maxScore = Math.max(cur.maxScore, r.score || 0);
      profAffinity.set(r.professorId, cur);
    }

    // If specific courses were requested (e.g. "best CS 471 professor"), include all directory profs for those courses
    if (matchedCourseSet.size > 0) {
      const courseProfs = findDirectoryProfessorsByCourses(
        Array.from(matchedCourseSet)
      );
      for (const cp of courseProfs) {
        if (!profAffinity.has(cp.professorId)) {
          profAffinity.set(cp.professorId, {
            professorId: cp.professorId,
            maxScore: 0,
            hits: 0,
          });
        }
      }
    }

    const sortedCandidateIds = Array.from(profAffinity.values())
      .sort((a, b) => b.maxScore - a.maxScore || b.hits - a.hits)
      .map((item) => item.professorId)
      .slice(0, 12);

    for (const pid of sortedCandidateIds) {
      if (!seenProfIds.has(pid)) {
        seenProfIds.add(pid);
        candidateProfIds.push(pid);
        semanticProfOrder.push(pid);
      }
    }
  }

  if (candidateProfIds.length === 0) {
    return {
      profiles: [],
      matchedProfessorIds: [],
      missingCourses,
      missingProfessors,
      semanticProfOrder,
    };
  }

  const fullMatches = await fetchAllReviewsForProfessorIds({
    index,
    vector,
    professorIds: candidateProfIds,
  });

  const combinedReviews = dedupeNormalizedReviews([
    ...fullMatches,
    ...semanticMatches.filter((r) => seenProfIds.has(r.professorId)),
  ]);

  const grouped = groupReviewsByProfessor(combinedReviews);
  const profiles = [];

  for (const pid of semanticProfOrder) {
    const profReviews = grouped.get(pid);
    if (!profReviews || profReviews.length === 0) continue;
    profiles.push(buildProfessorProfile(profReviews, DIRECTORY_BY_ID.get(pid)));
  }

  return {
    profiles,
    matchedProfessorIds: matchedProfessors.map((p) => p.professorId),
    missingCourses,
    missingProfessors,
    semanticProfOrder,
  };
}

function determineTargetResponseType({ analysis, retrieval }) {
  const { profiles, matchedProfessorIds, missingCourses, missingProfessors } =
    retrieval;

  if (
    missingCourses.length > 0 ||
    missingProfessors.length > 0 ||
    analysis.asksUnsupportedExternal ||
    profiles.length === 0
  ) {
    return "text";
  }

  if (analysis.intent === "compare" && profiles.length >= 2) {
    return "professor_comparison";
  }

  if (
    analysis.intent === "professor" ||
    (matchedProfessorIds.length === 1 &&
      analysis.intent !== "recommend" &&
      analysis.intent !== "compare")
  ) {
    return "professor";
  }

  const looksLikeRecommendation =
    analysis.intent === "recommend" ||
    /\b(recommend|best|top[\s-]?rated|highest|prefer|looking for|suitable|manageable|practical|struggle|clear|supportive|easy)\b/i.test(
      analysis.standaloneQuery
    );

  if (looksLikeRecommendation && profiles.length >= 1) {
    return "professor_recommendations";
  }

  if (profiles.length === 1) {
    return "professor";
  }

  return "text";
}

function buildProfilesContext(profiles, maxReviewsPerProf = 15) {
  return profiles
    .map((p) => {
      const dist = p.ratingDistribution
        .map((d) => `${d.stars}★:${d.count}(${d.percentage}%)`)
        .join(", ");
      const tagsText = p.tags.map((t) => `${t.label} (${t.count})`).join(", ") || "None";
      const reviewsText = p.reviews
        .slice(0, maxReviewsPerProf)
        .map(
          (r) =>
            `  - [${r.reviewId}] ${r.stars}★ | ${r.courseNumber} | ${r.reviewerId} | ${
              r.reviewDate || "Date N/A"
            }: "${r.review}"`
        )
        .join("\n");

      return `PROFESSOR: ${p.professorName} (${p.professorId})
Course(s): ${p.courses.join(", ") || `${p.courseNumber} - ${p.courseName}`}
University: ${p.university} | Authoritative Average Rating: ${p.averageRating}/5 | Total Reviews: ${p.totalReviews}
Rating Distribution: ${dist}
Derived Tags: ${tagsText}
Reviews:
${reviewsText}`;
    })
    .join("\n\n---\n\n");
}

function sanitizeFollowUps(rawFollowUps, fallbackList) {
  const clean = Array.isArray(rawFollowUps)
    ? rawFollowUps.map((q) => sanitizeReviewText(q)).filter(Boolean).slice(0, 3)
    : [];
  for (const fb of fallbackList) {
    if (clean.length >= 3) break;
    if (fb && !clean.includes(fb)) clean.push(fb);
  }
  return clean.slice(0, 3);
}

/**
 * End-to-end Professor Assistant RAG pipeline returning a validated structured payload.
 */
export async function runProfessorRag({ openai, index, messages }) {
  const analysis = await analyzeConversationQuery(openai, messages);

  if (analysis.isGreeting) {
    return validateStructuredProfessorResponse({
      responseType: "text",
      message:
        "Hello! Ask me about any GMU Computer Science professor, compare two professors side-by-side, or describe your learning preferences for personalized recommendations.",
      insufficientData: false,
      followUps: DEFAULT_STARTER_FOLLOWUPS,
      sources: [],
    });
  }

  const retrieval = await retrieveProfessorProfiles({ openai, index, analysis });
  const targetType = determineTargetResponseType({ analysis, retrieval });

  // Order candidate profiles sensibly:
  // If user asked for "best" / "highest rated" recommendations, rank higher-rated profiles prominently while preserving course match
  let orderedProfiles = [...retrieval.profiles];
  if (
    targetType === "professor_recommendations" &&
    /\b(best|highest|top[\s-]?rated|most\s*stars?)\b/i.test(
      analysis.standaloneQuery
    )
  ) {
    orderedProfiles.sort(
      (a, b) => b.averageRating - a.averageRating || b.totalReviews - a.totalReviews
    );
  }

  const activeProfiles =
    targetType === "professor"
      ? orderedProfiles.slice(0, 1)
      : targetType === "professor_comparison"
      ? orderedProfiles.slice(0, 3)
      : targetType === "professor_recommendations"
      ? orderedProfiles.slice(0, 6)
      : orderedProfiles.slice(0, 4);

  const recentMessages = (messages || []).slice(-8).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content || "").slice(0, 1200),
  }));

  if (targetType === "text" && activeProfiles.length === 0) {
    const missingParts = [
      retrieval.missingProfessors.length > 0
        ? `Professor(s) not found: ${retrieval.missingProfessors.join(", ")}.`
        : "",
      retrieval.missingCourses.length > 0
        ? `Course(s) not found: ${retrieval.missingCourses.join(", ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");

    const message = missingParts
      ? `I don't have enough data in the GMU Computer Science professor dataset to answer that. ${missingParts} Available courses in the dataset are: ${AVAILABLE_COURSES.join(", ")}.`
      : `I couldn't find matching GMU Computer Science professor reviews for that question. Try asking about a specific GMU CS professor or course such as ${AVAILABLE_COURSES.slice(0, 6).join(", ")}.`;

    return validateStructuredProfessorResponse({
      responseType: "text",
      message,
      insufficientData: true,
      followUps: DEFAULT_STARTER_FOLLOWUPS,
      sources: [],
    });
  }

  const contextText = buildProfilesContext(activeProfiles);
  const schemaInstruction =
    targetType === "professor"
      ? `{
  "answer": "Concise 2-4 sentence conversational answer directly answering the student's question (the full visual review card will be displayed below your answer).",
  "insufficientData": boolean,
  "professorSummary": {
    "teachingStyle": "1-2 sentences strictly grounded in reviews",
    "positives": ["concise positive theme 1", "concise positive theme 2"],
    "negatives": ["concise negative/challenge theme 1", "concise negative/challenge theme 2"],
    "workloadAndGrading": "1-2 sentences on exams, workload, and grading fairness strictly from reviews",
    "supportingReviewIds": ["rev_0001", "rev_0002"]
  },
  "followUps": ["Question 1?", "Question 2?", "Question 3?"]
}`
      : targetType === "professor_comparison"
      ? `{
  "answer": "Concise 2-3 sentence summary introducing the comparison (a side-by-side comparison card will be rendered below).",
  "insufficientData": boolean,
  "comparisonSummary": {
    "recommendation": "1-2 sentence grounded recommendation based on student goals or overall strengths",
    "insightsByProfessor": [
      {
        "professorId": "exact professorId from context",
        "teachingStyle": "short phrase/sentence from reviews",
        "examDifficulty": "short phrase/sentence from reviews (or 'Not clearly specified' if absent)",
        "assignmentWorkload": "short phrase/sentence from reviews (or 'Not clearly specified' if absent)",
        "gradingFairness": "short phrase/sentence from reviews (or 'Not clearly specified' if absent)",
        "positives": ["key strength 1", "key strength 2"],
        "negatives": ["key concern 1", "key concern 2"]
      }
    ]
  },
  "followUps": ["Question 1?", "Question 2?", "Question 3?"]
}`
      : targetType === "professor_recommendations"
      ? `{
  "answer": "Concise 2-3 sentence introduction explaining how the recommendations match the student's preferences.",
  "insufficientData": boolean,
  "recommendations": [
    {
      "professorId": "exact professorId from context (pick top 3 to 4 best matching professors)",
      "matchReason": "1-2 sentences explaining why this professor matches the student's request based strictly on their reviews",
      "highlights": ["short highlight 1", "short highlight 2"]
    }
  ],
  "followUps": ["Question 1?", "Question 2?", "Question 3?"]
}`
      : `{
  "answer": "Helpful, concise markdown answer grounded strictly in the retrieved professor reviews.",
  "insufficientData": boolean,
  "followUps": ["Question 1?", "Question 2?", "Question 3?"]
}`;

  const systemPrompt = `You are the George Mason University (GMU) Rate My Professor assistant.
Reviews marked as synthetic in the dataset are synthetic demonstration reviews.

STRICT GROUNDING RULES:
1. Base EVERY statement strictly on the RETRIEVED PROFESSOR PROFILES & REVIEWS below.
2. NEVER invent professor names, courses, ratings, exam dates, room numbers, or policies absent from the reviews.
3. Do NOT compute or override average ratings or review counts — authoritative counts and averages are already provided in the context.
4. Always state each queried professor's Overall Average Rating (e.g., "Overall Average Rating: 4.49 / 5 across 8 reviews") clearly and separately from individual student review comments/quotes.
5. If the user asks about a detail that is completely absent from all retrieved reviews (e.g., exact midterm date, textbook ISBN, syllabus policy), set "insufficientData": true and state honestly what is not covered in the student reviews.
6. Keep "followUps" to exactly 3 natural, clickable follow-up questions directly related to the retrieved professor(s) or CS courses (${AVAILABLE_COURSES.slice(0, 8).join(", ")}).

OUTPUT FORMAT:
Return ONLY valid JSON matching this exact schema:
${schemaInstruction}`;

  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      ...recentMessages.slice(0, -1),
      {
        role: "user",
        content: `Student question: ${
          recentMessages[recentMessages.length - 1]?.content || ""
        }
Target UI component: ${targetType}

RETRIEVED PROFESSOR PROFILES & REVIEWS:
${contextText}`,
      },
    ],
  });

  const parsed = parseJsonSafe(completion.choices?.[0]?.message?.content || "") || {};
  const answer =
    typeof parsed.answer === "string" && parsed.answer.trim()
      ? sanitizeReviewText(parsed.answer)
      : `Here is what student reviews say about ${activeProfiles
          .map((p) => p.professorName)
          .join(", ")}.`;

  const profileById = new Map(activeProfiles.map((p) => [p.professorId, p]));
  const insufficientData = Boolean(parsed.insufficientData);

  let defaultFollowUps = DEFAULT_STARTER_FOLLOWUPS;
  if (targetType === "professor" && activeProfiles[0]) {
    const pName = activeProfiles[0].professorName;
    defaultFollowUps = [
      `How difficult are ${pName}'s exams?`,
      `What do students say about ${pName}'s grading fairness?`,
      `Compare ${pName} with another ${activeProfiles[0].courseNumber} professor`,
    ];
  } else if (targetType === "professor_comparison" && activeProfiles.length >= 2) {
    defaultFollowUps = [
      `Which of them has lighter homework workload?`,
      `Tell me more about ${activeProfiles[0].professorName}`,
      `Recommend another ${activeProfiles[0].courseNumber} professor`,
    ];
  }

  const followUps = sanitizeFollowUps(parsed.followUps, defaultFollowUps);

  const flatSources = activeProfiles
    .flatMap((p) => p.reviews.slice(0, 5))
    .slice(0, 15);

  const professorRatings = activeProfiles.map((p) => ({
    professorId: p.professorId,
    professorName: p.professorName,
    courseNumber: p.courseNumber,
    averageRating: p.averageRating,
    totalReviews: p.totalReviews,
  }));

  if (targetType === "professor" && activeProfiles[0]) {
    const profile = activeProfiles[0];
    const sum = parsed.professorSummary || {};
    const validIds = new Set(profile.reviews.map((r) => r.reviewId));
    const supportingIds = Array.isArray(sum.supportingReviewIds)
      ? sum.supportingReviewIds
          .map((id) => String(id).trim())
          .filter((id) => validIds.has(id))
          .slice(0, 5)
      : profile.reviews.slice(0, 3).map((r) => r.reviewId);

    return validateStructuredProfessorResponse({
      responseType: "professor",
      message: answer,
      insufficientData,
      followUps,
      sources: profile.reviews.slice(0, 10),
      professorRatings,
      professorData: {
        ...profile,
        aiSummary: {
          teachingStyle: sanitizeReviewText(
            sum.teachingStyle || "See student review breakdown below."
          ),
          positives: Array.isArray(sum.positives)
            ? sum.positives.map(sanitizeReviewText).filter(Boolean).slice(0, 4)
            : [],
          negatives: Array.isArray(sum.negatives)
            ? sum.negatives.map(sanitizeReviewText).filter(Boolean).slice(0, 4)
            : [],
          workloadAndGrading: sanitizeReviewText(
            sum.workloadAndGrading ||
              "Refer to individual student reviews for workload and grading details."
          ),
          supportingReviewIds: supportingIds,
        },
      },
    });
  }

  if (targetType === "professor_comparison" && activeProfiles.length >= 2) {
    const comp = parsed.comparisonSummary || {};
    const rawInsights = Array.isArray(comp.insightsByProfessor)
      ? comp.insightsByProfessor
      : [];
    const insightMap = new Map(
      rawInsights.map((item) => [String(item?.professorId || "").trim(), item])
    );

    const comparisonProfessors = activeProfiles.map((profile) => {
      const ins = insightMap.get(profile.professorId) || {};
      return {
        ...profile,
        insights: {
          teachingStyle: sanitizeReviewText(
            ins.teachingStyle || "Mixed student feedback; check reviews."
          ),
          examDifficulty: sanitizeReviewText(
            ins.examDifficulty || "Varies by student feedback."
          ),
          assignmentWorkload: sanitizeReviewText(
            ins.assignmentWorkload || "See student reviews."
          ),
          gradingFairness: sanitizeReviewText(
            ins.gradingFairness || "See student reviews."
          ),
          positives: Array.isArray(ins.positives)
            ? ins.positives.map(sanitizeReviewText).filter(Boolean).slice(0, 3)
            : [],
          negatives: Array.isArray(ins.negatives)
            ? ins.negatives.map(sanitizeReviewText).filter(Boolean).slice(0, 3)
            : [],
        },
      };
    });

    return validateStructuredProfessorResponse({
      responseType: "professor_comparison",
      message: answer,
      insufficientData,
      followUps,
      sources: flatSources,
      professorRatings,
      comparisonData: {
        recommendation: sanitizeReviewText(
          comp.recommendation ||
            "Compare ratings, tags, and individual student comments below to choose the best fit."
        ),
        professors: comparisonProfessors,
      },
    });
  }

  if (targetType === "professor_recommendations" && activeProfiles.length >= 1) {
    const rawRecs = Array.isArray(parsed.recommendations)
      ? parsed.recommendations
      : [];
    const recItems = [];
    const usedIds = new Set();

    for (const item of rawRecs) {
      const pid = String(item?.professorId || "").trim();
      const profile = profileById.get(pid);
      if (profile && !usedIds.has(pid)) {
        usedIds.add(pid);
        recItems.push({
          ...profile,
          matchReason: sanitizeReviewText(
            item.matchReason || "Matches your query based on student reviews."
          ),
          highlights: Array.isArray(item.highlights)
            ? item.highlights.map(sanitizeReviewText).filter(Boolean).slice(0, 3)
            : [],
        });
      }
      if (recItems.length >= 4) break;
    }

    // Backfill from top retrieved profiles if LLM returned fewer than expected
    if (recItems.length === 0) {
      for (const profile of activeProfiles.slice(0, 3)) {
        recItems.push({
          ...profile,
          matchReason: `Matches your search with ${profile.averageRating}/5 average across ${profile.totalReviews} reviews.`,
          highlights: profile.tags.slice(0, 3).map((t) => t.label),
        });
      }
    }

    return validateStructuredProfessorResponse({
      responseType: "professor_recommendations",
      message: answer,
      insufficientData,
      followUps,
      sources: flatSources,
      professorRatings,
      recommendationsData: recItems,
    });
  }

  return validateStructuredProfessorResponse({
    responseType: "text",
    message: answer,
    insufficientData,
    followUps,
    sources: flatSources,
    professorRatings,
  });
}
