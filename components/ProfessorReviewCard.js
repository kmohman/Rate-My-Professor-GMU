'use client';
import { useMemo, useState } from "react";
import {
  Box,
  Button,
  Chip,
  Collapse,
  Divider,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";

const TAG_STYLES = {
  positive: {
    bgcolor: "rgba(16, 185, 129, 0.14)",
    color: "#6ee7b7",
    borderColor: "rgba(16, 185, 129, 0.35)",
  },
  negative: {
    bgcolor: "rgba(244, 63, 94, 0.14)",
    color: "#fda4af",
    borderColor: "rgba(244, 63, 94, 0.35)",
  },
  neutral: {
    bgcolor: "rgba(56, 189, 248, 0.14)",
    color: "#7dd3fc",
    borderColor: "rgba(56, 189, 248, 0.35)",
  },
};

function renderStarsVisual(rating) {
  const rounded = Math.round(Number(rating) || 0);
  return "★".repeat(Math.max(0, Math.min(5, rounded))) +
    "☆".repeat(Math.max(0, 5 - Math.max(0, Math.min(5, rounded))));
}

function bucketStar(stars) {
  return Math.min(5, Math.max(1, Math.round(Number(stars) || 1)));
}

export default function ProfessorReviewCard({ professorData, defaultExpanded = false }) {
  const [reviewsExpanded, setReviewsExpanded] = useState(defaultExpanded);
  const [sortBy, setSortBy] = useState("recent");
  const [ratingFilter, setRatingFilter] = useState("all");
  const [courseFilter, setCourseFilter] = useState("all");
  const [visibleCount, setVisibleCount] = useState(4);

  const reviews = useMemo(
    () => (Array.isArray(professorData?.reviews) ? professorData.reviews : []),
    [professorData]
  );

  const courses = useMemo(() => {
    const list = Array.isArray(professorData?.courses)
      ? professorData.courses
      : [];
    return list.filter(Boolean);
  }, [professorData]);

  const filteredAndSorted = useMemo(() => {
    const filtered = reviews.filter((r) => {
      if (ratingFilter !== "all" && bucketStar(r.stars) !== Number(ratingFilter)) {
        return false;
      }
      if (courseFilter !== "all" && r.subject !== courseFilter && r.courseNumber !== courseFilter) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "highest") return (b.stars || 0) - (a.stars || 0);
      if (sortBy === "lowest") return (a.stars || 0) - (b.stars || 0);
      if (a.reviewDate && b.reviewDate) {
        return b.reviewDate.localeCompare(a.reviewDate);
      }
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
  const shownReviews = filteredAndSorted.slice(0, visibleCount);
  const hasMore = visibleCount < filteredAndSorted.length;

  return (
    <Box
      sx={{
        mt: 1.5,
        borderRadius: 3,
        bgcolor: "#0f172a",
        border: "1px solid rgba(255, 204, 51, 0.25)",
        overflow: "hidden",
        transition: "border-color 0.2s ease",
        "&:hover": { borderColor: "rgba(255, 204, 51, 0.48)" },
      }}
    >
      {/* Header */}
      <Box
        sx={{
          p: { xs: 1.75, sm: 2.25 },
          background:
            "linear-gradient(135deg, rgba(0, 102, 51, 0.28) 0%, rgba(15, 23, 42, 0.96) 70%)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", sm: "center" }}
          spacing={1.5}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography variant="h6" fontWeight={800} color="#f8fafc" sx={{ lineHeight: 1.2 }}>
                {professorData.professorName}
              </Typography>
              {professorData.hasSyntheticReviews && (
                <Chip
                  size="small"
                  label="Synthetic Demo Data"
                  sx={{
                    height: 20,
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    bgcolor: "rgba(251, 191, 36, 0.14)",
                    color: "#fde68a",
                    border: "1px solid rgba(251, 191, 36, 0.35)",
                  }}
                />
              )}
            </Stack>
            <Typography variant="body2" color="#cbd5e1" sx={{ mt: 0.4 }}>
              {professorData.university} · {professorData.department || "Computer Science"}
            </Typography>
            <Stack direction="row" flexWrap="wrap" gap={0.75} mt={1}>
              {(courses.length > 0
                ? courses
                : [`${professorData.courseNumber} - ${professorData.courseName}`]
              ).map((course) => (
                <Chip
                  key={course}
                  size="small"
                  label={course}
                  sx={{
                    bgcolor: "rgba(255,255,255,0.07)",
                    color: "#e2e8f0",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                />
              ))}
            </Stack>
          </Box>

          <Box
            sx={{
              px: 2,
              py: 1.1,
              borderRadius: 2.5,
              bgcolor: "rgba(15, 23, 42, 0.88)",
              border: "1px solid rgba(255, 204, 51, 0.3)",
              textAlign: { xs: "left", sm: "right" },
              minWidth: 152,
            }}
          >
            <Typography
              variant="caption"
              color="#94a3b8"
              fontWeight={700}
              display="block"
              sx={{ fontSize: "0.66rem", letterSpacing: "0.06em", mb: 0.35 }}
            >
              OVERALL AVERAGE RATING
            </Typography>
            <Stack direction="row" alignItems="baseline" justifyContent={{ xs: "flex-start", sm: "flex-end" }} spacing={0.5}>
              <Typography variant="h4" fontWeight={800} color="#FFCC33" sx={{ lineHeight: 1 }}>
                {avg}
              </Typography>
              <Typography variant="body2" color="#94a3b8" fontWeight={600}>
                / 5
              </Typography>
            </Stack>
            <Typography variant="body2" color="#FFCC33" sx={{ letterSpacing: 1, mt: 0.25 }}>
              {renderStarsVisual(professorData.averageRating)}
            </Typography>
            <Typography variant="caption" color="#cbd5e1" display="block">
              Across {total} student {total === 1 ? "review" : "reviews"}
            </Typography>
          </Box>
        </Stack>
      </Box>

      {/* Body: Distribution + Tags + AI Summary */}
      <Box sx={{ p: { xs: 1.75, sm: 2.25 } }}>
        {/* Rating Distribution */}
        {dist.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" fontWeight={700} color="#e2e8f0" mb={1}>
              Rating Distribution
            </Typography>
            <Stack spacing={0.65}>
              {dist.map((row) => (
                <Stack key={row.stars} direction="row" alignItems="center" spacing={1.25}>
                  <Typography variant="caption" color="#cbd5e1" sx={{ width: 34, fontWeight: 700 }}>
                    {row.stars} ★
                  </Typography>
                  <Box
                    sx={{
                      flexGrow: 1,
                      height: 8,
                      borderRadius: 99,
                      bgcolor: "rgba(255,255,255,0.08)",
                      overflow: "hidden",
                    }}
                  >
                    <Box
                      sx={{
                        width: `${row.percentage}%`,
                        height: "100%",
                        borderRadius: 99,
                        bgcolor:
                          row.stars >= 4 ? "#10b981" : row.stars === 3 ? "#f59e0b" : "#f43f5e",
                        transition: "width 0.35s ease",
                      }}
                    />
                  </Box>
                  <Typography
                    variant="caption"
                    color="#94a3b8"
                    sx={{ width: 68, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
                  >
                    {row.count} ({row.percentage}%)
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Box>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" fontWeight={700} color="#e2e8f0" mb={0.75}>
              Student Feedback Tags
            </Typography>
            <Stack direction="row" flexWrap="wrap" gap={0.75}>
              {tags.map((tag) => {
                const style = TAG_STYLES[tag.tone] || TAG_STYLES.neutral;
                return (
                  <Chip
                    key={tag.label}
                    size="small"
                    variant="outlined"
                    label={`${tag.label} (${tag.count})`}
                    sx={{
                      ...style,
                      fontWeight: 600,
                      fontSize: "0.74rem",
                    }}
                  />
                );
              })}
            </Stack>
          </Box>
        )}

        {/* AI Summary */}
        {aiSummary && (
          <Box
            sx={{
              p: 1.5,
              mb: 2,
              borderRadius: 2,
              bgcolor: "rgba(30, 41, 59, 0.72)",
              border: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={0.75}>
              AI Review Summary
            </Typography>
            {!!aiSummary.teachingStyle && (
              <Typography variant="body2" color="#e2e8f0" sx={{ mb: 1, fontSize: "0.86rem" }}>
                <strong>Teaching Style:</strong> {aiSummary.teachingStyle}
              </Typography>
            )}
            {!!aiSummary.workloadAndGrading && (
              <Typography variant="body2" color="#cbd5e1" sx={{ mb: 1, fontSize: "0.85rem" }}>
                <strong>Workload & Grading:</strong> {aiSummary.workloadAndGrading}
              </Typography>
            )}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} mt={1}>
              {Array.isArray(aiSummary.positives) && aiSummary.positives.length > 0 && (
                <Box flex={1}>
                  <Typography variant="caption" fontWeight={700} color="#6ee7b7" display="block" mb={0.4}>
                    Common Positives
                  </Typography>
                  {aiSummary.positives.map((p, idx) => (
                    <Typography key={idx} variant="caption" color="#cbd5e1" display="block" sx={{ mb: 0.25 }}>
                      • {p}
                    </Typography>
                  ))}
                </Box>
              )}
              {Array.isArray(aiSummary.negatives) && aiSummary.negatives.length > 0 && (
                <Box flex={1}>
                  <Typography variant="caption" fontWeight={700} color="#fda4af" display="block" mb={0.4}>
                    Common Challenges
                  </Typography>
                  {aiSummary.negatives.map((n, idx) => (
                    <Typography key={idx} variant="caption" color="#cbd5e1" display="block" sx={{ mb: 0.25 }}>
                      • {n}
                    </Typography>
                  ))}
                </Box>
              )}
            </Stack>
            {Array.isArray(aiSummary.supportingReviewIds) && aiSummary.supportingReviewIds.length > 0 && (
              <Typography variant="caption" color="#94a3b8" display="block" sx={{ mt: 0.75 }}>
                Supporting reviews: {aiSummary.supportingReviewIds.join(", ")}
              </Typography>
            )}
          </Box>
        )}

        {/* Expandable Individual Reviews */}
        <Divider sx={{ borderColor: "rgba(255,255,255,0.08)", mb: 1.5 }} />
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
          <Button
            size="small"
            variant={reviewsExpanded ? "outlined" : "contained"}
            color="secondary"
            onClick={() => setReviewsExpanded((prev) => !prev)}
            sx={{ fontWeight: 700, borderRadius: 2 }}
          >
            {reviewsExpanded
              ? `Hide Individual Student Reviews (${total})`
              : `View Individual Student Reviews (${total})`}
          </Button>
          <Typography variant="caption" color="#94a3b8">
            Click to filter, sort, and inspect student feedback
          </Typography>
        </Stack>

        <Collapse in={reviewsExpanded}>
          <Box sx={{ mt: 1.75 }}>
            {/* Controls: Sort, Rating Filter, Course Filter */}
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1.25}
              alignItems={{ xs: "stretch", sm: "center" }}
              justifyContent="space-between"
              mb={1.5}
            >
              <Stack direction="row" flexWrap="wrap" gap={0.6} alignItems="center">
                {["all", "5", "4", "3", "2", "1"].map((val) => (
                  <Chip
                    key={val}
                    size="small"
                    clickable
                    label={val === "all" ? "All ★" : `${val}★`}
                    onClick={() => {
                      setRatingFilter(val);
                      setVisibleCount(4);
                    }}
                    color={ratingFilter === val ? "secondary" : "default"}
                    variant={ratingFilter === val ? "filled" : "outlined"}
                    sx={{ fontSize: "0.74rem", fontWeight: 600 }}
                  />
                ))}
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center">
                {courses.length > 1 && (
                  <Select
                    size="small"
                    value={courseFilter}
                    onChange={(e) => {
                      setCourseFilter(e.target.value);
                      setVisibleCount(4);
                    }}
                    sx={{ fontSize: "0.78rem", minWidth: 120 }}
                  >
                    <MenuItem value="all">All courses</MenuItem>
                    {courses.map((c) => (
                      <MenuItem key={c} value={c}>
                        {c}
                      </MenuItem>
                    ))}
                  </Select>
                )}
                <Select
                  size="small"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  sx={{ fontSize: "0.78rem", minWidth: 135 }}
                >
                  <MenuItem value="recent">Most Recent</MenuItem>
                  <MenuItem value="highest">Highest Rating</MenuItem>
                  <MenuItem value="lowest">Lowest Rating</MenuItem>
                </Select>
              </Stack>
            </Stack>

            {/* Review Cards */}
            {shownReviews.length === 0 ? (
              <Typography variant="body2" color="#94a3b8" sx={{ py: 1.5 }}>
                No reviews match the selected filter.
              </Typography>
            ) : (
              <Stack spacing={1.1}>
                {shownReviews.map((rev) => (
                  <Box
                    key={rev.reviewId || rev.id}
                    sx={{
                      p: 1.4,
                      borderRadius: 2,
                      bgcolor: "#131c2e",
                      border: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <Stack
                      direction="row"
                      justifyContent="space-between"
                      alignItems="center"
                      flexWrap="wrap"
                      gap={1}
                    >
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography variant="caption" fontWeight={700} color="#f8fafc">
                          {rev.reviewerId || "student_anon"}
                        </Typography>
                        <Typography variant="caption" color="#94a3b8">
                          · {rev.courseNumber}
                        </Typography>
                        {!!rev.reviewDate && (
                          <Typography variant="caption" color="#94a3b8">
                            · {rev.reviewDate}
                          </Typography>
                        )}
                        {rev.isSynthetic && (
                          <Chip
                            size="small"
                            label="Synthetic"
                            sx={{
                              height: 18,
                              fontSize: "0.65rem",
                              bgcolor: "rgba(255,255,255,0.07)",
                              color: "#cbd5e1",
                            }}
                          />
                        )}
                      </Stack>
                      <Chip
                        size="small"
                        label={`Student Rating: ★ ${Number(rev.stars || 0).toFixed(1)}`}
                        sx={{
                          height: 22,
                          fontWeight: 700,
                          fontSize: "0.74rem",
                          bgcolor:
                            rev.stars >= 4
                              ? "rgba(16, 185, 129, 0.16)"
                              : rev.stars >= 3
                              ? "rgba(245, 158, 11, 0.16)"
                              : "rgba(244, 63, 94, 0.16)",
                          color:
                            rev.stars >= 4 ? "#6ee7b7" : rev.stars >= 3 ? "#fde68a" : "#fda4af",
                        }}
                      />
                    </Stack>
                    <Typography
                      variant="body2"
                      color="#e2e8f0"
                      sx={{ mt: 0.75, fontSize: "0.85rem", lineHeight: 1.5 }}
                    >
                      {rev.review}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            )}

            {hasMore && (
              <Box sx={{ mt: 1.5, textAlign: "center" }}>
                <Button
                  size="small"
                  variant="outlined"
                  color="secondary"
                  onClick={() => setVisibleCount((n) => n + 5)}
                >
                  Load More ({filteredAndSorted.length - visibleCount} remaining)
                </Button>
              </Box>
            )}
          </Box>
        </Collapse>
      </Box>
    </Box>
  );
}
