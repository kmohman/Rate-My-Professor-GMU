'use client';
import { useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  InputLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  GradingDoughnutChart,
  WorkloadBarChart,
} from "./CourseCharts";

function daysFromToday(isoDate) {
  if (!isoDate) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(targetUtc)) return null;
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

function countdownBadge(item) {
  if (item.completed) {
    return { label: "Completed", color: "#22C55E" };
  }
  if (!item.dueDate) {
    return {
      label: item.dueDateDisplay || "Not specified",
      color: "#94A3B8",
    };
  }
  const diff = daysFromToday(item.dueDate);
  if (diff === null) return { label: item.dueDate, color: "#94A3B8" };
  if (diff < 0) return { label: `Overdue ${Math.abs(diff)}d`, color: "#EF4444" };
  if (diff === 0) return { label: "Due today", color: "#F59E0B" };
  if (diff === 1) return { label: "Due tomorrow", color: "#F59E0B" };
  if (diff <= 7) return { label: `In ${diff} days`, color: "#FFCC33" };
  return { label: `In ${diff} days`, color: "#38BDF8" };
}

function formatSourceTag(item) {
  if (item.sourceFilename) {
    return item.pageNumber
      ? `${item.sourceFilename}, Page ${item.pageNumber}`
      : item.sourceFilename;
  }
  return item.userCreated ? "Added manually" : "Not specified";
}

function SummaryCard({ label, value, sub, accent = "#FFCC33" }) {
  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        flex: "1 1 160px",
        bgcolor: "#0f172a",
        borderColor: "rgba(255,255,255,0.08)",
        borderRadius: 2.5,
      }}
    >
      <Typography variant="caption" color="text.secondary" fontWeight={600}>
        {label}
      </Typography>
      <Typography variant="h4" fontWeight={800} color={accent} sx={{ my: 0.5 }}>
        {value}
      </Typography>
      {!!sub && (
        <Typography variant="caption" color="text.secondary">
          {sub}
        </Typography>
      )}
    </Paper>
  );
}

export default function CourseDashboardTabs({
  activeTab,
  course,
  onCourseUpdated,
}) {
  const dashboard = course?.dashboard || {};
  const items = useMemo(() => dashboard.items || [], [dashboard.items]);
  const gradingWeights = useMemo(
    () => dashboard.gradingWeights || [],
    [dashboard.gradingWeights]
  );
  const weeklySchedule = useMemo(
    () => dashboard.weeklySchedule || [],
    [dashboard.weeklySchedule]
  );
  const conflicts = useMemo(() => dashboard.conflicts || [], [dashboard.conflicts]);
  const info = dashboard.extractedCourseInfo || {};

  // Shared dashboard API mutation helper
  const [busyMsg, setBusyMsg] = useState("");
  const [dashError, setDashError] = useState("");

  async function patchDashboard(payload) {
    setDashError("");
    const res = await fetch(`/api/courses/${course.id}/dashboard`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || "Failed to update course dashboard.");
    }
    if (data?.course) {
      onCourseUpdated(data.course);
    }
    return data?.course;
  }

  // ==================== OVERVIEW STATE (Policy Editor) ====================
  const [editingPolicies, setEditingPolicies] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    officeHours: "",
    attendancePolicy: "",
    latePolicy: "",
  });

  function openPolicyEdit() {
    setPolicyForm({
      officeHours: info.officeHours?.value || "Not specified",
      attendancePolicy: info.attendancePolicy?.value || "Not specified",
      latePolicy: info.latePolicy?.value || "Not specified",
    });
    setEditingPolicies(true);
  }

  async function savePolicies() {
    try {
      setBusyMsg("Saving policies...");
      await patchDashboard({ action: "updatePolicies", policies: policyForm });
      setEditingPolicies(false);
    } catch (err) {
      setDashError(err.message);
    } finally {
      setBusyMsg("");
    }
  }

  // ==================== ASSIGNMENTS STATE ====================
  const [catFilter, setCatFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemForm, setItemForm] = useState({
    id: "",
    title: "",
    category: "assignment",
    dueDate: "",
    dateStatus: "not_specified",
    time: "",
    weightPercent: "",
    topicsText: "",
    notes: "",
    completed: false,
  });

  function openNewItemModal() {
    setItemForm({
      id: "",
      title: "",
      category: "assignment",
      dueDate: "",
      dateStatus: "not_specified",
      time: "",
      weightPercent: "",
      topicsText: "",
      notes: "",
      completed: false,
    });
    setItemModalOpen(true);
  }

  function openEditItemModal(item) {
    setItemForm({
      id: item.id,
      title: item.title || "",
      category: item.category || "assignment",
      dueDate: item.dueDate || "",
      dateStatus: item.dateStatus || "not_specified",
      time: item.time || "",
      weightPercent: item.weightPercent ?? "",
      topicsText: (item.topics || []).join(", "),
      notes: item.notes || "",
      completed: Boolean(item.completed),
    });
    setItemModalOpen(true);
  }

  async function saveItemModal() {
    try {
      setBusyMsg("Saving task...");
      await patchDashboard({ action: "upsertItem", item: itemForm });
      setItemModalOpen(false);
    } catch (err) {
      setDashError(err.message);
    } finally {
      setBusyMsg("");
    }
  }

  async function toggleItemCompleted(item) {
    try {
      await patchDashboard({
        action: "toggleItem",
        itemId: item.id,
        completed: !item.completed,
      });
    } catch (err) {
      setDashError(err.message);
    }
  }

  async function deleteItem(itemId) {
    try {
      await patchDashboard({ action: "deleteItem", itemId });
    } catch (err) {
      setDashError(err.message);
    }
  }

  // ==================== CALENDAR STATE ====================
  const initialCalDate = useMemo(() => {
    const firstDated = items.find((i) => i.dueDate)?.dueDate;
    if (firstDated) {
      const [y, m] = firstDated.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, 1));
    }
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }, [items]);

  const [calMonthDate, setCalMonthDate] = useState(initialCalDate);
  const [selectedDay, setSelectedDay] = useState("");

  // ==================== GRADES STATE ====================
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [gradeForm, setGradeForm] = useState({ id: "", category: "", weightPercent: "" });
  const [localScores, setLocalScores] = useState({});

  function getScoreValue(g) {
    if (Object.prototype.hasOwnProperty.call(localScores, g.id)) {
      return localScores[g.id];
    }
    return g.scoreEntered ?? "";
  }

  async function persistScore(gId, val) {
    try {
      await patchDashboard({
        action: "updateGradeScores",
        scores: { [gId]: val },
      });
    } catch (err) {
      setDashError(err.message);
    }
  }

  async function saveGradeCategory() {
    try {
      setBusyMsg("Saving grading category...");
      await patchDashboard({ action: "upsertGrade", grade: gradeForm });
      setGradeModalOpen(false);
    } catch (err) {
      setDashError(err.message);
    } finally {
      setBusyMsg("");
    }
  }

  async function removeGradeCategory(gradeId) {
    try {
      await patchDashboard({ action: "deleteGrade", gradeId });
    } catch (err) {
      setDashError(err.message);
    }
  }

  // ==================== DOCUMENTS TAB STATE ====================
  const docFileInputRef = useRef(null);
  const docReplaceInputRef = useRef(null);
  const [docDragging, setDocDragging] = useState(false);
  const [docUploading, setDocUploading] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState("");
  const [docMsg, setDocMsg] = useState({ type: "", text: "" });

  async function handleDocUpload(fileList, replaceId = "") {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    for (const f of files) {
      if (!f.name.toLowerCase().endsWith(".pdf")) {
        setDocMsg({ type: "error", text: `"${f.name}" is not a .pdf file.` });
        return;
      }
      if (f.size > 10 * 1024 * 1024) {
        setDocMsg({ type: "error", text: `"${f.name}" exceeds 10 MB.` });
        return;
      }
    }

    setDocUploading(true);
    setDocMsg({ type: "", text: "" });
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append("files", f));
      if (replaceId) fd.append("replaceDocumentId", replaceId);

      const res = await fetch(`/api/courses/${course.id}/documents`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (data?.course) onCourseUpdated(data.course);
      if (!res.ok) throw new Error(data?.error || "Failed to process PDF.");

      setDocMsg({
        type: "success",
        text: `Processed ${data.uploaded?.length || 0} PDF(s) and refreshed dashboard insights.`,
      });
    } catch (err) {
      setDocMsg({ type: "error", text: err.message });
    } finally {
      setDocUploading(false);
      setReplaceTargetId("");
      if (docFileInputRef.current) docFileInputRef.current.value = "";
      if (docReplaceInputRef.current) docReplaceInputRef.current.value = "";
    }
  }

  async function handleDocDelete(docId) {
    setDocMsg({ type: "", text: "" });
    try {
      const res = await fetch(`/api/courses/${course.id}/documents/${docId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Delete failed.");
      if (data?.course) onCourseUpdated(data.course);
      setDocMsg({ type: "success", text: "Document deleted and dashboard updated." });
    } catch (err) {
      setDocMsg({ type: "error", text: err.message });
    }
  }

  // ==================== COMPUTED METRICS ====================
  const stats = useMemo(() => {
    const assignmentsCount = items.filter((i) => i.category !== "exam").length;
    const examsCount = items.filter((i) => i.category === "exam").length;
    const completedCount = items.filter((i) => i.completed).length;
    const upcomingCount = items.filter((i) => {
      if (i.completed || !i.dueDate) return false;
      const diff = daysFromToday(i.dueDate);
      return diff !== null && diff >= 0 && diff <= 14;
    }).length;
    const overdueCount = items.filter((i) => {
      if (i.completed || !i.dueDate) return false;
      const diff = daysFromToday(i.dueDate);
      return diff !== null && diff < 0;
    }).length;

    return {
      assignmentsCount,
      examsCount,
      completedCount,
      upcomingCount,
      overdueCount,
      total: items.length,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (catFilter !== "all" && it.category !== catFilter) return false;
      if (statusFilter === "completed") return it.completed;
      if (statusFilter === "overdue") {
        const d = daysFromToday(it.dueDate);
        return !it.completed && d !== null && d < 0;
      }
      if (statusFilter === "upcoming") {
        const d = daysFromToday(it.dueDate);
        return !it.completed && d !== null && d >= 0;
      }
      if (statusFilter === "missing_date") return !it.dueDate;
      return true;
    });
  }, [items, catFilter, statusFilter]);

  const examsList = useMemo(() => items.filter((i) => i.category === "exam"), [items]);

  const upcomingList = useMemo(() => {
    return items
      .filter((i) => !i.completed)
      .slice()
      .sort((a, b) => {
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return 0;
      })
      .slice(0, 6);
  }, [items]);

  const gradeStats = useMemo(() => {
    let totalWeight = 0;
    let enteredWeight = 0;
    let weightedPointsEarned = 0;
    let hasMissingWeights = false;

    for (const g of gradingWeights) {
      const w = typeof g.weightPercent === "number" ? g.weightPercent : null;
      if (w === null || w <= 0) {
        hasMissingWeights = true;
        continue;
      }
      totalWeight += w;
      const rawScore = Object.prototype.hasOwnProperty.call(localScores, g.id)
        ? localScores[g.id]
        : g.scoreEntered ?? "";
      if (rawScore !== "" && !Number.isNaN(Number(rawScore))) {
        const s = Number(rawScore);
        enteredWeight += w;
        weightedPointsEarned += (s * w) / 100;
      }
    }

    const currentAverage =
      enteredWeight > 0 ? Number(((weightedPointsEarned / enteredWeight) * 100).toFixed(2)) : null;

    return {
      totalWeight: Number(totalWeight.toFixed(1)),
      enteredWeight: Number(enteredWeight.toFixed(1)),
      weightedPointsEarned: Number(weightedPointsEarned.toFixed(2)),
      currentAverage,
      hasMissingWeights,
    };
  }, [gradingWeights, localScores]);

  // Calendar grid computation
  const calYear = calMonthDate.getUTCFullYear();
  const calMonth = calMonthDate.getUTCMonth();
  const calMonthLabel = calMonthDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const firstWeekday = new Date(Date.UTC(calYear, calMonth, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(calYear, calMonth + 1, 0)).getUTCDate();

  const itemsByDate = useMemo(() => {
    const map = new Map();
    for (const it of items) {
      if (!it.dueDate) continue;
      if (!map.has(it.dueDate)) map.set(it.dueDate, []);
      map.get(it.dueDate).push(it);
    }
    return map;
  }, [items]);

  const selectedDayItems = selectedDay ? itemsByDate.get(selectedDay) || [] : [];

  return (
    <Box sx={{ flex: 1, overflowY: "auto", pr: 0.5, pb: 2 }}>
      {!!dashError && (
        <Alert severity="error" onClose={() => setDashError("")} sx={{ mb: 2 }}>
          {dashError}
        </Alert>
      )}
      {!!busyMsg && (
        <Stack direction="row" spacing={1} alignItems="center" mb={1.5}>
          <CircularProgress size={14} color="secondary" />
          <Typography variant="caption" color="#FFCC33">
            {busyMsg}
          </Typography>
        </Stack>
      )}

      {/* ==================== 1. OVERVIEW TAB ==================== */}
      {activeTab === "overview" && (
        <Stack spacing={2.5}>
          {conflicts.length > 0 && (
            <Alert severity="warning" variant="outlined">
              <Typography variant="subtitle2" fontWeight={700}>
                Conflicting Dates Detected Across Documents
              </Typography>
              {conflicts.map((c) => (
                <Typography key={c.id} variant="body2" sx={{ mt: 0.5 }}>
                  • {c.description}
                </Typography>
              ))}
            </Alert>
          )}

          {course.documents?.length === 0 && items.length === 0 && (
            <Alert severity="info" variant="outlined">
              Upload your syllabus PDF in the <strong>Documents</strong> tab (or sidebar) to
              auto-generate your course dashboard, calendar, grade calculator, and timeline.
            </Alert>
          )}

          {/* Summary Cards */}
          <Stack direction="row" flexWrap="wrap" gap={1.5}>
            <SummaryCard
              label="Assignments / Tasks"
              value={stats.assignmentsCount}
              sub="Assignments, quizzes & projects"
              accent="#38BDF8"
            />
            <SummaryCard
              label="Exams"
              value={stats.examsCount}
              sub="Midterms & finals"
              accent="#F87171"
            />
            <SummaryCard
              label="Upcoming (14d)"
              value={stats.upcomingCount}
              sub={stats.overdueCount > 0 ? `${stats.overdueCount} overdue` : "On track"}
              accent="#FFCC33"
            />
            <SummaryCard
              label="Completed Tasks"
              value={`${stats.completedCount}/${stats.total}`}
              sub={
                stats.total > 0
                  ? `${Math.round((stats.completedCount / stats.total) * 100)}% complete`
                  : "No tasks yet"
              }
              accent="#4ADE80"
            />
          </Stack>

          {/* Charts Row */}
          <Stack direction={{ xs: "column", lg: "row" }} gap={2}>
            <GradingDoughnutChart gradingWeights={gradingWeights} />
            <WorkloadBarChart items={items} />
          </Stack>

          {/* Upcoming Deadlines + Exam Overview */}
          <Stack direction={{ xs: "column", lg: "row" }} gap={2}>
            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                flex: 1,
                bgcolor: "#0f172a",
                borderColor: "rgba(255,255,255,0.08)",
                borderRadius: 2.5,
              }}
            >
              <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1.5}>
                Upcoming Deadlines
              </Typography>
              {upcomingList.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No pending deadlines found.
                </Typography>
              ) : (
                <Stack spacing={1}>
                  {upcomingList.map((it) => {
                    const badge = countdownBadge(it);
                    return (
                      <Box
                        key={it.id}
                        sx={{
                          p: 1.25,
                          borderRadius: 2,
                          bgcolor: "#1e293b",
                          borderLeft: `4px solid ${CATEGORY_COLORS[it.category] || "#3B82F6"}`,
                        }}
                      >
                        <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                          <Typography variant="body2" fontWeight={700}>
                            {it.title}
                          </Typography>
                          <Chip
                            label={badge.label}
                            size="small"
                            sx={{
                              bgcolor: "rgba(255,255,255,0.08)",
                              color: badge.color,
                              fontWeight: 700,
                              fontSize: "0.72rem",
                            }}
                          />
                        </Stack>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {CATEGORY_LABELS[it.category]} · {it.dueDate || it.dueDateDisplay}
                          {it.time ? ` at ${it.time}` : ""} · {formatSourceTag(it)}
                        </Typography>
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </Paper>

            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                flex: 1,
                bgcolor: "#0f172a",
                borderColor: "rgba(255,255,255,0.08)",
                borderRadius: 2.5,
              }}
            >
              <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1.5}>
                Exam Overview
              </Typography>
              {examsList.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No exams extracted from uploaded documents yet.
                </Typography>
              ) : (
                <Stack spacing={1.25}>
                  {examsList.map((ex) => (
                    <Box
                      key={ex.id}
                      sx={{
                        p: 1.25,
                        borderRadius: 2,
                        bgcolor: "#1e293b",
                        borderLeft: `4px solid ${CATEGORY_COLORS.exam}`,
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography variant="body2" fontWeight={700}>
                          {ex.title}
                        </Typography>
                        {ex.weightPercent !== null && ex.weightPercent !== undefined && (
                          <Chip
                            label={`${ex.weightPercent}% of grade`}
                            size="small"
                            sx={{ bgcolor: "rgba(239,68,68,0.18)", color: "#FCA5A5", fontSize: "0.72rem" }}
                          />
                        )}
                      </Stack>
                      <Typography variant="caption" color="#cbd5e1" display="block" mt={0.25}>
                        Date: {ex.dueDate || ex.dueDateDisplay}
                        {ex.time ? ` (${ex.time})` : ""}
                      </Typography>
                      {ex.topics?.length > 0 && (
                        <Typography variant="caption" color="text.secondary" display="block" mt={0.25}>
                          Topics: {ex.topics.join(", ")}
                        </Typography>
                      )}
                      <Typography variant="caption" color="#94a3b8" display="block" mt={0.25}>
                        Source: {formatSourceTag(ex)}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </Paper>
          </Stack>

          {/* Course Policies + Chronological Timeline */}
          <Stack direction={{ xs: "column", lg: "row" }} gap={2}>
            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                flex: 1,
                bgcolor: "#0f172a",
                borderColor: "rgba(255,255,255,0.08)",
                borderRadius: 2.5,
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5}>
                <Typography variant="subtitle2" fontWeight={700} color="#FFCC33">
                  Course Policies &amp; Office Hours
                </Typography>
                <Button size="small" color="secondary" onClick={openPolicyEdit}>
                  Edit Policies
                </Button>
              </Stack>

              <Stack spacing={1.5}>
                {[
                  { label: "Office Hours", data: info.officeHours },
                  { label: "Attendance Policy", data: info.attendancePolicy },
                  { label: "Late Submission Policy", data: info.latePolicy },
                ].map(({ label, data }) => (
                  <Box key={label}>
                    <Typography variant="caption" fontWeight={700} color="#cbd5e1">
                      {label}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {data?.value || "Not specified"}
                    </Typography>
                    {!!data?.sourceFilename && (
                      <Typography variant="caption" color="#64748b">
                        Source: {data.sourceFilename}
                        {data.pageNumber ? `, Page ${data.pageNumber}` : ""}
                      </Typography>
                    )}
                  </Box>
                ))}
              </Stack>
            </Paper>

            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                flex: 1,
                bgcolor: "#0f172a",
                borderColor: "rgba(255,255,255,0.08)",
                borderRadius: 2.5,
              }}
            >
              <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1.5}>
                Semester Timeline &amp; Weekly Schedule
              </Typography>
              {items.length === 0 && weeklySchedule.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No timeline milestones or weekly schedule extracted yet.
                </Typography>
              ) : (
                <Stack spacing={1} maxHeight={260} overflow="auto" pr={0.5}>
                  {items.map((it) => (
                    <Stack
                      key={`tl-${it.id}`}
                      direction="row"
                      spacing={1.25}
                      alignItems="flex-start"
                    >
                      <Box
                        sx={{
                          mt: 0.75,
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          bgcolor: CATEGORY_COLORS[it.category] || "#3B82F6",
                          flexShrink: 0,
                        }}
                      />
                      <Box>
                        <Typography variant="body2" fontWeight={600}>
                          {it.dueDate || it.dueDateDisplay} — {it.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {CATEGORY_LABELS[it.category]} · {formatSourceTag(it)}
                        </Typography>
                      </Box>
                    </Stack>
                  ))}
                  {weeklySchedule.length > 0 && (
                    <>
                      <Divider sx={{ my: 1, borderColor: "rgba(255,255,255,0.08)" }} />
                      {weeklySchedule.map((wk) => (
                        <Box key={wk.id}>
                          <Typography variant="body2" fontWeight={600}>
                            {wk.week}
                            {wk.dateRange ? ` (${wk.dateRange})` : ""}: {wk.topic}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {wk.sourceFilename}
                            {wk.pageNumber ? `, Page ${wk.pageNumber}` : ""}
                          </Typography>
                        </Box>
                      ))}
                    </>
                  )}
                </Stack>
              )}
            </Paper>
          </Stack>
        </Stack>
      )}

      {/* ==================== 2. CALENDAR TAB ==================== */}
      {activeTab === "calendar" && (
        <Stack spacing={2}>
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
            flexWrap="wrap"
            gap={1}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <Button
                size="small"
                variant="outlined"
                color="secondary"
                onClick={() =>
                  setCalMonthDate(new Date(Date.UTC(calYear, calMonth - 1, 1)))
                }
              >
                ← Prev
              </Button>
              <Typography variant="subtitle1" fontWeight={700} minWidth={150} textAlign="center">
                {calMonthLabel}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                color="secondary"
                onClick={() =>
                  setCalMonthDate(new Date(Date.UTC(calYear, calMonth + 1, 1)))
                }
              >
                Next →
              </Button>
            </Stack>

            <Button
              variant="contained"
              color="primary"
              component="a"
              href={`/api/courses/${course.id}/calendar.ics`}
              download
            >
              Export .ICS Calendar
            </Button>
          </Stack>

          <Stack direction="row" flexWrap="wrap" gap={1.5}>
            {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
              <Stack key={cat} direction="row" spacing={0.75} alignItems="center">
                <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: color }} />
                <Typography variant="caption" color="text.secondary">
                  {CATEGORY_LABELS[cat]}
                </Typography>
              </Stack>
            ))}
          </Stack>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
              gap: 0.75,
            }}
          >
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <Typography
                key={d}
                variant="caption"
                fontWeight={700}
                color="text.secondary"
                textAlign="center"
                py={0.5}
              >
                {d}
              </Typography>
            ))}

            {Array.from({ length: firstWeekday }).map((_, idx) => (
              <Box key={`pad-${idx}`} sx={{ minHeight: 74, bgcolor: "rgba(15,23,42,0.35)", borderRadius: 1.5 }} />
            ))}

            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(
                dayNum
              ).padStart(2, "0")}`;
              const dayItems = itemsByDate.get(iso) || [];
              const isSelected = selectedDay === iso;

              return (
                <Paper
                  key={iso}
                  variant="outlined"
                  onClick={() => setSelectedDay(iso)}
                  sx={{
                    minHeight: 74,
                    p: 0.75,
                    bgcolor: isSelected ? "rgba(0, 102, 51, 0.3)" : "#0f172a",
                    borderColor: isSelected ? "#FFCC33" : "rgba(255,255,255,0.08)",
                    borderRadius: 1.5,
                    cursor: "pointer",
                    "&:hover": { borderColor: "#FFCC33" },
                  }}
                >
                  <Typography variant="caption" fontWeight={700} color="#cbd5e1">
                    {dayNum}
                  </Typography>
                  <Stack spacing={0.35} mt={0.25}>
                    {dayItems.slice(0, 2).map((it) => (
                      <Box
                        key={it.id}
                        sx={{
                          px: 0.5,
                          py: 0.15,
                          borderRadius: 0.75,
                          bgcolor: CATEGORY_COLORS[it.category] || "#3B82F6",
                          color: "#fff",
                          fontSize: "0.66rem",
                          fontWeight: 700,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {it.title}
                      </Box>
                    ))}
                    {dayItems.length > 2 && (
                      <Typography variant="caption" fontSize="0.65rem" color="#FFCC33">
                        +{dayItems.length - 2} more
                      </Typography>
                    )}
                  </Stack>
                </Paper>
              );
            })}
          </Box>

          {selectedDay && (
            <Paper
              variant="outlined"
              sx={{ p: 2, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.12)", borderRadius: 2 }}
            >
              <Typography variant="subtitle2" fontWeight={700} color="#FFCC33" mb={1}>
                Deadlines on {selectedDay}
              </Typography>
              {selectedDayItems.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No deadlines scheduled for this date.
                </Typography>
              ) : (
                <Stack spacing={1}>
                  {selectedDayItems.map((it) => (
                    <Box key={it.id}>
                      <Typography variant="body2" fontWeight={700}>
                        [{CATEGORY_LABELS[it.category]}] {it.title}
                        {it.time ? ` — ${it.time}` : ""}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Source: {formatSourceTag(it)}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </Paper>
          )}
        </Stack>
      )}

      {/* ==================== 3. ASSIGNMENTS TAB ==================== */}
      {activeTab === "assignments" && (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
            <Box flex={1} minWidth={200}>
              <Typography variant="subtitle2" fontWeight={700} color="#FFCC33">
                Progress: {stats.completedCount} of {stats.total} completed
              </Typography>
              <LinearProgress
                variant="determinate"
                value={stats.total > 0 ? (stats.completedCount / stats.total) * 100 : 0}
                sx={{ mt: 0.75, height: 8, borderRadius: 4, bgcolor: "#1e293b" }}
              />
            </Box>
            <Button variant="contained" color="primary" onClick={openNewItemModal}>
              + Add Deadline
            </Button>
          </Stack>

          <Stack direction="row" flexWrap="wrap" gap={1}>
            {[
              ["all", "All Categories"],
              ["assignment", "Assignments"],
              ["quiz", "Quizzes"],
              ["project", "Projects"],
              ["exam", "Exams"],
            ].map(([val, label]) => (
              <Chip
                key={val}
                label={label}
                clickable
                color={catFilter === val ? "primary" : "default"}
                variant={catFilter === val ? "filled" : "outlined"}
                onClick={() => setCatFilter(val)}
              />
            ))}
          </Stack>

          <Stack direction="row" flexWrap="wrap" gap={1}>
            {[
              ["all", "All Statuses"],
              ["upcoming", "Upcoming"],
              ["completed", "Completed"],
              ["overdue", "Overdue"],
              ["missing_date", "Needs Date"],
            ].map(([val, label]) => (
              <Chip
                key={val}
                label={label}
                size="small"
                clickable
                color={statusFilter === val ? "secondary" : "default"}
                variant={statusFilter === val ? "filled" : "outlined"}
                onClick={() => setStatusFilter(val)}
              />
            ))}
          </Stack>

          {filteredItems.length === 0 ? (
            <Paper
              variant="outlined"
              sx={{ p: 3, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.08)", borderRadius: 2 }}
            >
              <Typography variant="body2" color="text.secondary">
                No matching tasks. Try adjusting filters, uploading a syllabus PDF, or clicking &ldquo;+ Add Deadline&rdquo;.
              </Typography>
            </Paper>
          ) : (
            <Stack spacing={1.25}>
              {filteredItems.map((it) => {
                const badge = countdownBadge(it);
                return (
                  <Paper
                    key={it.id}
                    variant="outlined"
                    sx={{
                      p: 1.5,
                      bgcolor: "#0f172a",
                      borderColor: "rgba(255,255,255,0.08)",
                      borderLeft: `4px solid ${CATEGORY_COLORS[it.category] || "#3B82F6"}`,
                      borderRadius: 2,
                    }}
                  >
                    <Stack direction="row" alignItems="flex-start" justifyContent="space-between" gap={1}>
                      <Stack direction="row" alignItems="flex-start" gap={1} flex={1}>
                        <Checkbox
                          checked={Boolean(it.completed)}
                          onChange={() => toggleItemCompleted(it)}
                          sx={{ p: 0.5, color: "#94a3b8" }}
                        />
                        <Box flex={1}>
                          <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
                            <Typography
                              variant="subtitle2"
                              fontWeight={700}
                              sx={{ textDecoration: it.completed ? "line-through" : "none" }}
                            >
                              {it.title}
                            </Typography>
                            <Chip
                              label={CATEGORY_LABELS[it.category]}
                              size="small"
                              sx={{
                                height: 20,
                                fontSize: "0.7rem",
                                bgcolor: CATEGORY_COLORS[it.category] || "#3B82F6",
                                color: "#fff",
                              }}
                            />
                            <Chip
                              label={badge.label}
                              size="small"
                              sx={{
                                height: 20,
                                fontSize: "0.7rem",
                                bgcolor: "rgba(255,255,255,0.08)",
                                color: badge.color,
                              }}
                            />
                            {it.userModified && (
                              <Chip label="Edited" size="small" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
                            )}
                          </Stack>
                          <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                            Due: {it.dueDate || it.dueDateDisplay}
                            {it.time ? ` at ${it.time}` : ""}
                            {it.weightPercent !== null && it.weightPercent !== undefined
                              ? ` · Weight: ${it.weightPercent}%`
                              : ""}
                          </Typography>
                          <Typography variant="caption" color="#64748b" display="block">
                            Source: {formatSourceTag(it)}
                          </Typography>
                        </Box>
                      </Stack>

                      <Stack direction="row" spacing={0.5}>
                        <Button size="small" color="secondary" onClick={() => openEditItemModal(it)}>
                          Edit
                        </Button>
                        <Button size="small" color="error" onClick={() => deleteItem(it.id)}>
                          Delete
                        </Button>
                      </Stack>
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Stack>
      )}

      {/* ==================== 4. GRADES TAB ==================== */}
      {activeTab === "grades" && (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
            <Typography variant="subtitle1" fontWeight={700} color="#FFCC33">
              Syllabus Grade Calculator
            </Typography>
            <Button
              variant="contained"
              color="primary"
              onClick={() => {
                setGradeForm({ id: "", category: "", weightPercent: "" });
                setGradeModalOpen(true);
              }}
            >
              + Add Category
            </Button>
          </Stack>

          {gradeStats.hasMissingWeights && (
            <Alert severity="warning" variant="outlined">
              Some categories have no specified percentage weight. Edit them if needed — missing weights are not assumed.
            </Alert>
          )}

          {gradeStats.totalWeight > 0 && gradeStats.totalWeight !== 100 && (
            <Alert severity="info" variant="outlined">
              Extracted category weights currently sum to <strong>{gradeStats.totalWeight}%</strong> (not 100%).
            </Alert>
          )}

          <Stack direction="row" flexWrap="wrap" gap={1.5}>
            <SummaryCard
              label="Current Average (Entered)"
              value={gradeStats.currentAverage !== null ? `${gradeStats.currentAverage}%` : "—"}
              sub={`Across ${gradeStats.enteredWeight}% of total syllabus weight`}
              accent="#4ADE80"
            />
            <SummaryCard
              label="Points Earned So Far"
              value={`${gradeStats.weightedPointsEarned}`}
              sub={`Out of ${gradeStats.totalWeight} total weight points`}
              accent="#FFCC33"
            />
          </Stack>

          {gradingWeights.length === 0 ? (
            <Paper
              variant="outlined"
              sx={{ p: 3, bgcolor: "#0f172a", borderColor: "rgba(255,255,255,0.08)", borderRadius: 2 }}
            >
              <Typography variant="body2" color="text.secondary">
                No grading weights extracted yet. Upload your syllabus PDF or click &ldquo;+ Add Category&rdquo;.
              </Typography>
            </Paper>
          ) : (
            <Stack spacing={1.25}>
              {gradingWeights.map((g) => {
                const scoreVal = getScoreValue(g);
                const contrib =
                  typeof g.weightPercent === "number" &&
                  scoreVal !== "" &&
                  !Number.isNaN(Number(scoreVal))
                    ? ((Number(scoreVal) * g.weightPercent) / 100).toFixed(2)
                    : "—";

                return (
                  <Paper
                    key={g.id}
                    variant="outlined"
                    sx={{
                      p: 1.5,
                      bgcolor: "#0f172a",
                      borderColor: "rgba(255,255,255,0.08)",
                      borderRadius: 2,
                    }}
                  >
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      alignItems={{ xs: "stretch", sm: "center" }}
                      justifyContent="space-between"
                      gap={1.5}
                    >
                      <Box flex={1}>
                        <Typography variant="subtitle2" fontWeight={700}>
                          {g.category} ({g.weightPercent ?? "Not specified"}%)
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Source: {formatSourceTag(g)} · Weighted pts: {contrib}
                        </Typography>
                      </Box>

                      <Stack direction="row" spacing={1} alignItems="center">
                        <TextField
                          label="Score (%)"
                          type="number"
                          size="small"
                          sx={{ width: 120, bgcolor: "#1e293b" }}
                          inputProps={{ min: 0, max: 150, step: 0.5 }}
                          value={scoreVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLocalScores((prev) => ({ ...prev, [g.id]: val }));
                          }}
                          onBlur={(e) => persistScore(g.id, e.target.value)}
                        />
                        <Button
                          size="small"
                          color="secondary"
                          onClick={() => {
                            setGradeForm({
                              id: g.id,
                              category: g.category,
                              weightPercent: g.weightPercent ?? "",
                            });
                            setGradeModalOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          onClick={() => removeGradeCategory(g.id)}
                        >
                          Delete
                        </Button>
                      </Stack>
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Stack>
      )}

      {/* ==================== 5. DOCUMENTS TAB ==================== */}
      {activeTab === "documents" && (
        <Stack spacing={2}>
          <input
            ref={docFileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            hidden
            onChange={(e) => handleDocUpload(e.target.files)}
          />
          <input
            ref={docReplaceInputRef}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => handleDocUpload(e.target.files, replaceTargetId)}
          />

          <Box
            onDragOver={(e) => {
              e.preventDefault();
              setDocDragging(true);
            }}
            onDragLeave={() => setDocDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDocDragging(false);
              handleDocUpload(e.dataTransfer.files);
            }}
            onClick={() => {
              if (!docUploading) docFileInputRef.current?.click();
            }}
            sx={{
              p: 3,
              borderRadius: 2.5,
              border: "2px dashed",
              borderColor: docDragging ? "#FFCC33" : "rgba(255,255,255,0.22)",
              bgcolor: docDragging ? "rgba(255,204,51,0.08)" : "#0f172a",
              textAlign: "center",
              cursor: docUploading ? "wait" : "pointer",
            }}
          >
            {docUploading ? (
              <Stack spacing={1} alignItems="center">
                <CircularProgress size={22} color="secondary" />
                <Typography variant="body2" color="#FFCC33">
                  Extracting PDF text, indexing into Pinecone, and updating Smart Dashboard...
                </Typography>
              </Stack>
            ) : (
              <>
                <Typography variant="subtitle1" fontWeight={700}>
                  Drop Syllabus or Course PDFs Here (or Click to Upload)
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Supports multiple PDFs (max 10 MB each). Dashboard updates automatically while preserving your manual edits.
                </Typography>
              </>
            )}
          </Box>

          {!!docMsg.text && (
            <Alert severity={docMsg.type || "info"} onClose={() => setDocMsg({ type: "", text: "" })}>
              {docMsg.text}
            </Alert>
          )}

          <Stack spacing={1.25}>
            {(course.documents || []).length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No documents uploaded for {course.number} yet.
              </Typography>
            ) : (
              course.documents.map((doc) => (
                <Paper
                  key={doc.id}
                  variant="outlined"
                  sx={{
                    p: 1.5,
                    bgcolor: "#0f172a",
                    borderColor: "rgba(255,255,255,0.08)",
                    borderRadius: 2,
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                    <Box>
                      <Typography variant="subtitle2" fontWeight={700}>
                        {doc.filename}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {doc.pageCount} pages · {doc.chunkCount} Pinecone chunks
                      </Typography>
                    </Box>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Chip label="Ready" size="small" color="primary" />
                      <Button
                        size="small"
                        color="secondary"
                        disabled={docUploading}
                        onClick={() => {
                          setReplaceTargetId(doc.id);
                          docReplaceInputRef.current?.click();
                        }}
                      >
                        Replace
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        disabled={docUploading}
                        onClick={() => handleDocDelete(doc.id)}
                      >
                        Delete
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              ))
            )}
          </Stack>
        </Stack>
      )}

      {/* ==================== DIALOGS ==================== */}
      <Dialog open={itemModalOpen} onClose={() => setItemModalOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{itemForm.id ? "Edit Deadline" : "Add Deadline"}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} mt={0.5}>
            <TextField
              label="Title (e.g., Midterm Exam)"
              size="small"
              fullWidth
              value={itemForm.title}
              onChange={(e) => setItemForm((p) => ({ ...p, title: e.target.value }))}
            />
            <FormControl size="small" fullWidth>
              <InputLabel>Category</InputLabel>
              <Select
                label="Category"
                value={itemForm.category}
                onChange={(e) => setItemForm((p) => ({ ...p, category: e.target.value }))}
              >
                <MenuItem value="assignment">Assignment</MenuItem>
                <MenuItem value="quiz">Quiz</MenuItem>
                <MenuItem value="project">Project</MenuItem>
                <MenuItem value="exam">Exam</MenuItem>
              </Select>
            </FormControl>
            <TextField
              label="Due Date (YYYY-MM-DD, optional)"
              size="small"
              fullWidth
              placeholder="2027-03-15"
              value={itemForm.dueDate}
              onChange={(e) => setItemForm((p) => ({ ...p, dueDate: e.target.value }))}
            />
            <TextField
              label="Time (optional, e.g., 11:59 PM)"
              size="small"
              fullWidth
              value={itemForm.time}
              onChange={(e) => setItemForm((p) => ({ ...p, time: e.target.value }))}
            />
            <TextField
              label="Weight % (optional)"
              type="number"
              size="small"
              fullWidth
              value={itemForm.weightPercent}
              onChange={(e) => setItemForm((p) => ({ ...p, weightPercent: e.target.value }))}
            />
            <TextField
              label="Topics (comma-separated, optional)"
              size="small"
              fullWidth
              value={itemForm.topicsText}
              onChange={(e) => setItemForm((p) => ({ ...p, topicsText: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setItemModalOpen(false)}>Cancel</Button>
          <Button variant="contained" color="primary" onClick={saveItemModal}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={gradeModalOpen} onClose={() => setGradeModalOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{gradeForm.id ? "Edit Grading Category" : "Add Grading Category"}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} mt={0.5}>
            <TextField
              label="Category Name (e.g., Homework)"
              size="small"
              fullWidth
              value={gradeForm.category}
              onChange={(e) => setGradeForm((p) => ({ ...p, category: e.target.value }))}
            />
            <TextField
              label="Weight (%)"
              type="number"
              size="small"
              fullWidth
              value={gradeForm.weightPercent}
              onChange={(e) => setGradeForm((p) => ({ ...p, weightPercent: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setGradeModalOpen(false)}>Cancel</Button>
          <Button variant="contained" color="primary" onClick={saveGradeCategory}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={editingPolicies} onClose={() => setEditingPolicies(false)} fullWidth maxWidth="sm">
        <DialogTitle>Edit Course Policies &amp; Office Hours</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} mt={0.5}>
            <TextField
              label="Office Hours"
              size="small"
              fullWidth
              multiline
              minRows={2}
              value={policyForm.officeHours}
              onChange={(e) => setPolicyForm((p) => ({ ...p, officeHours: e.target.value }))}
            />
            <TextField
              label="Attendance Policy"
              size="small"
              fullWidth
              multiline
              minRows={2}
              value={policyForm.attendancePolicy}
              onChange={(e) => setPolicyForm((p) => ({ ...p, attendancePolicy: e.target.value }))}
            />
            <TextField
              label="Late Submission Policy"
              size="small"
              fullWidth
              multiline
              minRows={2}
              value={policyForm.latePolicy}
              onChange={(e) => setPolicyForm((p) => ({ ...p, latePolicy: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingPolicies(false)}>Cancel</Button>
          <Button variant="contained" color="primary" onClick={savePolicies}>
            Save Policies
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
