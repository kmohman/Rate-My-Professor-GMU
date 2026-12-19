'use client';
import { useState } from "react";
import { Box, Button, Chip, Collapse, Divider, Stack, Typography } from "@mui/material";
import ProfessorReviewCard from "./ProfessorReviewCard";

export default function ProfessorComparisonCard({ comparisonData }) {
  const [expandedProfId, setExpandedProfId] = useState(null);

  const professors = Array.isArray(comparisonData?.professors)
    ? comparisonData.professors
    : [];
  if (professors.length < 2) return null;

  return (
    <Box
      sx={{
        mt: 1.5,
        borderRadius: 3,
        bgcolor: "#0f172a",
        border: "1px solid rgba(56, 189, 248, 0.3)",
        p: { xs: 1.5, sm: 2.25 },
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} mb={1.5}>
        <Typography variant="subtitle1" fontWeight={800} color="#7dd3fc">
          Side-by-Side Professor Comparison
        </Typography>
        <Chip
          size="small"
          label={`${professors.length} Professors`}
          sx={{
            bgcolor: "rgba(56, 189, 248, 0.14)",
            color: "#7dd3fc",
            fontWeight: 700,
            fontSize: "0.72rem",
          }}
        />
      </Stack>

      {/* Responsive Side-by-Side Columns */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr",
            md: professors.length === 2 ? "1fr 1fr" : "repeat(auto-fit, minmax(250px, 1fr))",
          },
          gap: 1.5,
        }}
      >
        {professors.map((prof) => {
          const insights = prof.insights || {};
          const isExpanded = expandedProfId === prof.professorId;

          return (
            <Box
              key={prof.professorId || prof.professorName}
              sx={{
                p: 1.75,
                borderRadius: 2.5,
                bgcolor: "#131c2e",
                border: "1px solid rgba(255,255,255,0.1)",
                display: "flex",
                flexDirection: "column",
                gap: 1,
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
                <Box>
                  <Typography variant="subtitle1" fontWeight={800} color="#f8fafc" sx={{ lineHeight: 1.25 }}>
                    {prof.professorName}
                  </Typography>
                  <Typography variant="caption" color="#94a3b8" display="block">
                    {prof.courseNumber} · {prof.totalReviews} reviews
                  </Typography>
                </Box>
                <Box textAlign="right">
                  <Typography variant="h6" fontWeight={800} color="#FFCC33" sx={{ lineHeight: 1 }}>
                    {Number(prof.averageRating || 0).toFixed(2).replace(/\.00$/, ".0")}
                  </Typography>
                  <Typography variant="caption" color="#94a3b8">
                    / 5 ★
                  </Typography>
                </Box>
              </Stack>

              {/* Compact Rating Distribution */}
              <Stack spacing={0.4}>
                {(prof.ratingDistribution || []).map((row) => (
                  <Stack key={row.stars} direction="row" alignItems="center" spacing={0.75}>
                    <Typography variant="caption" color="#cbd5e1" sx={{ width: 24, fontSize: "0.7rem" }}>
                      {row.stars}★
                    </Typography>
                    <Box
                      sx={{
                        flexGrow: 1,
                        height: 6,
                        borderRadius: 99,
                        bgcolor: "rgba(255,255,255,0.08)",
                        overflow: "hidden",
                      }}
                    >
                      <Box
                        sx={{
                          width: `${row.percentage}%`,
                          height: "100%",
                          bgcolor:
                            row.stars >= 4 ? "#10b981" : row.stars === 3 ? "#f59e0b" : "#f43f5e",
                        }}
                      />
                    </Box>
                    <Typography variant="caption" color="#94a3b8" sx={{ width: 28, fontSize: "0.68rem", textAlign: "right" }}>
                      {row.count}
                    </Typography>
                  </Stack>
                ))}
              </Stack>

              <Divider sx={{ borderColor: "rgba(255,255,255,0.08)" }} />

              <Typography variant="caption" color="#e2e8f0">
                <strong>Teaching Style:</strong> {insights.teachingStyle || "See reviews"}
              </Typography>
              <Typography variant="caption" color="#cbd5e1">
                <strong>Exam Difficulty:</strong> {insights.examDifficulty || "See reviews"}
              </Typography>
              <Typography variant="caption" color="#cbd5e1">
                <strong>Workload:</strong> {insights.assignmentWorkload || "See reviews"}
              </Typography>
              <Typography variant="caption" color="#cbd5e1">
                <strong>Grading Fairness:</strong> {insights.gradingFairness || "See reviews"}
              </Typography>

              {Array.isArray(insights.positives) && insights.positives.length > 0 && (
                <Box>
                  <Typography variant="caption" fontWeight={700} color="#6ee7b7" display="block">
                    Positives
                  </Typography>
                  {insights.positives.map((item, i) => (
                    <Typography key={i} variant="caption" color="#cbd5e1" display="block">
                      + {item}
                    </Typography>
                  ))}
                </Box>
              )}

              {Array.isArray(insights.negatives) && insights.negatives.length > 0 && (
                <Box>
                  <Typography variant="caption" fontWeight={700} color="#fda4af" display="block">
                    Negatives
                  </Typography>
                  {insights.negatives.map((item, i) => (
                    <Typography key={i} variant="caption" color="#cbd5e1" display="block">
                      - {item}
                    </Typography>
                  ))}
                </Box>
              )}

              <Box sx={{ mt: "auto", pt: 0.75 }}>
                <Button
                  size="small"
                  fullWidth
                  variant="outlined"
                  color="secondary"
                  onClick={() =>
                    setExpandedProfId(isExpanded ? null : prof.professorId)
                  }
                  sx={{ fontSize: "0.76rem", fontWeight: 700 }}
                >
                  {isExpanded ? "Hide Review Details" : "Inspect Full Card & Reviews"}
                </Button>
              </Box>
            </Box>
          );
        })}
      </Box>

      {/* Expandable Selected Professor Detail Card */}
      <Collapse in={Boolean(expandedProfId)}>
        {expandedProfId && (
          <ProfessorReviewCard
            professorData={professors.find((p) => p.professorId === expandedProfId)}
            defaultExpanded
          />
        )}
      </Collapse>

      {/* Recommendation Footer */}
      {!!comparisonData.recommendation && (
        <Box
          sx={{
            mt: 1.5,
            p: 1.4,
            borderRadius: 2,
            bgcolor: "rgba(0, 102, 51, 0.2)",
            border: "1px solid rgba(16, 185, 129, 0.35)",
          }}
        >
          <Typography variant="caption" fontWeight={800} color="#6ee7b7" display="block" mb={0.25}>
            Recommendation
          </Typography>
          <Typography variant="body2" color="#f8fafc" sx={{ fontSize: "0.85rem" }}>
            {comparisonData.recommendation}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
