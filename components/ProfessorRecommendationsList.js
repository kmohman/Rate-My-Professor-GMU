'use client';
import { useState } from "react";
import { Box, Button, Chip, Collapse, Stack, Typography } from "@mui/material";
import ProfessorReviewCard from "./ProfessorReviewCard";

export default function ProfessorRecommendationsList({ recommendations }) {
  const [expandedId, setExpandedId] = useState(null);

  if (!Array.isArray(recommendations) || recommendations.length === 0) {
    return null;
  }

  return (
    <Stack spacing={1.25} sx={{ mt: 1.5 }}>
      {recommendations.map((rec, idx) => {
        const isOpen = expandedId === rec.professorId;
        const avg = Number(rec.averageRating || 0).toFixed(2).replace(/\.00$/, ".0");

        return (
          <Box
            key={rec.professorId || idx}
            sx={{
              p: 1.6,
              borderRadius: 2.5,
              bgcolor: "#0f172a",
              border: "1px solid rgba(255, 204, 51, 0.24)",
              transition: "border-color 0.2s ease",
              "&:hover": { borderColor: "rgba(255, 204, 51, 0.45)" },
            }}
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", sm: "center" }}
              spacing={1}
            >
              <Box>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Chip
                    size="small"
                    label={`#${idx + 1} Match`}
                    sx={{
                      height: 20,
                      fontSize: "0.68rem",
                      fontWeight: 800,
                      bgcolor: "rgba(0, 102, 51, 0.35)",
                      color: "#6ee7b7",
                    }}
                  />
                  <Typography variant="subtitle1" fontWeight={800} color="#f8fafc">
                    {rec.professorName}
                  </Typography>
                </Stack>
                <Typography variant="caption" color="#94a3b8" display="block" sx={{ mt: 0.25 }}>
                  {rec.courseNumber} - {rec.courseName} · {rec.totalReviews} student reviews
                  {rec.hasSyntheticReviews ? " · Synthetic Demo" : ""}
                </Typography>
              </Box>

              <Box textAlign={{ xs: "left", sm: "right" }}>
                <Typography variant="h6" fontWeight={800} color="#FFCC33" sx={{ lineHeight: 1 }}>
                  {avg} ★
                </Typography>
                <Typography variant="caption" color="#94a3b8">
                  Avg Rating
                </Typography>
              </Box>
            </Stack>

            {!!rec.matchReason && (
              <Typography variant="body2" color="#e2e8f0" sx={{ mt: 1, fontSize: "0.85rem", lineHeight: 1.5 }}>
                {rec.matchReason}
              </Typography>
            )}

            <Stack direction="row" flexWrap="wrap" gap={0.65} mt={1}>
              {(rec.tags || []).slice(0, 4).map((t) => (
                <Chip
                  key={t.label}
                  size="small"
                  label={t.label}
                  sx={{
                    height: 22,
                    fontSize: "0.7rem",
                    fontWeight: 600,
                    bgcolor:
                      t.tone === "positive"
                        ? "rgba(16, 185, 129, 0.14)"
                        : t.tone === "negative"
                        ? "rgba(244, 63, 94, 0.14)"
                        : "rgba(56, 189, 248, 0.14)",
                    color:
                      t.tone === "positive"
                        ? "#6ee7b7"
                        : t.tone === "negative"
                        ? "#fda4af"
                        : "#7dd3fc",
                  }}
                />
              ))}
            </Stack>

            <Box sx={{ mt: 1.25 }}>
              <Button
                size="small"
                color="secondary"
                variant="outlined"
                onClick={() => setExpandedId(isOpen ? null : rec.professorId)}
                sx={{ fontSize: "0.76rem", fontWeight: 700 }}
              >
                {isOpen ? "Hide Professor Details" : "Inspect Professor Card & Reviews"}
              </Button>
            </Box>

            <Collapse in={isOpen}>
              {isOpen && <ProfessorReviewCard professorData={rec} />}
            </Collapse>
          </Box>
        );
      })}
    </Stack>
  );
}
