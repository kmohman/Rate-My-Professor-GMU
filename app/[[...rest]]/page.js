'use client';
import { useState, useEffect, useMemo, useRef } from "react";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  CssBaseline,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  Typography,
} from "@mui/material";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { SignIn, useUser, useClerk } from "@clerk/nextjs";
import CourseSidebar from "../../components/CourseSidebar";
import CourseDashboardTabs from "../../components/CourseDashboardTabs";
import ProfessorReviewCard from "../../components/ProfessorReviewCard";
import ProfessorComparisonCard from "../../components/ProfessorComparisonCard";
import ProfessorRecommendationsList from "../../components/ProfessorRecommendationsList";
import { parseApiJson } from "../../lib/httpClient";

const darkTheme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#006633" },
    secondary: { main: "#FFCC33" },
    background: {
      default: "#0b1310",
      paper: "#131f1a",
    },
    text: {
      primary: "#f8fafc",
      secondary: "#cbd5e1",
    },
  },
  typography: {
    button: {
      fontSize: "0.95rem",
      fontWeight: 600,
      textTransform: "none",
    },
  },
});

const INITIAL_PROF_FOLLOWUPS = [
  "Compare Dr. Susan White and Dr. Mark Rogers",
  "I learn best with supportive professors who explain tough concepts clearly",
  "Who are the highest rated CS 330 professors?",
];

const INITIAL_COURSE_FOLLOWUPS = [
  "What assignments are due next week?",
  "Which month has the heaviest workload?",
  "How many exams do I have?",
  "What grade do I need on the final?",
  "What deadlines have I missed?",
];

function createProfessorWelcome() {
  return {
    id: `prof-welcome-${Date.now()}`,
    role: "assistant",
    content:
      "Hi! I'm the **GMU Rate My Professor** assistant. Ask about a professor or course, **compare professors**, or share your **learning preferences** for personalized recommendations.",
    sources: [],
    followUps: INITIAL_PROF_FOLLOWUPS,
    insufficientData: false,
  };
}

function createCourseWelcome(course) {
  if (!course) {
    return {
      id: `course-empty-${Date.now()}`,
      role: "assistant",
      content:
        "Welcome to **Course Assistant**! Add or select a course on the left and upload your syllabus or course PDFs to ask questions about exams, grading, office hours, and policies.",
      sources: [],
      followUps: [],
      insufficientData: false,
    };
  }

  return {
    id: `course-welcome-${course.id}-${Date.now()}`,
    role: "assistant",
    content: `You are chatting with **${course.number} - ${course.name}** (${course.professor}, ${course.semester}, Section ${course.section}). Ask questions based strictly on your uploaded PDFs for this course.`,
    sources: [],
    followUps: INITIAL_COURSE_FOLLOWUPS,
    insufficientData: false,
  };
}

/**
 * Splits markdown content into text/bullet lines and structured markdown tables.
 */
function parseMessageBlocks(content) {
  const lines = String(content || "").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const next = lines[i + 1];
    const isTableStart =
      line.trim().startsWith("|") &&
      next &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(next.trim());

    if (isTableStart) {
      const parseRow = (rowLine) =>
        rowLine
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
    } else {
      blocks.push({ type: "line", text: line });
      i += 1;
    }
  }

  return blocks;
}

function InlineBoldText({ text }) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, idx) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={idx}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

function FormattedWebMessage({ content }) {
  const blocks = parseMessageBlocks(content);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      {blocks.map((block, i) => {
        if (block.type === "table") {
          return (
            <TableContainer
              key={`table-${i}`}
              component={Paper}
              variant="outlined"
              sx={{
                my: 1,
                bgcolor: "#0f172a",
                borderColor: "rgba(255,255,255,0.14)",
                borderRadius: 2,
                overflowX: "auto",
              }}
            >
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ bgcolor: "rgba(0, 102, 51, 0.35)" }}>
                    {block.headers.map((header, hIdx) => (
                      <TableCell
                        key={hIdx}
                        sx={{
                          color: "#FFCC33",
                          fontWeight: 700,
                          fontSize: "0.82rem",
                          borderColor: "rgba(255,255,255,0.12)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {header}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {block.rows.map((row, rIdx) => (
                    <TableRow key={rIdx}>
                      {block.headers.map((_, cIdx) => (
                        <TableCell
                          key={cIdx}
                          sx={{
                            color: "#e2e8f0",
                            fontSize: "0.84rem",
                            borderColor: "rgba(255,255,255,0.08)",
                          }}
                        >
                          <InlineBoldText text={row[cIdx] ?? ""} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          );
        }

        const trimmed = block.text.trim();
        if (!trimmed) return <Box key={`gap-${i}`} sx={{ height: 4 }} />;
        const bullet = trimmed.match(/^([*-])\s+(.*)$/);
        const textLine = bullet ? `• ${bullet[2]}` : block.text;

        return (
          <Typography
            key={`line-${i}`}
            variant="body2"
            sx={{ fontSize: "0.95rem", lineHeight: 1.55, pl: bullet ? 0.5 : 0 }}
          >
            <InlineBoldText text={textLine} />
          </Typography>
        );
      })}
    </Box>
  );
}

export default function Home() {
  const [showLandingPage, setShowLandingPage] = useState(true);
  const [showSignIn, setShowSignIn] = useState(false);
  const [showChatInterface, setShowChatInterface] = useState(false);

  const [mode, setMode] = useState("professor"); // "professor" | "course"
  const [courseTab, setCourseTab] = useState("overview"); // "overview" | "chat" | "calendar" | "assignments" | "grades" | "documents"
  const [professorMessages, setProfessorMessages] = useState([createProfessorWelcome()]);

  const [courses, setCourses] = useState([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [courseConversations, setCourseConversations] = useState({});

  const [expandedSources, setExpandedSources] = useState({});
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef(null);

  const { user } = useUser();
  const { signOut } = useClerk();

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;
  const activeMessages = useMemo(() => {
    if (mode === "professor") return professorMessages;
    if (!selectedCourse) return [createCourseWelcome(null)];
    return courseConversations[selectedCourse.id] || [createCourseWelcome(selectedCourse)];
  }, [mode, professorMessages, selectedCourse, courseConversations]);

  useEffect(() => {
    if (user) {
      setShowSignIn(false);
      setShowLandingPage(true);
      setShowChatInterface(false);
      loadUserCourses();
    } else {
      setCourses([]);
      setSelectedCourseId("");
      setCourseConversations({});
    }
  }, [user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages, mode, selectedCourseId]);

  async function loadUserCourses() {
    setLoadingCourses(true);
    try {
      const res = await fetch("/api/courses");
      if (!res.ok) return;
      const data = await parseApiJson(res);
      const loaded = Array.isArray(data?.courses) ? data.courses : [];
      setCourses(loaded);
      if (loaded.length > 0) {
        setSelectedCourseId((prev) =>
          prev && loaded.some((c) => c.id === prev) ? prev : loaded[0].id
        );
      }
    } finally {
      setLoadingCourses(false);
    }
  }

  const handleStartClick = () => {
    if (user) {
      setShowLandingPage(false);
      setShowSignIn(false);
      setShowChatInterface(true);
    } else {
      setShowSignIn(true);
    }
  };

  const handleSignOut = () => {
    signOut().then(() => {
      setShowChatInterface(false);
      setShowSignIn(true);
    });
  };

  function setMessagesForTarget(targetMode, targetCourseId, updater) {
    if (targetMode === "professor") {
      setProfessorMessages((prev) => updater(prev));
      return;
    }

    setCourseConversations((prev) => {
      const targetCourse = courses.find((c) => c.id === targetCourseId) || null;
      const current = prev[targetCourseId] || [createCourseWelcome(targetCourse)];
      return {
        ...prev,
        [targetCourseId]: updater(current),
      };
    });
  }

  const handleNewChat = () => {
    if (sending) return;
    setExpandedSources({});
    setMessage("");
    if (mode === "professor") {
      setProfessorMessages([createProfessorWelcome()]);
    } else if (selectedCourse) {
      setCourseConversations((prev) => ({
        ...prev,
        [selectedCourse.id]: [createCourseWelcome(selectedCourse)],
      }));
    }
  };

  const toggleSources = (msgId) => {
    setExpandedSources((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleCourseCreated = (course) => {
    setCourses((prev) => [course, ...prev]);
    setSelectedCourseId(course.id);
    setCourseConversations((prev) => ({
      ...prev,
      [course.id]: [createCourseWelcome(course)],
    }));
  };

  const handleCourseUpdated = (updatedCourse) => {
    setCourses((prev) => prev.map((c) => (c.id === updatedCourse.id ? updatedCourse : c)));
  };

  const handleCourseDeleted = (deletedCourseId) => {
    setCourses((prev) => {
      const remaining = prev.filter((c) => c.id !== deletedCourseId);
      setSelectedCourseId((cur) =>
        cur === deletedCourseId ? remaining[0]?.id || "" : cur
      );
      return remaining;
    });
    setCourseConversations((prev) => {
      const copy = { ...prev };
      delete copy[deletedCourseId];
      return copy;
    });
  };

  const sendMessage = async (overrideText) => {
    const text = (typeof overrideText === "string" ? overrideText : message).trim();
    if (!text || sending) return;
    if (mode === "course" && !selectedCourse) return;

    const targetMode = mode;
    const targetCourseId = selectedCourse?.id || "";
    const currentHistory =
      targetMode === "professor"
        ? professorMessages
        : courseConversations[targetCourseId] || [createCourseWelcome(selectedCourse)];

    const userMsg = { id: `user-${Date.now()}`, role: "user", content: text };
    const assistantId = `assistant-${Date.now() + 1}`;
    const nextHistory = [...currentHistory, userMsg];

    setMessagesForTarget(targetMode, targetCourseId, () => [
      ...nextHistory,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        sources: [],
        followUps: [],
        insufficientData: false,
        responseType: "text",
        professorRatings: [],
        professorData: null,
        comparisonData: null,
        recommendationsData: null,
      },
    ]);

    if (typeof overrideText !== "string") {
      setMessage("");
    }
    setSending(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: targetMode,
          courseId: targetMode === "course" ? targetCourseId : undefined,
          messages: nextHistory.map(({ role, content }) => ({ role, content })),
          structured: true,
        }),
      });

      const data = await parseApiJson(res);
      setMessagesForTarget(targetMode, targetCourseId, (msgs) =>
        msgs.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: data?.message || "No response received.",
                sources: Array.isArray(data?.sources) ? data.sources : [],
                followUps: Array.isArray(data?.followUps) ? data.followUps : [],
                insufficientData: Boolean(data?.insufficientData),
                responseType: data?.responseType || "text",
                professorRatings: Array.isArray(data?.professorRatings)
                  ? data.professorRatings
                  : [],
                professorData: data?.professorData || null,
                comparisonData: data?.comparisonData || null,
                recommendationsData: Array.isArray(data?.recommendationsData)
                  ? data.recommendationsData
                  : null,
              }
            : m
        )
      );
    } catch (err) {
      setMessagesForTarget(targetMode, targetCourseId, (msgs) =>
        msgs.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: err?.message || "Something went wrong. Please try again.",
                sources: [],
                followUps: [],
                insufficientData: false,
              }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  if (showSignIn) {
    return (
      <ThemeProvider theme={darkTheme}>
        <CssBaseline />
        <Box sx={{ height: "100vh", display: "flex", flexDirection: "column" }}>
          <AppBar position="static" color="primary" sx={{ borderBottom: "2px solid #FFCC33" }}>
            <Toolbar sx={{ minHeight: "56px", justifyContent: "space-between" }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                GMU Rate My Professor
              </Typography>
              <Button
                color="inherit"
                onClick={() => {
                  setShowSignIn(false);
                  setShowLandingPage(true);
                }}
              >
                Back to Welcome
              </Button>
            </Toolbar>
          </AppBar>

          <Box
            sx={{
              flexGrow: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              px: 2,
            }}
          >
            {user ? (
              <>
                <Typography variant="h5" sx={{ mb: 2, textAlign: "center" }}>
                  You are already signed in. Click Start to continue.
                </Typography>
                <Button variant="contained" color="primary" onClick={handleStartClick}>
                  Start
                </Button>
              </>
            ) : (
              <>
                <Typography variant="h4" sx={{ mb: 2 }}>
                  Sign In
                </Typography>
                <Box sx={{ width: "100%", maxWidth: "400px", mx: "auto" }}>
                  <SignIn />
                </Box>
              </>
            )}
          </Box>
        </Box>
      </ThemeProvider>
    );
  }

  if (showLandingPage) {
    return (
      <ThemeProvider theme={darkTheme}>
        <CssBaseline />
        <Box
          width="100vw"
          height="100vh"
          display="flex"
          flexDirection="column"
          justifyContent="center"
          alignItems="center"
          bgcolor="background.default"
          color="text.primary"
          px={2}
          sx={{
            backgroundImage: 'url("/gmu2.png")',
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          <Paper
            elevation={4}
            sx={{
              p: 4,
              bgcolor: "rgba(19, 31, 26, 0.94)",
              borderRadius: 3,
              border: "1px solid rgba(255, 204, 51, 0.28)",
              textAlign: "center",
              maxWidth: "450px",
              width: "100%",
            }}
          >
            <Typography variant="h4" fontWeight={700} gutterBottom>
              GMU Rate My Professor
            </Typography>
            <Typography variant="body2" color="text.secondary" gutterBottom>
              Compare GMU professors and ratings, or switch to Course Assistant to upload your syllabi PDFs and get instant answers with page citations.
            </Typography>
            <Stack spacing={2} marginTop={3}>
              <Button variant="contained" color="primary" onClick={handleStartClick} sx={{ py: 1.25 }}>
                Start Chatting
              </Button>
              {!user && (
                <Button
                  variant="outlined"
                  color="secondary"
                  onClick={() => {
                    setShowLandingPage(false);
                    setShowSignIn(true);
                  }}
                  sx={{ py: 1.25 }}
                >
                  Sign In
                </Button>
              )}
            </Stack>
          </Paper>
        </Box>
      </ThemeProvider>
    );
  }

  if (showChatInterface) {
    const latestAssistantId = [...activeMessages]
      .reverse()
      .find((m) => m.role === "assistant")?.id;
    const chatDisabled = mode === "course" && !selectedCourse;

    return (
      <ThemeProvider theme={darkTheme}>
        <CssBaseline />
        <Box
          width="100vw"
          height="100vh"
          display="flex"
          flexDirection="column"
          bgcolor="background.default"
          color="text.primary"
        >
          <AppBar position="static" color="primary" sx={{ borderBottom: "2px solid #FFCC33" }}>
            <Toolbar
              sx={{
                minHeight: "62px",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 1,
                py: 0.75,
              }}
            >
              <Typography
                variant="h6"
                sx={{
                  fontSize: { xs: "1rem", sm: "1.18rem" },
                  fontWeight: 700,
                }}
              >
                GMU Assistant {user?.firstName ? `· ${user.firstName}` : ""}
              </Typography>

              <ToggleButtonGroup
                value={mode}
                exclusive
                size="small"
                disabled={sending}
                onChange={(_e, nextMode) => {
                  if (nextMode) setMode(nextMode);
                }}
                sx={{
                  bgcolor: "rgba(0,0,0,0.22)",
                  borderRadius: 2,
                  "& .MuiToggleButton-root": {
                    color: "#e2e8f0",
                    borderColor: "rgba(255,255,255,0.2)",
                    px: 1.5,
                    py: 0.5,
                    fontSize: "0.82rem",
                  },
                  "& .Mui-selected": {
                    bgcolor: "#FFCC33 !important",
                    color: "#0b1310 !important",
                    fontWeight: 700,
                  },
                }}
              >
                <ToggleButton value="professor">Professor Assistant</ToggleButton>
                <ToggleButton value="course">Course Assistant</ToggleButton>
              </ToggleButtonGroup>

              <Stack direction="row" spacing={0.5}>
                <Button color="inherit" onClick={handleNewChat} disabled={sending || chatDisabled}>
                  New Chat
                </Button>
                <Button color="inherit" onClick={() => setShowLandingPage(true)}>
                  Home
                </Button>
                <Button color="inherit" onClick={handleSignOut}>
                  Sign Out
                </Button>
              </Stack>
            </Toolbar>
          </AppBar>

          <Box
            sx={{
              p: { xs: 1.25, sm: 2 },
              flexGrow: 1,
              display: "flex",
              flexDirection: { xs: "column", md: "row" },
              justifyContent: "center",
              gap: 2,
              overflow: "hidden",
              maxWidth: "1260px",
              width: "100%",
              mx: "auto",
            }}
          >
            {mode === "course" && (
              <CourseSidebar
                courses={courses}
                selectedCourseId={selectedCourseId}
                loadingCourses={loadingCourses}
                onSelectCourse={(id) => setSelectedCourseId(id)}
                onCourseCreated={handleCourseCreated}
                onCourseUpdated={handleCourseUpdated}
                onCourseDeleted={handleCourseDeleted}
              />
            )}

            <Paper
              elevation={4}
              sx={{
                flex: 1,
                width: "100%",
                maxWidth: mode === "professor" ? "840px" : "none",
                height: "100%",
                p: { xs: 1.5, sm: 2.5 },
                bgcolor: "background.paper",
                borderRadius: 3,
                border: "1px solid rgba(255, 255, 255, 0.08)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              {mode === "course" && selectedCourse && (
                <>
                  <Box
                    sx={{
                      mb: 1,
                      pb: 1,
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 1,
                    }}
                  >
                    <Box>
                      <Typography variant="subtitle1" fontWeight={700} color="#FFCC33">
                        {selectedCourse.number}: {selectedCourse.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {selectedCourse.professor} · {selectedCourse.semester} · Sec{" "}
                        {selectedCourse.section}
                      </Typography>
                    </Box>
                    <Chip
                      label={`${selectedCourse.documents?.length || 0} PDF${
                        (selectedCourse.documents?.length || 0) === 1 ? "" : "s"
                      } indexed`}
                      size="small"
                      color="primary"
                    />
                  </Box>

                  <Tabs
                    value={courseTab}
                    onChange={(_e, next) => setCourseTab(next)}
                    variant="scrollable"
                    scrollButtons="auto"
                    textColor="secondary"
                    indicatorColor="secondary"
                    sx={{
                      minHeight: 38,
                      mb: 1.5,
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                      "& .MuiTab-root": {
                        minHeight: 38,
                        py: 0.5,
                        fontSize: "0.85rem",
                        fontWeight: 600,
                        textTransform: "none",
                      },
                    }}
                  >
                    <Tab value="overview" label="Overview" />
                    <Tab value="chat" label="Chat" />
                    <Tab value="calendar" label="Calendar" />
                    <Tab value="assignments" label="Assignments" />
                    <Tab value="grades" label="Grades" />
                    <Tab value="documents" label="Documents" />
                  </Tabs>
                </>
              )}

              {mode === "course" && selectedCourse && courseTab !== "chat" ? (
                <CourseDashboardTabs
                  activeTab={courseTab}
                  course={selectedCourse}
                  onCourseUpdated={handleCourseUpdated}
                />
              ) : (
                <>
                  <Stack
                    direction="column"
                    spacing={2}
                    flexGrow={1}
                    overflow="auto"
                    sx={{ pr: 0.5, pb: 1 }}
                  >
                {activeMessages.map((msg) => {
                  const isAssistant = msg.role === "assistant";
                  const sourcesOpen = Boolean(expandedSources[msg.id]);
                  const showFollowUps =
                    isAssistant &&
                    msg.id === latestAssistantId &&
                    !sending &&
                    Array.isArray(msg.followUps) &&
                    msg.followUps.length > 0;

                  return (
                    <Box key={msg.id} sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                      <Box display="flex" justifyContent={isAssistant ? "flex-start" : "flex-end"}>
                        <Box
                          sx={{
                            maxWidth:
                              isAssistant && msg.responseType && msg.responseType !== "text"
                                ? { xs: "98%", sm: "94%" }
                                : { xs: "92%", sm: "84%" },
                            width:
                              isAssistant && msg.responseType && msg.responseType !== "text"
                                ? "100%"
                                : "auto",
                            bgcolor: isAssistant ? "#1e293b" : "#006633",
                            color: "#f8fafc",
                            border: isAssistant ? "1px solid rgba(255,255,255,0.08)" : "none",
                            borderRadius: isAssistant ? "16px 16px 16px 4px" : "16px 16px 4px 16px",
                            px: 2.25,
                            py: 1.5,
                          }}
                        >
                          {isAssistant && msg.insufficientData && (
                            <Alert
                              severity="warning"
                              variant="outlined"
                              sx={{
                                mb: 1.25,
                                py: 0.25,
                                fontSize: "0.8rem",
                                color: "#FDE68A",
                                borderColor: "rgba(251, 191, 36, 0.4)",
                              }}
                            >
                              {mode === "course"
                                ? "Requested detail was not found in this course's uploaded PDFs."
                                : "Limited dataset coverage — response uses only verified records."}
                            </Alert>
                          )}

                          {isAssistant && !msg.content ? (
                            <Stack direction="row" spacing={1} alignItems="center">
                              <CircularProgress size={16} color="secondary" />
                              <Typography variant="body2" color="text.secondary">
                                {mode === "course"
                                  ? "Searching your course PDFs..."
                                  : "Searching Pinecone professor records..."}
                              </Typography>
                            </Stack>
                          ) : (
                            <>
                              <FormattedWebMessage content={msg.content} />
                              {isAssistant &&
                                (!msg.responseType || msg.responseType === "text") &&
                                Array.isArray(msg.professorRatings) &&
                                msg.professorRatings.length > 0 && (
                                  <Box
                                    sx={{
                                      mt: 1.5,
                                      p: 1.4,
                                      borderRadius: 2.5,
                                      bgcolor: "#0f172a",
                                      border: "1px solid rgba(255, 204, 51, 0.25)",
                                    }}
                                  >
                                    <Typography
                                      variant="caption"
                                      fontWeight={700}
                                      color="#FFCC33"
                                      display="block"
                                      mb={0.75}
                                      sx={{ letterSpacing: "0.04em" }}
                                    >
                                      OVERALL PROFESSOR AVERAGE RATINGS (SEPARATE FROM STUDENT REVIEWS)
                                    </Typography>
                                    <Stack direction="row" flexWrap="wrap" gap={1}>
                                      {msg.professorRatings.map((pr) => (
                                        <Chip
                                          key={pr.professorId || pr.professorName}
                                          size="small"
                                          label={`${pr.professorName} (${pr.courseNumber}): ★ ${Number(
                                            pr.averageRating || 0
                                          )
                                            .toFixed(2)
                                            .replace(/\.00$/, ".0")} / 5 (${pr.totalReviews} reviews)`}
                                          sx={{
                                            bgcolor: "rgba(0, 102, 51, 0.26)",
                                            color: "#f8fafc",
                                            border: "1px solid rgba(255, 204, 51, 0.35)",
                                            fontWeight: 600,
                                          }}
                                        />
                                      ))}
                                    </Stack>
                                  </Box>
                                )}
                              {isAssistant && msg.responseType === "professor" && msg.professorData && (
                                <ProfessorReviewCard professorData={msg.professorData} />
                              )}
                              {isAssistant &&
                                msg.responseType === "professor_comparison" &&
                                msg.comparisonData && (
                                  <ProfessorComparisonCard comparisonData={msg.comparisonData} />
                                )}
                              {isAssistant &&
                                msg.responseType === "professor_recommendations" &&
                                Array.isArray(msg.recommendationsData) && (
                                  <ProfessorRecommendationsList
                                    recommendations={msg.recommendationsData}
                                  />
                                )}
                            </>
                          )}

                          {isAssistant && Array.isArray(msg.sources) && msg.sources.length > 0 && (
                            <Box sx={{ mt: 1.25, pt: 1, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                              <Button
                                size="small"
                                color="secondary"
                                onClick={() => toggleSources(msg.id)}
                                sx={{ px: 0.75, py: 0.25, fontSize: "0.8rem" }}
                              >
                                {sourcesOpen
                                  ? `Hide Sources (${msg.sources.length})`
                                  : `View Sources (${msg.sources.length})`}
                              </Button>

                              <Collapse in={sourcesOpen}>
                                <Stack spacing={1} mt={1}>
                                  {msg.sources.map((src) => {
                                    const isCourseSrc = Boolean(src.filename || src.pageNumber);
                                    return (
                                      <Box
                                        key={src.id}
                                        sx={{
                                          p: 1.25,
                                          borderRadius: 2,
                                          bgcolor: "#0f172a",
                                          border: "1px solid rgba(255,255,255,0.1)",
                                        }}
                                      >
                                        {isCourseSrc ? (
                                          <>
                                            <Stack
                                              direction="row"
                                              justifyContent="space-between"
                                              alignItems="center"
                                              gap={1}
                                            >
                                              <Typography variant="subtitle2" fontWeight={700} color="#f8fafc">
                                                {src.filename}
                                              </Typography>
                                              <Typography variant="caption" color="#FFCC33" fontWeight={700}>
                                                Page {src.pageNumber ?? "?"}
                                              </Typography>
                                            </Stack>
                                            <Typography variant="caption" color="#94a3b8" display="block">
                                              {src.courseNumber} · {src.semester} · Sec {src.section}
                                            </Typography>
                                            {!!src.text && (
                                              <Typography
                                                variant="body2"
                                                color="#cbd5e1"
                                                sx={{ mt: 0.5, fontSize: "0.82rem", whiteSpace: "pre-wrap" }}
                                              >
                                                {src.text}
                                              </Typography>
                                            )}
                                          </>
                                        ) : (
                                          <>
                                            <Stack
                                              direction="row"
                                              justifyContent="space-between"
                                              alignItems="center"
                                              gap={1}
                                            >
                                              <Typography variant="subtitle2" fontWeight={700} color="#f8fafc">
                                                {src.professor}
                                              </Typography>
                                              <Typography variant="caption" color="#FFCC33" fontWeight={700}>
                                                Student Review ★ {src.stars ?? "N/A"}
                                              </Typography>
                                            </Stack>
                                            <Typography variant="caption" color="#94a3b8" display="block">
                                              {src.subject}
                                            </Typography>
                                            {!!src.review && (
                                              <Typography variant="body2" color="#cbd5e1" sx={{ mt: 0.5, fontSize: "0.83rem" }}>
                                                &ldquo;{src.review}&rdquo;
                                              </Typography>
                                            )}
                                          </>
                                        )}
                                      </Box>
                                    );
                                  })}
                                </Stack>
                              </Collapse>
                            </Box>
                          )}
                        </Box>
                      </Box>

                      {showFollowUps && (
                        <Stack direction="row" flexWrap="wrap" gap={1} pl={0.5} pt={0.25}>
                          {msg.followUps.map((q) => (
                            <Chip
                              key={q}
                              label={q}
                              onClick={() => sendMessage(q)}
                              clickable
                              variant="outlined"
                              sx={{
                                height: "auto",
                                py: 0.5,
                                "& .MuiChip-label": { whiteSpace: "normal" },
                                borderColor: "rgba(255, 204, 51, 0.45)",
                                color: "#FFCC33",
                                "&:hover": { bgcolor: "rgba(255, 204, 51, 0.1)" },
                              }}
                            />
                          ))}
                        </Stack>
                      )}
                    </Box>
                  );
                })}
                <div ref={messagesEndRef} />
              </Stack>

              <Stack direction="row" spacing={1.5} mt={2} alignItems="center">
                <TextField
                  placeholder={
                    chatDisabled
                      ? "Add and select a course on the left first..."
                      : mode === "course"
                      ? `Ask about ${selectedCourse?.number || "your course"} PDFs (Enter to send)...`
                      : "Ask about a professor, compare two professors, or share how you learn (Enter to send)..."
                  }
                  fullWidth
                  value={message}
                  disabled={sending || chatDisabled}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  variant="outlined"
                  size="medium"
                  sx={{
                    "& .MuiOutlinedInput-root": {
                      bgcolor: "#0f172a",
                      borderRadius: 3,
                    },
                  }}
                />
                  <Button
                    variant="contained"
                    onClick={() => sendMessage()}
                    disabled={!message.trim() || sending || chatDisabled}
                    color="primary"
                    sx={{ height: "52px", px: 3, borderRadius: 3 }}
                  >
                    {sending ? "Sending..." : "Send"}
                  </Button>
                </Stack>
                </>
              )}
            </Paper>
          </Box>
        </Box>
      </ThemeProvider>
    );
  }

  return null;
}
