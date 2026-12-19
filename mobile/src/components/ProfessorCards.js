import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

function bucketStar(stars) {
  return Math.min(5, Math.max(1, Math.round(Number(stars) || 1)));
}

function renderStarsVisual(rating) {
  const rounded = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return "★".repeat(rounded) + "☆".repeat(5 - rounded);
}

export function MobileProfessorReviewCard({ professorData, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [sortBy, setSortBy] = useState("recent");
  const [ratingFilter, setRatingFilter] = useState("all");
  const [courseFilter, setCourseFilter] = useState("all");
  const [visibleCount, setVisibleCount] = useState(4);

  const reviews = useMemo(
    () => (Array.isArray(professorData?.reviews) ? professorData.reviews : []),
    [professorData]
  );

  const courses = useMemo(
    () =>
      Array.isArray(professorData?.courses)
        ? professorData.courses.filter(Boolean)
        : [],
    [professorData]
  );

  const filteredReviews = useMemo(() => {
    const filtered = reviews.filter((r) => {
      if (ratingFilter !== "all" && bucketStar(r.stars) !== Number(ratingFilter)) {
        return false;
      }
      if (
        courseFilter !== "all" &&
        r.subject !== courseFilter &&
        r.courseNumber !== courseFilter
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "highest") return (b.stars || 0) - (a.stars || 0);
      if (sortBy === "lowest") return (a.stars || 0) - (b.stars || 0);
      if (a.reviewDate && b.reviewDate) return b.reviewDate.localeCompare(a.reviewDate);
      return (b.stars || 0) - (a.stars || 0);
    });
  }, [reviews, ratingFilter, courseFilter, sortBy]);

  if (!professorData) return null;

  const avg = Number(professorData.averageRating || 0).toFixed(2).replace(/\.00$/, ".0");
  const total = professorData.totalReviews || reviews.length;
  const dist = Array.isArray(professorData.ratingDistribution)
    ? professorData.ratingDistribution
    : [];
  const tags = Array.isArray(professorData.tags) ? professorData.tags : [];
  const aiSummary = professorData.aiSummary || null;
  const shown = filteredReviews.slice(0, visibleCount);
  const hasMore = visibleCount < filteredReviews.length;

  return (
    <View style={styles.card}>
      {/* Header */}
      <View style={styles.headerBox}>
        <View style={styles.headerInfo}>
          <Text style={styles.profName}>{professorData.professorName}</Text>
          <Text style={styles.profMeta}>
            {professorData.university} · {professorData.courseNumber}
          </Text>
          {professorData.hasSyntheticReviews && (
            <View style={styles.synthBadge}>
              <Text style={styles.synthBadgeText}>Synthetic Demo Data</Text>
            </View>
          )}
        </View>
        <View style={styles.ratingBox}>
          <Text style={styles.ratingBoxLabel}>OVERALL AVG</Text>
          <Text style={styles.ratingNum}>{avg}/5</Text>
          <Text style={styles.ratingStars}>{renderStarsVisual(professorData.averageRating)}</Text>
          <Text style={styles.ratingCount}>{total} reviews</Text>
        </View>
      </View>

      {/* Distribution */}
      {dist.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Rating Distribution</Text>
          {dist.map((row) => (
            <View key={row.stars} style={styles.distRow}>
              <Text style={styles.distLabel}>{row.stars}★</Text>
              <View style={styles.distTrack}>
                <View
                  style={[
                    styles.distFill,
                    {
                      width: `${row.percentage}%`,
                      backgroundColor:
                        row.stars >= 4 ? "#10B981" : row.stars === 3 ? "#F59E0B" : "#EF4444",
                    },
                  ]}
                />
              </View>
              <Text style={styles.distValue}>
                {row.count} ({row.percentage}%)
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Tags */}
      {tags.length > 0 && (
        <View style={styles.tagsWrap}>
          {tags.map((t) => (
            <View
              key={t.label}
              style={[
                styles.tagChip,
                t.tone === "positive"
                  ? styles.tagPos
                  : t.tone === "negative"
                  ? styles.tagNeg
                  : styles.tagNeu,
              ]}
            >
              <Text
                style={[
                  styles.tagText,
                  t.tone === "positive"
                    ? styles.tagTextPos
                    : t.tone === "negative"
                    ? styles.tagTextNeg
                    : styles.tagTextNeu,
                ]}
              >
                {t.label} ({t.count})
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* AI Summary */}
      {aiSummary && (
        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>AI Review Summary</Text>
          {!!aiSummary.teachingStyle && (
            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Teaching: </Text>
              {aiSummary.teachingStyle}
            </Text>
          )}
          {!!aiSummary.workloadAndGrading && (
            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Workload & Grading: </Text>
              {aiSummary.workloadAndGrading}
            </Text>
          )}
          {Array.isArray(aiSummary.positives) && aiSummary.positives.length > 0 && (
            <Text style={styles.posLine}>+ {aiSummary.positives.join(" · ")}</Text>
          )}
          {Array.isArray(aiSummary.negatives) && aiSummary.negatives.length > 0 && (
            <Text style={styles.negLine}>- {aiSummary.negatives.join(" · ")}</Text>
          )}
        </View>
      )}

      {/* Toggle Reviews */}
      <Pressable
        style={styles.toggleBtn}
        onPress={() => setExpanded((prev) => !prev)}
      >
        <Text style={styles.toggleBtnText}>
          {expanded
            ? `Hide Student Reviews (${total}) ▲`
            : `View Individual Student Reviews (${total}) ▼`}
        </Text>
      </Pressable>

      {expanded && (
        <View style={styles.reviewsPanel}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
            {["all", "5", "4", "3", "2", "1"].map((val) => (
              <Pressable
                key={val}
                style={[styles.filterPill, ratingFilter === val && styles.filterPillActive]}
                onPress={() => {
                  setRatingFilter(val);
                  setVisibleCount(4);
                }}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    ratingFilter === val && styles.filterPillTextActive,
                  ]}
                >
                  {val === "all" ? "All ★" : `${val}★`}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {courses.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
              {["all", ...courses].map((c) => (
                <Pressable
                  key={c}
                  style={[styles.filterPill, courseFilter === c && styles.filterPillActive]}
                  onPress={() => {
                    setCourseFilter(c);
                    setVisibleCount(4);
                  }}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      courseFilter === c && styles.filterPillTextActive,
                    ]}
                  >
                    {c === "all" ? "All Courses" : c}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}

          <View style={styles.sortRow}>
            {[
              { id: "recent", label: "Recent" },
              { id: "highest", label: "Highest ★" },
              { id: "lowest", label: "Lowest ★" },
            ].map((opt) => (
              <Pressable
                key={opt.id}
                style={[styles.sortPill, sortBy === opt.id && styles.sortPillActive]}
                onPress={() => setSortBy(opt.id)}
              >
                <Text
                  style={[styles.sortPillText, sortBy === opt.id && styles.sortPillTextActive]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {shown.map((rev) => (
            <View key={rev.reviewId || rev.id} style={styles.reviewItem}>
              <View style={styles.reviewHeader}>
                <Text style={styles.reviewerText}>
                  {rev.reviewerId || "student_anon"} · {rev.courseNumber}
                  {rev.reviewDate ? ` · ${rev.reviewDate}` : ""}
                </Text>
                <Text style={styles.reviewStars}>
                  Student ★ {Number(rev.stars || 0).toFixed(1)}
                </Text>
              </View>
              <Text style={styles.reviewBody}>{rev.review}</Text>
            </View>
          ))}

          {hasMore && (
            <Pressable
              style={styles.loadMoreBtn}
              onPress={() => setVisibleCount((n) => n + 5)}
            >
              <Text style={styles.loadMoreText}>
                Load More ({filteredReviews.length - visibleCount} left)
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export function MobileProfessorComparisonCard({ comparisonData }) {
  const [expandedProfId, setExpandedProfId] = useState(null);
  const professors = Array.isArray(comparisonData?.professors)
    ? comparisonData.professors
    : [];
  if (professors.length < 2) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.compTitle}>Professor Comparison ({professors.length})</Text>

      {professors.map((prof) => {
        const ins = prof.insights || {};
        const open = expandedProfId === prof.professorId;

        return (
          <View key={prof.professorId || prof.professorName} style={styles.compProfBox}>
            <View style={styles.compProfHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.profName}>{prof.professorName}</Text>
                <Text style={styles.profMeta}>
                  {prof.courseNumber} · {prof.totalReviews} reviews
                </Text>
              </View>
              <Text style={styles.ratingNum}>
                {Number(prof.averageRating || 0).toFixed(2).replace(/\.00$/, ".0")}★
              </Text>
            </View>

            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Teaching: </Text>
              {ins.teachingStyle || "See reviews"}
            </Text>
            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Exams: </Text>
              {ins.examDifficulty || "See reviews"}
            </Text>
            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Workload: </Text>
              {ins.assignmentWorkload || "See reviews"}
            </Text>
            <Text style={styles.summaryLine}>
              <Text style={styles.bold}>Grading: </Text>
              {ins.gradingFairness || "See reviews"}
            </Text>

            <Pressable
              style={styles.subToggleBtn}
              onPress={() => setExpandedProfId(open ? null : prof.professorId)}
            >
              <Text style={styles.subToggleText}>
                {open ? "Hide Full Card ▲" : "Inspect Card & Reviews ▼"}
              </Text>
            </Pressable>

            {open && <MobileProfessorReviewCard professorData={prof} defaultExpanded />}
          </View>
        );
      })}

      {!!comparisonData.recommendation && (
        <View style={styles.recFooter}>
          <Text style={styles.recFooterTitle}>Recommendation</Text>
          <Text style={styles.recFooterText}>{comparisonData.recommendation}</Text>
        </View>
      )}
    </View>
  );
}

export function MobileProfessorRecommendationsList({ recommendations }) {
  const [expandedId, setExpandedId] = useState(null);
  if (!Array.isArray(recommendations) || recommendations.length === 0) return null;

  return (
    <View style={{ marginTop: 10, gap: 10 }}>
      {recommendations.map((rec, idx) => {
        const open = expandedId === rec.professorId;
        const avg = Number(rec.averageRating || 0).toFixed(2).replace(/\.00$/, ".0");

        return (
          <View key={rec.professorId || idx} style={styles.card}>
            <View style={styles.compProfHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.matchBadge}>#{idx + 1} MATCH</Text>
                <Text style={styles.profName}>{rec.professorName}</Text>
                <Text style={styles.profMeta}>
                  {rec.courseNumber} · {rec.totalReviews} reviews
                </Text>
              </View>
              <Text style={styles.ratingNum}>{avg} ★</Text>
            </View>

            {!!rec.matchReason && <Text style={styles.summaryLine}>{rec.matchReason}</Text>}

            <Pressable
              style={styles.subToggleBtn}
              onPress={() => setExpandedId(open ? null : rec.professorId)}
            >
              <Text style={styles.subToggleText}>
                {open ? "Hide Professor Card ▲" : "Inspect Card & Reviews ▼"}
              </Text>
            </Pressable>

            {open && <MobileProfessorReviewCard professorData={rec} />}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    padding: 12,
  },
  headerBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  headerInfo: { flex: 1 },
  profName: { fontSize: 15, fontWeight: "800", color: "#0F172A" },
  profMeta: { fontSize: 12, color: "#475569", marginTop: 2 },
  synthBadge: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#FEF3C7",
  },
  synthBadgeText: { fontSize: 10, fontWeight: "700", color: "#92400E" },
  ratingBox: {
    alignItems: "flex-end",
    backgroundColor: "#F0FDF4",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  ratingBoxLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#166534",
    letterSpacing: 0.4,
  },
  ratingNum: { fontSize: 16, fontWeight: "800", color: "#006633" },
  ratingStars: { fontSize: 11, color: "#D97706" },
  ratingCount: { fontSize: 11, color: "#475569" },
  section: { marginTop: 6, marginBottom: 8 },
  sectionTitle: { fontSize: 12, fontWeight: "700", color: "#1E293B", marginBottom: 4 },
  distRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 3 },
  distLabel: { width: 24, fontSize: 11, fontWeight: "700", color: "#334155" },
  distTrack: {
    flex: 1,
    height: 7,
    borderRadius: 99,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  distFill: { height: "100%", borderRadius: 99 },
  distValue: { width: 52, fontSize: 10, color: "#475569", textAlign: "right" },
  tagsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 },
  tagChip: { borderRadius: 99, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1 },
  tagPos: { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" },
  tagNeg: { backgroundColor: "#FFF1F2", borderColor: "#FECDD3" },
  tagNeu: { backgroundColor: "#F0F9FF", borderColor: "#BAE6FD" },
  tagText: { fontSize: 11, fontWeight: "600" },
  tagTextPos: { color: "#065F46" },
  tagTextNeg: { color: "#9F1239" },
  tagTextNeu: { color: "#0369A1" },
  summaryBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    padding: 9,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 8,
  },
  summaryTitle: { fontSize: 12, fontWeight: "800", color: "#006633", marginBottom: 4 },
  summaryLine: { fontSize: 12, color: "#1E293B", lineHeight: 17, marginBottom: 3 },
  bold: { fontWeight: "700" },
  posLine: { fontSize: 11, color: "#065F46", marginTop: 2 },
  negLine: { fontSize: 11, color: "#9F1239", marginTop: 2 },
  toggleBtn: {
    backgroundColor: "#006633",
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: "center",
  },
  toggleBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  reviewsPanel: { marginTop: 10 },
  filterRow: { flexDirection: "row", marginBottom: 6 },
  filterPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    marginRight: 6,
    backgroundColor: "#FFFFFF",
  },
  filterPillActive: { backgroundColor: "#006633", borderColor: "#006633" },
  filterPillText: { fontSize: 11, fontWeight: "600", color: "#334155" },
  filterPillTextActive: { color: "#FFFFFF" },
  sortRow: { flexDirection: "row", gap: 6, marginBottom: 8 },
  sortPill: {
    flex: 1,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
  },
  sortPillActive: { backgroundColor: "#FEF3C7", borderColor: "#F59E0B" },
  sortPillText: { fontSize: 11, fontWeight: "600", color: "#475569" },
  sortPillTextActive: { color: "#92400E" },
  reviewItem: {
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    padding: 9,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 6,
  },
  reviewHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  reviewerText: { fontSize: 11, fontWeight: "700", color: "#334155", flex: 1 },
  reviewStars: { fontSize: 11, fontWeight: "800", color: "#D97706" },
  reviewBody: { fontSize: 12, color: "#0F172A", lineHeight: 17 },
  loadMoreBtn: {
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#006633",
    alignItems: "center",
    marginTop: 4,
  },
  loadMoreText: { fontSize: 12, fontWeight: "700", color: "#006633" },
  compTitle: { fontSize: 14, fontWeight: "800", color: "#006633", marginBottom: 8 },
  compProfBox: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 8,
  },
  compProfHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 6,
  },
  subToggleBtn: {
    marginTop: 6,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#006633",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
  },
  subToggleText: { fontSize: 11, fontWeight: "700", color: "#006633" },
  recFooter: {
    marginTop: 4,
    padding: 9,
    borderRadius: 8,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  recFooterTitle: { fontSize: 12, fontWeight: "800", color: "#065F46", marginBottom: 2 },
  recFooterText: { fontSize: 12, color: "#064E3B", lineHeight: 17 },
  matchBadge: { fontSize: 10, fontWeight: "800", color: "#006633", marginBottom: 2 },
});
