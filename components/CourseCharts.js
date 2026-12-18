'use client';
import { Box, Paper, Stack, Typography } from "@mui/material";

export const CATEGORY_COLORS = {
  assignment: "#3B82F6", // blue
  quiz: "#8B5CF6", // purple
  project: "#F59E0B", // amber
  exam: "#EF4444", // red
};

export const CATEGORY_LABELS = {
  assignment: "Assignment",
  quiz: "Quiz",
  project: "Project",
  exam: "Exam",
};

const DOUGHNUT_PALETTE = [
  "#006633",
  "#FFCC33",
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
  "#EF4444",
  "#14B8A6",
  "#EC4899",
];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export function GradingDoughnutChart({ gradingWeights = [] }) {
  const valid = gradingWeights.filter(
    (g) => typeof g.weightPercent === "number" && g.weightPercent > 0
  );
  const totalWeight = valid.reduce((sum, g) => sum + g.weightPercent, 0);

  if (valid.length === 0 || totalWeight <= 0) {
    return (
      <Paper
        variant="outlined"
        sx={{ p: 2.5, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.08)", borderRadius: 2.5, flex: 1 }}
      >
        <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" gutterBottom>
          Grading Breakdown
        </Typography>
        <Typography variant="body2" color="text.secondary">
          No grading percentage weights extracted yet. Upload a syllabus PDF or add categories in the Grades tab.
        </Typography>
      </Paper>
    );
  }

  let angleCursor = 0;
  const slices = valid.map((g, idx) => {
    const sweep = (g.weightPercent / totalWeight) * 360;
    const startAngle = angleCursor;
    const endAngle = angleCursor + Math.max(sweep - 1.5, 0.5);
    angleCursor += sweep;
    return {
      ...g,
      color: DOUGHNUT_PALETTE[idx % DOUGHNUT_PALETTE.length],
      startAngle,
      endAngle,
      fullCircle: valid.length === 1,
    };
  });

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2.5, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.08)", borderRadius: 2.5, flex: 1 }}
    >
      <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1.5}>
        Grading Percentage Weights
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5} alignItems="center">
        <Box sx={{ position: "relative", width: 160, height: 160, flexShrink: 0 }}>
          <svg viewBox="0 0 160 160" width="160" height="160">
            {slices.map((s) =>
              s.fullCircle ? (
                <circle
                  key={s.id}
                  cx="80"
                  cy="80"
                  r="56"
                  fill="none"
                  stroke={s.color}
                  strokeWidth="22"
                />
              ) : (
                <path
                  key={s.id}
                  d={describeArc(80, 80, 56, s.startAngle, s.endAngle)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="22"
                  strokeLinecap="butt"
                />
              )
            )}
          </svg>
          <Box
            sx={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <Typography variant="h6" fontWeight={800} color="#f8fafc" lineHeight={1}>
              {totalWeight}%
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Total Weight
            </Typography>
          </Box>
        </Box>

        <Stack spacing={0.85} flex={1} width="100%">
          {slices.map((s) => (
            <Stack
              key={s.id}
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              gap={1}
            >
              <Stack direction="row" spacing={1} alignItems="center" minWidth={0}>
                <Box
                  sx={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    bgcolor: s.color,
                    flexShrink: 0,
                  }}
                />
                <Typography variant="body2" noWrap title={s.category}>
                  {s.category}
                </Typography>
              </Stack>
              <Typography variant="body2" fontWeight={700} color="#e2e8f0">
                {s.weightPercent}%
              </Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Paper>
  );
}

export function WorkloadBarChart({ items = [] }) {
  const monthBuckets = new Map();

  for (const item of items) {
    if (!item.dueDate) continue;
    const ym = item.dueDate.slice(0, 7); // YYYY-MM
    if (!monthBuckets.has(ym)) {
      monthBuckets.set(ym, { ym, assignment: 0, quiz: 0, project: 0, exam: 0, total: 0 });
    }
    const bucket = monthBuckets.get(ym);
    const cat = CATEGORY_COLORS[item.category] ? item.category : "assignment";
    bucket[cat] += 1;
    bucket.total += 1;
  }

  const months = Array.from(monthBuckets.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  const maxTotal = Math.max(1, ...months.map((m) => m.total));

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2.5, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.08)", borderRadius: 2.5, flex: 1 }}
    >
      <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1.5}>
        Workload Distribution by Month
      </Typography>

      {months.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No dated deadlines extracted yet. Deadlines with confirmed dates will appear by month here.
        </Typography>
      ) : (
        <>
          <Stack direction="row" spacing={2} alignItems="flex-end" height={150} pt={2} pb={1} sx={{ overflowX: "auto" }}>
            {months.map((m) => {
              const label = new Date(`${m.ym}-15T12:00:00Z`).toLocaleDateString("en-US", {
                month: "short",
                year: "2-digit",
                timeZone: "UTC",
              });
              return (
                <Stack key={m.ym} alignItems="center" spacing={0.5} minWidth={48} flex={1}>
                  <Typography variant="caption" color="#cbd5e1" fontWeight={700}>
                    {m.total}
                  </Typography>
                  <Box
                    sx={{
                      width: 28,
                      height: Math.max(14, Math.round((m.total / maxTotal) * 96)),
                      borderRadius: 1.5,
                      overflow: "hidden",
                      display: "flex",
                      flexDirection: "column-reverse",
                      bgcolor: "rgba(255,255,255,0.06)",
                    }}
                  >
                    {["assignment", "quiz", "project", "exam"].map((cat) =>
                      m[cat] > 0 ? (
                        <Box
                          key={cat}
                          title={`${CATEGORY_LABELS[cat]}: ${m[cat]}`}
                          sx={{
                            height: `${(m[cat] / m.total) * 100}%`,
                            bgcolor: CATEGORY_COLORS[cat],
                          }}
                        />
                      ) : null
                    )}
                  </Box>
                  <Typography variant="caption" color="text.secondary">
                    {label}
                  </Typography>
                </Stack>
              );
            })}
          </Stack>

          <Stack direction="row" flexWrap="wrap" gap={1.5} mt={1}>
            {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
              <Stack key={cat} direction="row" spacing={0.75} alignItems="center">
                <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: color }} />
                <Typography variant="caption" color="text.secondary">
                  {CATEGORY_LABELS[cat]}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </>
      )}
    </Paper>
  );
}
