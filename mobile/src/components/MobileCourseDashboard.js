import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  deleteCourseDocument,
  fetchCourseIcs,
  updateCourseDashboard,
  uploadCoursePdfs,
} from "../services/chatApi";

const CATEGORY_COLORS = {
  assignment: "#3B82F6",
  quiz: "#8B5CF6",
  project: "#F59E0B",
  exam: "#EF4444",
};

const CATEGORY_LABELS = {
  assignment: "Assignment",
  quiz: "Quiz",
  project: "Project",
  exam: "Exam",
};

const GRADE_PALETTE = [
  "#006633",
  "#D97706",
  "#3B82F6",
  "#8B5CF6",
  "#EF4444",
  "#14B8A6",
  "#EC4899",
];

const MAX_PDF_MB = 10;

function daysFromToday(isoDate) {
  if (!isoDate) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(targetUtc)) return null;
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

function countdownBadge(item) {
  if (item.completed) return { label: "Completed", color: "#15803D", bg: "#DCFCE7" };
  if (!item.dueDate) {
    return { label: item.dueDateDisplay || "Not specified", color: "#475569", bg: "#E2E8F0" };
  }
  const diff = daysFromToday(item.dueDate);
  if (diff === null) return { label: item.dueDate, color: "#475569", bg: "#E2E8F0" };
  if (diff < 0) return { label: `Overdue ${Math.abs(diff)}d`, color: "#B91C1C", bg: "#FEE2E2" };
  if (diff === 0) return { label: "Due today", color: "#B45309", bg: "#FEF3C7" };
  if (diff === 1) return { label: "Tomorrow", color: "#B45309", bg: "#FEF3C7" };
  if (diff <= 7) return { label: `In ${diff}d`, color: "#92400E", bg: "#FEF3C7" };
  return { label: `In ${diff}d`, color: "#0369A1", bg: "#E0F2FE" };
}

function formatSourceTag(item) {
  if (item.sourceFilename) {
    return item.pageNumber
      ? `${item.sourceFilename}, Page ${item.pageNumber}`
      : item.sourceFilename;
  }
  return item.userCreated ? "Added manually" : "Not specified";
}

export default function MobileCourseDashboard({
  activeTab,
  course,
  getToken,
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

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function patchDashboard(payload) {
    setError("");
    const token = await getToken();
    const res = await updateCourseDashboard(token, course.id, payload);
    if (res?.course) onCourseUpdated(res.course);
    return res?.course;
  }

  // ==================== POLICIES MODAL ====================
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    officeHours: "",
    attendancePolicy: "",
    latePolicy: "",
  });

  function openPoliciesModal() {
    setPolicyForm({
      officeHours: info.officeHours?.value || "Not specified",
      attendancePolicy: info.attendancePolicy?.value || "Not specified",
      latePolicy: info.latePolicy?.value || "Not specified",
    });
    setPolicyModalOpen(true);
  }

  async function savePolicies() {
    try {
      setBusy("Saving policies...");
      await patchDashboard({ action: "updatePolicies", policies: policyForm });
      setPolicyModalOpen(false);
    } catch (err) {
      setError(err?.message || "Failed to save policies.");
    } finally {
      setBusy("");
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
    time: "",
    weightPercent: "",
    topicsText: "",
    completed: false,
  });

  function openItemModal(item = null) {
    if (item) {
      setItemForm({
        id: item.id,
        title: item.title || "",
        category: item.category || "assignment",
        dueDate: item.dueDate || "",
        time: item.time || "",
        weightPercent: item.weightPercent !== null && item.weightPercent !== undefined ? String(item.weightPercent) : "",
        topicsText: (item.topics || []).join(", "),
        completed: Boolean(item.completed),
      });
    } else {
      setItemForm({
        id: "",
        title: "",
        category: "assignment",
        dueDate: "",
        time: "",
        weightPercent: "",
        topicsText: "",
        completed: false,
      });
    }
    setItemModalOpen(true);
  }

  async function saveItemModal() {
    try {
      setBusy("Saving deadline...");
      await patchDashboard({ action: "upsertItem", item: itemForm });
      setItemModalOpen(false);
    } catch (err) {
      setError(err?.message || "Failed to save deadline.");
    } finally {
      setBusy("");
    }
  }

  async function toggleItem(item) {
    try {
      await patchDashboard({
        action: "toggleItem",
        itemId: item.id,
        completed: !item.completed,
      });
    } catch (err) {
      setError(err?.message || "Failed to update task.");
    }
  }

  async function deleteItem(itemId) {
    try {
      await patchDashboard({ action: "deleteItem", itemId });
    } catch (err) {
      setError(err?.message || "Failed to delete task.");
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

  async function handleExportIcs() {
    try {
      setBusy("Generating calendar...");
      const token = await getToken();
      const icsText = await fetchCourseIcs(token, course.id);
      await Share.share({
        title: `${course.number} Deadlines (.ics)`,
        message: icsText,
      });
    } catch (err) {
      setError(err?.message || "Failed to export .ics calendar.");
    } finally {
      setBusy("");
    }
  }

  // ==================== GRADES STATE ====================
  const [localScores, setLocalScores] = useState({});
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [gradeForm, setGradeForm] = useState({ id: "", category: "", weightPercent: "" });

  async function persistScore(gId, val) {
    try {
      await patchDashboard({ action: "updateGradeScores", scores: { [gId]: val } });
    } catch (err) {
      setError(err?.message || "Failed to save score.");
    }
  }

  async function saveGradeCategory() {
    try {
      setBusy("Saving category...");
      await patchDashboard({ action: "upsertGrade", grade: gradeForm });
      setGradeModalOpen(false);
    } catch (err) {
      setError(err?.message || "Failed to save category.");
    } finally {
      setBusy("");
    }
  }

  async function deleteGradeCategory(gradeId) {
    try {
      await patchDashboard({ action: "deleteGrade", gradeId });
    } catch (err) {
      setError(err?.message || "Failed to delete category.");
    }
  }

  // ==================== DOCUMENTS TAB ====================
  const [docStatus, setDocStatus] = useState({ type: "", text: "" });
  const [docBusy, setDocBusy] = useState(false);

  async function handleUploadDocs(replaceDocId = "") {
    if (docBusy) return;
    setDocStatus({ type: "", text: "" });
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        multiple: !replaceDocId,
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;

      for (const a of picked.assets) {
        if (!String(a.name || "").toLowerCase().endsWith(".pdf")) {
          setDocStatus({ type: "error", text: `"${a.name}" is not a .pdf file.` });
          return;
        }
        if (typeof a.size === "number" && a.size > MAX_PDF_MB * 1024 * 1024) {
          setDocStatus({ type: "error", text: `"${a.name}" exceeds ${MAX_PDF_MB} MB.` });
          return;
        }
      }

      setDocBusy(true);
      const token = await getToken();
      const res = await uploadCoursePdfs(token, course.id, picked.assets, replaceDocId);
      if (res?.course) onCourseUpdated(res.course);
      setDocStatus({
        type: "success",
        text: `${replaceDocId ? "Replaced" : "Indexed"} ${res?.uploaded?.length || 0} PDF(s) and updated dashboard.`,
      });
    } catch (err) {
      setDocStatus({ type: "error", text: err?.message || "PDF upload failed." });
    } finally {
      setDocBusy(false);
    }
  }

  async function handleDeleteDoc(docId) {
    Alert.alert("Delete PDF?", "This removes the PDF and its Pinecone embeddings.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setDocBusy(true);
          setDocStatus({ type: "", text: "" });
          try {
            const token = await getToken();
            const res = await deleteCourseDocument(token, course.id, docId);
            if (res?.course) onCourseUpdated(res.course);
            setDocStatus({ type: "success", text: "Document deleted and dashboard updated." });
          } catch (err) {
            setDocStatus({ type: "error", text: err?.message || "Failed to delete document." });
          } finally {
            setDocBusy(false);
          }
        },
      },
    ]);
  }

  // ==================== METRICS ====================
  const stats = useMemo(() => {
    const assignmentsCount = items.filter((i) => i.category !== "exam").length;
    const examsCount = items.filter((i) => i.category === "exam").length;
    const completedCount = items.filter((i) => i.completed).length;
    const upcomingCount = items.filter((i) => {
      if (i.completed || !i.dueDate) return false;
      const d = daysFromToday(i.dueDate);
      return d !== null && d >= 0 && d <= 14;
    }).length;
    const overdueCount = items.filter((i) => {
      if (i.completed || !i.dueDate) return false;
      const d = daysFromToday(i.dueDate);
      return d !== null && d < 0;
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

  const monthBuckets = useMemo(() => {
    const map = new Map();
    for (const it of items) {
      if (!it.dueDate) continue;
      const ym = it.dueDate.slice(0, 7);
      if (!map.has(ym)) {
        map.set(ym, { ym, assignment: 0, quiz: 0, project: 0, exam: 0, total: 0 });
      }
      const b = map.get(ym);
      const cat = CATEGORY_COLORS[it.category] ? it.category : "assignment";
      b[cat] += 1;
      b.total += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [items]);

  const validWeights = useMemo(
    () => gradingWeights.filter((g) => typeof g.weightPercent === "number" && g.weightPercent > 0),
    [gradingWeights]
  );
  const totalWeight = useMemo(
    () => validWeights.reduce((s, g) => s + g.weightPercent, 0),
    [validWeights]
  );

  const gradeStats = useMemo(() => {
    let totalW = 0;
    let enteredW = 0;
    let earned = 0;
    let hasMissing = false;

    for (const g of gradingWeights) {
      const w = typeof g.weightPercent === "number" ? g.weightPercent : null;
      if (w === null || w <= 0) {
        hasMissing = true;
        continue;
      }
      totalW += w;
      const raw = Object.prototype.hasOwnProperty.call(localScores, g.id)
        ? localScores[g.id]
        : g.scoreEntered ?? "";
      if (raw !== "" && !Number.isNaN(Number(raw))) {
        enteredW += w;
        earned += (Number(raw) * w) / 100;
      }
    }

    return {
      totalW: Number(totalW.toFixed(1)),
      enteredW: Number(enteredW.toFixed(1)),
      earned: Number(earned.toFixed(2)),
      avg: enteredW > 0 ? Number(((earned / enteredW) * 100).toFixed(2)) : null,
      hasMissing,
    };
  }, [gradingWeights, localScores]);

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

  const itemsByDate = useMemo(() => {
    const map = new Map();
    for (const it of items) {
      if (!it.dueDate) continue;
      if (!map.has(it.dueDate)) map.set(it.dueDate, []);
      map.get(it.dueDate).push(it);
    }
    return map;
  }, [items]);

  const calYear = calMonthDate.getUTCFullYear();
  const calMonth = calMonthDate.getUTCMonth();
  const calMonthLabel = calMonthDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const firstWeekday = new Date(Date.UTC(calYear, calMonth, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(calYear, calMonth + 1, 0)).getUTCDate();

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {!!error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setError("")}>
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        </View>
      )}
      {!!busy && (
        <View style={styles.busyRow}>
          <ActivityIndicator size="small" color="#006633" />
          <Text style={styles.busyText}>{busy}</Text>
        </View>
      )}

      {/* ==================== OVERVIEW ==================== */}
      {activeTab === "overview" && (
        <View style={styles.sectionGap}>
          {conflicts.length > 0 && (
            <View style={styles.warningBox}>
              <Text style={styles.warningTitle}>Conflicting Dates Detected</Text>
              {conflicts.map((c) => (
                <Text key={c.id} style={styles.warningBody}>
                  • {c.description}
                </Text>
              ))}
            </View>
          )}

          {course.documents?.length === 0 && items.length === 0 && (
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>
                Upload your syllabus PDF in the Documents tab to auto-generate deadlines, charts, calendar, and grade calculator.
              </Text>
            </View>
          )}

          <View style={styles.statsGrid}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Tasks</Text>
              <Text style={[styles.statValue, { color: "#2563EB" }]}>{stats.assignmentsCount}</Text>
              <Text style={styles.statSub}>HW, quizzes, projects</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Exams</Text>
              <Text style={[styles.statValue, { color: "#DC2626" }]}>{stats.examsCount}</Text>
              <Text style={styles.statSub}>Midterms &amp; finals</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Upcoming (14d)</Text>
              <Text style={[styles.statValue, { color: "#D97706" }]}>{stats.upcomingCount}</Text>
              <Text style={styles.statSub}>
                {stats.overdueCount > 0 ? `${stats.overdueCount} overdue` : "On track"}
              </Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Completed</Text>
              <Text style={[styles.statValue, { color: "#15803D" }]}>
                {stats.completedCount}/{stats.total}
              </Text>
              <Text style={styles.statSub}>
                {stats.total > 0
                  ? `${Math.round((stats.completedCount / stats.total) * 100)}% done`
                  : "No tasks"}
              </Text>
            </View>
          </View>

          {/* Grading Weights Chart */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Grading Percentage Weights ({totalWeight}%)</Text>
            {validWeights.length === 0 ? (
              <Text style={styles.muted}>No grading weights extracted yet.</Text>
            ) : (
              <>
                <View style={styles.stackedBar}>
                  {validWeights.map((g, idx) => (
                    <View
                      key={g.id}
                      style={{
                        flex: g.weightPercent,
                        backgroundColor: GRADE_PALETTE[idx % GRADE_PALETTE.length],
                      }}
                    />
                  ))}
                </View>
                <View style={styles.legendList}>
                  {validWeights.map((g, idx) => (
                    <View key={g.id} style={styles.legendRow}>
                      <View style={styles.legendLeft}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: GRADE_PALETTE[idx % GRADE_PALETTE.length] },
                          ]}
                        />
                        <Text style={styles.legendLabel}>{g.category}</Text>
                      </View>
                      <Text style={styles.legendValue}>{g.weightPercent}%</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </View>

          {/* Monthly Workload Bar Chart */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Workload by Month</Text>
            {monthBuckets.length === 0 ? (
              <Text style={styles.muted}>No dated deadlines yet.</Text>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.barsRow}>
                    {monthBuckets.map((m) => {
                      const maxTotal = Math.max(1, ...monthBuckets.map((b) => b.total));
                      const barHeight = Math.max(14, Math.round((m.total / maxTotal) * 84));
                      const label = new Date(`${m.ym}-15T12:00:00Z`).toLocaleDateString("en-US", {
                        month: "short",
                        year: "2-digit",
                        timeZone: "UTC",
                      });
                      return (
                        <View key={m.ym} style={styles.barCol}>
                          <Text style={styles.barCount}>{m.total}</Text>
                          <View style={[styles.barTrack, { height: barHeight }]}>
                            {["assignment", "quiz", "project", "exam"].map((cat) =>
                              m[cat] > 0 ? (
                                <View
                                  key={cat}
                                  style={{
                                    flex: m[cat],
                                    backgroundColor: CATEGORY_COLORS[cat],
                                  }}
                                />
                              ) : null
                            )}
                          </View>
                          <Text style={styles.barLabel}>{label}</Text>
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>
                <View style={styles.catLegendRow}>
                  {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
                    <View key={cat} style={styles.catLegendItem}>
                      <View style={[styles.dot, { backgroundColor: color }]} />
                      <Text style={styles.catLegendText}>{CATEGORY_LABELS[cat]}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </View>

          {/* Upcoming Deadlines */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Upcoming Deadlines</Text>
            {items.filter((i) => !i.completed).length === 0 ? (
              <Text style={styles.muted}>No pending deadlines.</Text>
            ) : (
              items
                .filter((i) => !i.completed)
                .slice(0, 6)
                .map((it) => {
                  const badge = countdownBadge(it);
                  return (
                    <View
                      key={it.id}
                      style={[
                        styles.itemStrip,
                        { borderLeftColor: CATEGORY_COLORS[it.category] || "#3B82F6" },
                      ]}
                    >
                      <View style={styles.itemTop}>
                        <Text style={styles.itemTitle}>{it.title}</Text>
                        <View style={[styles.pill, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.pillText, { color: badge.color }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.itemMeta}>
                        {CATEGORY_LABELS[it.category]} · {it.dueDate || it.dueDateDisplay}
                        {it.time ? ` at ${it.time}` : ""} · {formatSourceTag(it)}
                      </Text>
                    </View>
                  );
                })
            )}
          </View>

          {/* Exam Overview */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Exam Overview</Text>
            {items.filter((i) => i.category === "exam").length === 0 ? (
              <Text style={styles.muted}>No exams extracted yet.</Text>
            ) : (
              items
                .filter((i) => i.category === "exam")
                .map((ex) => (
                  <View
                    key={ex.id}
                    style={[styles.itemStrip, { borderLeftColor: CATEGORY_COLORS.exam }]}
                  >
                    <Text style={styles.itemTitle}>{ex.title}</Text>
                    <Text style={styles.itemMeta}>
                      Date: {ex.dueDate || ex.dueDateDisplay}
                      {ex.time ? ` (${ex.time})` : ""}
                      {ex.weightPercent !== null && ex.weightPercent !== undefined
                        ? ` · ${ex.weightPercent}%`
                        : ""}
                    </Text>
                    {ex.topics?.length > 0 && (
                      <Text style={styles.itemMeta}>Topics: {ex.topics.join(", ")}</Text>
                    )}
                    <Text style={styles.sourceSmall}>Source: {formatSourceTag(ex)}</Text>
                  </View>
                ))
            )}
          </View>

          {/* Course Policies */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Policies &amp; Office Hours</Text>
              <Pressable onPress={openPoliciesModal}>
                <Text style={styles.linkAction}>Edit</Text>
              </Pressable>
            </View>
            {[
              ["Office Hours", info.officeHours],
              ["Attendance Policy", info.attendancePolicy],
              ["Late Submission Policy", info.latePolicy],
            ].map(([label, data]) => (
              <View key={label} style={styles.policyBlock}>
                <Text style={styles.policyLabel}>{label}</Text>
                <Text style={styles.policyValue}>{data?.value || "Not specified"}</Text>
                {!!data?.sourceFilename && (
                  <Text style={styles.sourceSmall}>
                    Source: {data.sourceFilename}
                    {data.pageNumber ? `, Page ${data.pageNumber}` : ""}
                  </Text>
                )}
              </View>
            ))}
          </View>

          {/* Timeline / Weekly Schedule */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Semester Timeline &amp; Weekly Schedule</Text>
            {items.length === 0 && weeklySchedule.length === 0 ? (
              <Text style={styles.muted}>No timeline milestones extracted yet.</Text>
            ) : (
              <View style={{ gap: 8 }}>
                {items.map((it) => (
                  <Text key={`tl-${it.id}`} style={styles.timelineRow}>
                    <Text style={styles.bold}>{it.dueDate || it.dueDateDisplay}</Text> — {it.title} (
                    {CATEGORY_LABELS[it.category]})
                  </Text>
                ))}
                {weeklySchedule.map((w) => (
                  <Text key={w.id} style={styles.timelineRow}>
                    <Text style={styles.bold}>
                      {w.week}
                      {w.dateRange ? ` (${w.dateRange})` : ""}:
                    </Text>{" "}
                    {w.topic}
                  </Text>
                ))}
              </View>
            )}
          </View>
        </View>
      )}

      {/* ==================== CALENDAR ==================== */}
      {activeTab === "calendar" && (
        <View style={styles.sectionGap}>
          <View style={styles.calTopBar}>
            <Pressable
              style={styles.calNavBtn}
              onPress={() => setCalMonthDate(new Date(Date.UTC(calYear, calMonth - 1, 1)))}
            >
              <Text style={styles.calNavText}>←</Text>
            </Pressable>
            <Text style={styles.calMonthTitle}>{calMonthLabel}</Text>
            <Pressable
              style={styles.calNavBtn}
              onPress={() => setCalMonthDate(new Date(Date.UTC(calYear, calMonth + 1, 1)))}
            >
              <Text style={styles.calNavText}>→</Text>
            </Pressable>
          </View>

          <Pressable style={styles.exportBtn} onPress={handleExportIcs}>
            <Text style={styles.exportBtnText}>Export / Share .ICS Calendar</Text>
          </Pressable>

          <View style={styles.calGrid}>
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <Text key={`${d}-${i}`} style={styles.calWeekday}>
                {d}
              </Text>
            ))}
            {Array.from({ length: firstWeekday }).map((_, idx) => (
              <View key={`pad-${idx}`} style={styles.calEmptyCell} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(
                day
              ).padStart(2, "0")}`;
              const dayItems = itemsByDate.get(iso) || [];
              const isSelected = selectedDay === iso;

              return (
                <Pressable
                  key={iso}
                  style={[styles.calCell, isSelected && styles.calCellSelected]}
                  onPress={() => setSelectedDay(iso)}
                >
                  <Text style={styles.calDayNum}>{day}</Text>
                  <View style={styles.calDots}>
                    {dayItems.slice(0, 3).map((it) => (
                      <View
                        key={it.id}
                        style={[
                          styles.calDot,
                          { backgroundColor: CATEGORY_COLORS[it.category] || "#3B82F6" },
                        ]}
                      />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {!!selectedDay && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Deadlines on {selectedDay}</Text>
              {(itemsByDate.get(selectedDay) || []).length === 0 ? (
                <Text style={styles.muted}>No deadlines on this day.</Text>
              ) : (
                (itemsByDate.get(selectedDay) || []).map((it) => (
                  <View key={it.id} style={styles.policyBlock}>
                    <Text style={styles.itemTitle}>
                      [{CATEGORY_LABELS[it.category]}] {it.title}
                    </Text>
                    <Text style={styles.sourceSmall}>Source: {formatSourceTag(it)}</Text>
                  </View>
                ))
              )}
            </View>
          )}
        </View>
      )}

      {/* ==================== ASSIGNMENTS ==================== */}
      {activeTab === "assignments" && (
        <View style={styles.sectionGap}>
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>
                Progress: {stats.completedCount}/{stats.total} completed
              </Text>
              <Pressable style={styles.smallPrimaryBtn} onPress={() => openItemModal(null)}>
                <Text style={styles.smallPrimaryBtnText}>+ Add</Text>
              </Pressable>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${
                      stats.total > 0 ? Math.round((stats.completedCount / stats.total) * 100) : 0
                    }%`,
                  },
                ]}
              />
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {[
                ["all", "All"],
                ["assignment", "Assignments"],
                ["quiz", "Quizzes"],
                ["project", "Projects"],
                ["exam", "Exams"],
              ].map(([val, label]) => (
                <Pressable
                  key={val}
                  style={[styles.filterChip, catFilter === val && styles.filterChipActive]}
                  onPress={() => setCatFilter(val)}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      catFilter === val && styles.filterChipTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {[
                ["all", "All Status"],
                ["upcoming", "Upcoming"],
                ["completed", "Completed"],
                ["overdue", "Overdue"],
                ["missing_date", "Needs Date"],
              ].map(([val, label]) => (
                <Pressable
                  key={val}
                  style={[styles.filterChip, statusFilter === val && styles.filterChipGold]}
                  onPress={() => setStatusFilter(val)}
                >
                  <Text style={styles.filterChipText}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          {filteredItems.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.muted}>No matching tasks.</Text>
            </View>
          ) : (
            filteredItems.map((it) => {
              const badge = countdownBadge(it);
              return (
                <View
                  key={it.id}
                  style={[
                    styles.card,
                    { borderLeftWidth: 4, borderLeftColor: CATEGORY_COLORS[it.category] || "#3B82F6" },
                  ]}
                >
                  <View style={styles.taskRow}>
                    <Pressable style={styles.checkbox} onPress={() => toggleItem(it)}>
                      <Text style={styles.checkboxMark}>{it.completed ? "✓" : ""}</Text>
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <View style={styles.itemTop}>
                        <Text
                          style={[
                            styles.itemTitle,
                            it.completed && { textDecorationLine: "line-through", color: "#64748B" },
                          ]}
                        >
                          {it.title}
                        </Text>
                        <View style={[styles.pill, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.pillText, { color: badge.color }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.itemMeta}>
                        {CATEGORY_LABELS[it.category]} · {it.dueDate || it.dueDateDisplay}
                        {it.weightPercent !== null && it.weightPercent !== undefined
                          ? ` · ${it.weightPercent}%`
                          : ""}
                      </Text>
                      <Text style={styles.sourceSmall}>Source: {formatSourceTag(it)}</Text>
                      <View style={styles.inlineActions}>
                        <Pressable onPress={() => openItemModal(it)}>
                          <Text style={styles.linkAction}>Edit</Text>
                        </Pressable>
                        <Pressable onPress={() => deleteItem(it.id)}>
                          <Text style={styles.deleteAction}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* ==================== GRADES ==================== */}
      {activeTab === "grades" && (
        <View style={styles.sectionGap}>
          <View style={styles.statsGrid}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Current Average</Text>
              <Text style={[styles.statValue, { color: "#15803D" }]}>
                {gradeStats.avg !== null ? `${gradeStats.avg}%` : "—"}
              </Text>
              <Text style={styles.statSub}>Across {gradeStats.enteredW}% weight</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Points Earned</Text>
              <Text style={[styles.statValue, { color: "#D97706" }]}>{gradeStats.earned}</Text>
              <Text style={styles.statSub}>Out of {gradeStats.totalW} pts</Text>
            </View>
          </View>

          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Grading Categories</Text>
            <Pressable
              style={styles.smallPrimaryBtn}
              onPress={() => {
                setGradeForm({ id: "", category: "", weightPercent: "" });
                setGradeModalOpen(true);
              }}
            >
              <Text style={styles.smallPrimaryBtnText}>+ Add Category</Text>
            </Pressable>
          </View>

          {gradingWeights.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.muted}>No grading weights extracted yet.</Text>
            </View>
          ) : (
            gradingWeights.map((g) => {
              const scoreVal = Object.prototype.hasOwnProperty.call(localScores, g.id)
                ? localScores[g.id]
                : g.scoreEntered ?? "";
              return (
                <View key={g.id} style={styles.card}>
                  <View style={styles.cardHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>
                        {g.category} ({g.weightPercent ?? "Not specified"}%)
                      </Text>
                      <Text style={styles.sourceSmall}>Source: {formatSourceTag(g)}</Text>
                    </View>
                    <TextInput
                      style={styles.scoreInput}
                      placeholder="Score %"
                      placeholderTextColor="#94A3B8"
                      keyboardType="decimal-pad"
                      value={String(scoreVal)}
                      onChangeText={(v) => setLocalScores((p) => ({ ...p, [g.id]: v }))}
                      onEndEditing={(e) => persistScore(g.id, e.nativeEvent.text)}
                    />
                  </View>
                  <View style={styles.inlineActions}>
                    <Pressable
                      onPress={() => {
                        setGradeForm({
                          id: g.id,
                          category: g.category,
                          weightPercent: g.weightPercent !== null && g.weightPercent !== undefined ? String(g.weightPercent) : "",
                        });
                        setGradeModalOpen(true);
                      }}
                    >
                      <Text style={styles.linkAction}>Edit</Text>
                    </Pressable>
                    <Pressable onPress={() => deleteGradeCategory(g.id)}>
                      <Text style={styles.deleteAction}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* ==================== DOCUMENTS ==================== */}
      {activeTab === "documents" && (
        <View style={styles.sectionGap}>
          {!!docStatus.text && (
            <View
              style={[
                styles.card,
                docStatus.type === "error"
                  ? { backgroundColor: "#FEF2F2", borderColor: "#FCA5A5" }
                  : { backgroundColor: "#ECFDF5", borderColor: "#6EE7B7" },
              ]}
            >
              <Text style={styles.itemTitle}>{docStatus.text}</Text>
            </View>
          )}

          <Pressable
            style={[styles.uploadBox, docBusy && { opacity: 0.6 }]}
            onPress={() => handleUploadDocs("")}
            disabled={docBusy}
          >
            {docBusy ? (
              <ActivityIndicator size="small" color="#006633" />
            ) : (
              <>
                <Text style={styles.uploadTitle}>+ Upload Syllabus / Course PDFs</Text>
                <Text style={styles.muted}>
                  Extracts text, updates Pinecone, and refreshes Smart Dashboard automatically.
                </Text>
              </>
            )}
          </Pressable>

          {(course.documents || []).length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.muted}>No PDFs uploaded for {course.number} yet.</Text>
            </View>
          ) : (
            course.documents.map((doc) => (
              <View key={doc.id} style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={[styles.itemTitle, { flex: 1 }]} numberOfLines={1}>
                    {doc.filename}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: "#DCFCE7" }]}>
                    <Text style={[styles.pillText, { color: "#15803D" }]}>Ready</Text>
                  </View>
                </View>
                <Text style={styles.itemMeta}>
                  {doc.pageCount} pages · {doc.chunkCount} chunks
                </Text>
                <View style={styles.inlineActions}>
                  <Pressable onPress={() => handleUploadDocs(doc.id)} disabled={docBusy}>
                    <Text style={styles.linkAction}>Replace</Text>
                  </Pressable>
                  <Pressable onPress={() => handleDeleteDoc(doc.id)} disabled={docBusy}>
                    <Text style={styles.deleteAction}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {/* ==================== MODALS ==================== */}
      <Modal visible={itemModalOpen} animationType="slide" onRequestClose={() => setItemModalOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{itemForm.id ? "Edit Deadline" : "Add Deadline"}</Text>
            <Pressable onPress={() => setItemModalOpen(false)}>
              <Text style={styles.modalClose}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <TextInput
              style={styles.modalInput}
              placeholder="Title (e.g., Midterm Exam)"
              value={itemForm.title}
              onChangeText={(v) => setItemForm((p) => ({ ...p, title: v }))}
            />
            <View style={styles.chipRow}>
              {["assignment", "quiz", "project", "exam"].map((cat) => (
                <Pressable
                  key={cat}
                  style={[
                    styles.filterChip,
                    itemForm.category === cat && styles.filterChipActive,
                  ]}
                  onPress={() => setItemForm((p) => ({ ...p, category: cat }))}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      itemForm.category === cat && styles.filterChipTextActive,
                    ]}
                  >
                    {CATEGORY_LABELS[cat]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.modalInput}
              placeholder="Due Date (YYYY-MM-DD, optional)"
              value={itemForm.dueDate}
              onChangeText={(v) => setItemForm((p) => ({ ...p, dueDate: v }))}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Time (e.g., 11:59 PM)"
              value={itemForm.time}
              onChangeText={(v) => setItemForm((p) => ({ ...p, time: v }))}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Weight % (optional)"
              keyboardType="decimal-pad"
              value={itemForm.weightPercent}
              onChangeText={(v) => setItemForm((p) => ({ ...p, weightPercent: v }))}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Topics (comma-separated)"
              value={itemForm.topicsText}
              onChangeText={(v) => setItemForm((p) => ({ ...p, topicsText: v }))}
            />
            <Pressable style={styles.modalSaveBtn} onPress={saveItemModal}>
              <Text style={styles.modalSaveText}>Save Deadline</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal visible={gradeModalOpen} animationType="slide" onRequestClose={() => setGradeModalOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {gradeForm.id ? "Edit Grading Category" : "Add Grading Category"}
            </Text>
            <Pressable onPress={() => setGradeModalOpen(false)}>
              <Text style={styles.modalClose}>Close</Text>
            </Pressable>
          </View>
          <View style={styles.modalBody}>
            <TextInput
              style={styles.modalInput}
              placeholder="Category Name (e.g., Homework)"
              value={gradeForm.category}
              onChangeText={(v) => setGradeForm((p) => ({ ...p, category: v }))}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Weight %"
              keyboardType="decimal-pad"
              value={gradeForm.weightPercent}
              onChangeText={(v) => setGradeForm((p) => ({ ...p, weightPercent: v }))}
            />
            <Pressable style={styles.modalSaveBtn} onPress={saveGradeCategory}>
              <Text style={styles.modalSaveText}>Save Category</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <Modal visible={policyModalOpen} animationType="slide" onRequestClose={() => setPolicyModalOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Edit Policies &amp; Office Hours</Text>
            <Pressable onPress={() => setPolicyModalOpen(false)}>
              <Text style={styles.modalClose}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.policyLabel}>Office Hours</Text>
            <TextInput
              style={styles.modalInput}
              multiline
              value={policyForm.officeHours}
              onChangeText={(v) => setPolicyForm((p) => ({ ...p, officeHours: v }))}
            />
            <Text style={styles.policyLabel}>Attendance Policy</Text>
            <TextInput
              style={styles.modalInput}
              multiline
              value={policyForm.attendancePolicy}
              onChangeText={(v) => setPolicyForm((p) => ({ ...p, attendancePolicy: v }))}
            />
            <Text style={styles.policyLabel}>Late Submission Policy</Text>
            <TextInput
              style={styles.modalInput}
              multiline
              value={policyForm.latePolicy}
              onChangeText={(v) => setPolicyForm((p) => ({ ...p, latePolicy: v }))}
            />
            <Pressable style={styles.modalSaveBtn} onPress={savePolicies}>
              <Text style={styles.modalSaveText}>Save Policies</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 28 },
  sectionGap: { gap: 12 },
  errorBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: { color: "#B91C1C", fontSize: 12, flex: 1 },
  dismissText: { color: "#991B1B", fontWeight: "700", fontSize: 12 },
  busyRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  busyText: { color: "#006633", fontSize: 12, fontWeight: "600" },
  warningBox: {
    backgroundColor: "#FFFBEB",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  warningTitle: { color: "#92400E", fontWeight: "700", fontSize: 13, marginBottom: 4 },
  warningBody: { color: "#78350F", fontSize: 12, lineHeight: 17 },
  infoBox: {
    backgroundColor: "#EFF6FF",
    borderColor: "#93C5FD",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  infoText: { color: "#1E40AF", fontSize: 13, lineHeight: 18 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: {
    width: "48%",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#DCE4DF",
  },
  statLabel: { fontSize: 11, color: "#64748B", fontWeight: "600" },
  statValue: { fontSize: 22, fontWeight: "800", marginVertical: 2 },
  statSub: { fontSize: 11, color: "#64748B" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#DCE4DF",
    gap: 8,
  },
  cardHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  muted: { fontSize: 13, color: "#64748B" },
  stackedBar: { height: 14, borderRadius: 7, overflow: "hidden", flexDirection: "row", gap: 1 },
  legendList: { gap: 6, marginTop: 4 },
  legendRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  legendLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  legendLabel: { fontSize: 13, color: "#0F172A" },
  legendValue: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  barsRow: { flexDirection: "row", alignItems: "flex-end", gap: 14, paddingTop: 10, paddingBottom: 4 },
  barCol: { alignItems: "center", minWidth: 38 },
  barCount: { fontSize: 11, fontWeight: "700", color: "#334155", marginBottom: 4 },
  barTrack: { width: 22, borderRadius: 6, overflow: "hidden", flexDirection: "column-reverse", backgroundColor: "#E2E8F0" },
  barLabel: { fontSize: 11, color: "#64748B", marginTop: 4 },
  catLegendRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 4 },
  catLegendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  catLegendText: { fontSize: 11, color: "#475569" },
  itemStrip: { backgroundColor: "#F8FAFC", borderLeftWidth: 4, borderRadius: 8, padding: 10, gap: 3 },
  itemTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  itemTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A", flex: 1 },
  itemMeta: { fontSize: 12, color: "#475569" },
  sourceSmall: { fontSize: 11, color: "#64748B" },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: "700" },
  policyBlock: { gap: 2, marginTop: 4 },
  policyLabel: { fontSize: 12, fontWeight: "700", color: "#334155" },
  policyValue: { fontSize: 13, color: "#0F172A" },
  timelineRow: { fontSize: 13, color: "#0F172A", lineHeight: 19 },
  bold: { fontWeight: "700" },
  calTopBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  calNavBtn: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 8, paddingHorizontal: 14, paddingVertical: 6 },
  calNavText: { fontSize: 16, fontWeight: "700", color: "#006633" },
  calMonthTitle: { fontSize: 16, fontWeight: "700", color: "#0F172A" },
  exportBtn: { backgroundColor: "#006633", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  exportBtnText: { color: "#FFFFFF", fontWeight: "700", fontSize: 13 },
  calGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  calWeekday: { width: "13.2%", textAlign: "center", fontSize: 11, fontWeight: "700", color: "#64748B", marginBottom: 4 },
  calEmptyCell: { width: "13.2%", height: 48 },
  calCell: {
    width: "13.2%",
    height: 48,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#DCE4DF",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 5,
  },
  calCellSelected: { borderColor: "#006633", borderWidth: 2, backgroundColor: "#F0FDF4" },
  calDayNum: { fontSize: 12, fontWeight: "700", color: "#0F172A" },
  calDots: { flexDirection: "row", gap: 2 },
  calDot: { width: 5, height: 5, borderRadius: 3 },
  smallPrimaryBtn: { backgroundColor: "#006633", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  smallPrimaryBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: "#E2E8F0", overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: "#006633" },
  chipRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  filterChip: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  filterChipActive: { backgroundColor: "#006633", borderColor: "#006633" },
  filterChipGold: { backgroundColor: "#FEF3C7", borderColor: "#F59E0B" },
  filterChipText: { fontSize: 12, fontWeight: "600", color: "#0F172A" },
  filterChipTextActive: { color: "#FFFFFF" },
  taskRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: "#006633", alignItems: "center", justifyContent: "center", marginTop: 2 },
  checkboxMark: { color: "#006633", fontWeight: "800", fontSize: 13 },
  inlineActions: { flexDirection: "row", gap: 16, marginTop: 6 },
  linkAction: { color: "#006633", fontWeight: "700", fontSize: 12 },
  deleteAction: { color: "#DC2626", fontWeight: "700", fontSize: 12 },
  scoreInput: { width: 78, backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, textAlign: "center", fontSize: 14, color: "#0F172A" },
  uploadBox: { backgroundColor: "#FFFFFF", borderWidth: 2, borderStyle: "dashed", borderColor: "#006633", borderRadius: 12, padding: 18, alignItems: "center", gap: 6 },
  uploadTitle: { color: "#006633", fontWeight: "700", fontSize: 14 },
  modalSafe: { flex: 1, backgroundColor: "#EEF3F0" },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#005A2B", padding: 14, borderBottomWidth: 2, borderBottomColor: "#FFCC33" },
  modalTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  modalClose: { color: "#FFCC33", fontWeight: "700", fontSize: 14 },
  modalBody: { padding: 16, gap: 12 },
  modalInput: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: "#0F172A" },
  modalSaveBtn: { backgroundColor: "#006633", borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 6 },
  modalSaveText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
});
