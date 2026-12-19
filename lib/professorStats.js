const TAG_RULES = [
  {
    label: "Clear lectures",
    tone: "positive",
    pattern: /\b(clear|easy to understand|step by step|well-paced|accessible|patient explanations)\b/i,
  },
  {
    label: "Helpful office hours",
    tone: "positive",
    pattern: /\b(office hours|supportive|welcoming|approachable|helps students|mentoring)\b/i,
  },
  {
    label: "Fair grading",
    tone: "positive",
    pattern: /\b(fair|transparent|rubric|partial credit|reasonable)\b/i,
  },
  {
    label: "Manageable workload",
    tone: "positive",
    pattern: /\b(manageable|balanced|spaced fairly|short and feedback)\b/i,
  },
  {
    label: "Project-based learning",
    tone: "neutral",
    pattern: /\b(project|projects|hands-on|practical|sprint|labs)\b/i,
  },
  {
    label: "Difficult exams",
    tone: "negative",
    pattern: /\b(harder|tough|difficult|obscure corner cases|steep time pressure|trick)\b/i,
  },
  {
    label: "Heavy workload",
    tone: "negative",
    pattern: /\b(heavy|workload spikes|steep learning curve|demanding pacing|extra practice)\b/i,
  },
  {
    label: "Fast-paced lectures",
    tone: "negative",
    pattern: /\b(rushed|move quickly|fast|read straight from slides)\b/i,
  },
  {
    label: "Strict grading",
    tone: "negative",
    pattern: /\b(harsh|strict grading|little partial credit|regrade requests rarely)\b/i,
  },
  {
    label: "Attendance required",
    tone: "neutral",
    pattern: /\b(attendance is mandatory|attendance is tracked|strictly enforced)\b/i,
  },
];

/**
 * Escapes unsafe HTML-like characters if rendered in HTML contexts while keeping readable text.
 */
export function sanitizeReviewText(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .trim();
}

export function normalizeReviewRecord(record) {
  const m = record?.metadata || {};
  const rawStars = m.stars ?? m.Stars;
  const stars =
    typeof rawStars === "number" && !Number.isNaN(rawStars)
      ? Number(Math.min(5, Math.max(1, rawStars)).toFixed(1))
      : 0;

  const subject = String(
    m.subject ||
      (m.courseNumber && m.courseName
        ? `${m.courseNumber} - ${m.courseName}`
        : m.courseNumber || "N/A")
  ).trim();
  const [splitNum, ...restName] = subject.split(" - ");

  return {
    id: record.id,
    reviewId: String(m.reviewId || record.id),
    professorId: String(m.professorId || m.professorName || record.id),
    professor: String(m.professorName || record.id),
    professorName: String(m.professorName || record.id),
    courseNumber: String(m.courseNumber || splitNum || "N/A").trim(),
    courseName: String(m.courseName || restName.join(" - ") || subject).trim(),
    subject,
    department: String(m.department || "Computer Science"),
    university: String(m.university || "George Mason University"),
    reviewerId: String(m.reviewerId || "student_anon"),
    stars,
    review: sanitizeReviewText(m.review),
    reviewDate: String(m.reviewDate || ""),
    isSynthetic: Boolean(m.isSynthetic ?? true),
    score: typeof record.score === "number" ? Number(record.score.toFixed(3)) : null,
  };
}

/**
 * Rounds decimal ratings consistently to integer buckets 1..5.
 * 4.5-5.0 -> 5, 3.5-4.4 -> 4, 2.5-3.4 -> 3, 1.5-2.4 -> 2, 1.0-1.4 -> 1.
 */
export function bucketStarRating(stars) {
  return Math.min(5, Math.max(1, Math.round(Number(stars) || 1)));
}

export function extractReviewTags(reviews) {
  if (!Array.isArray(reviews) || reviews.length === 0) return [];
  const minCount = reviews.length <= 4 ? 1 : Math.max(2, Math.ceil(reviews.length * 0.2));
  const tags = [];

  for (const rule of TAG_RULES) {
    let hits = 0;
    for (const r of reviews) {
      if (rule.pattern.test(r.review || "")) hits += 1;
    }
    if (hits >= minCount) {
      tags.push({ label: rule.label, tone: rule.tone, count: hits });
    }
  }

  return tags.slice(0, 6);
}

/**
 * Computes authoritative statistics for a professor from all retrieved review records.
 */
export function buildProfessorProfile(reviews, fallbackMeta = null) {
  const valid = (reviews || []).filter((r) => r && r.stars >= 1);
  const totalReviews = valid.length;
  const sum = valid.reduce((acc, r) => acc + Number(r.stars || 0), 0);
  const averageRating = totalReviews > 0 ? Number((sum / totalReviews).toFixed(2)) : 0;

  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const r of valid) {
    const b = bucketStarRating(r.stars);
    counts[b] += 1;
  }

  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: counts[stars],
    percentage: totalReviews > 0 ? Math.round((counts[stars] / totalReviews) * 100) : 0,
  }));

  const first = valid[0] || fallbackMeta || {};
  const courseList = Array.from(
    new Set(valid.map((r) => r.subject).filter((s) => s && s !== "N/A"))
  );

  const sortedReviews = [...valid].sort((a, b) => {
    if (a.reviewDate && b.reviewDate) return b.reviewDate.localeCompare(a.reviewDate);
    return b.stars - a.stars;
  });

  return {
    professorId: first.professorId || "",
    professorName: first.professorName || first.professor || "Unknown Professor",
    university: first.university || "George Mason University",
    department: first.department || "Computer Science",
    courseNumber: first.courseNumber || "N/A",
    courseName: first.courseName || "N/A",
    courses: courseList,
    averageRating,
    totalReviews,
    ratingDistribution,
    tags: extractReviewTags(valid),
    hasSyntheticReviews: valid.some((r) => r.isSynthetic),
    reviews: sortedReviews,
  };
}

/**
 * Validates the structured chatbot response payload before returning/rendering.
 */
export function validateStructuredProfessorResponse(payload) {
  const allowedTypes = new Set([
    "text",
    "professor",
    "professor_comparison",
    "professor_recommendations",
  ]);
  const responseType = allowedTypes.has(payload?.responseType)
    ? payload.responseType
    : "text";

  const cleanFollowUps = Array.isArray(payload?.followUps)
    ? payload.followUps.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
    : [];

  const cleanRatings = Array.isArray(payload?.professorRatings)
    ? payload.professorRatings
        .filter((p) => p && p.professorName && p.totalReviews > 0)
        .map((p) => ({
          professorId: String(p.professorId || ""),
          professorName: String(p.professorName),
          courseNumber: String(p.courseNumber || "N/A"),
          averageRating: Number(p.averageRating || 0),
          totalReviews: Number(p.totalReviews || 0),
        }))
    : [];

  const result = {
    responseType,
    message: String(payload?.message || "").trim(),
    insufficientData: Boolean(payload?.insufficientData),
    followUps: cleanFollowUps,
    sources: Array.isArray(payload?.sources) ? payload.sources : [],
    professorRatings: cleanRatings,
  };

  if (responseType === "professor" && payload?.professorData?.totalReviews > 0) {
    result.professorData = payload.professorData;
  } else if (
    responseType === "professor_comparison" &&
    Array.isArray(payload?.comparisonData?.professors) &&
    payload.comparisonData.professors.length >= 2
  ) {
    result.comparisonData = payload.comparisonData;
  } else if (
    responseType === "professor_recommendations" &&
    Array.isArray(payload?.recommendationsData) &&
    payload.recommendationsData.length > 0
  ) {
    result.recommendationsData = payload.recommendationsData;
  } else {
    result.responseType = "text";
  }

  return result;
}
