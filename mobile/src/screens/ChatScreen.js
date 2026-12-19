import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth, useUser } from "@clerk/clerk-expo";
import { SafeAreaView } from "react-native-safe-area-context";
import CourseManagerModal from "../components/CourseManagerModal";
import MobileCourseDashboard from "../components/MobileCourseDashboard";
import {
  MobileProfessorComparisonCard,
  MobileProfessorRecommendationsList,
  MobileProfessorReviewCard,
} from "../components/ProfessorCards";
import { fetchCourses, sendChatMessage } from "../services/chatApi";

const COURSE_TABS = [
  { key: "overview", label: "Overview" },
  { key: "chat", label: "Chat" },
  { key: "calendar", label: "Calendar" },
  { key: "assignments", label: "Assignments" },
  { key: "grades", label: "Grades" },
  { key: "documents", label: "Documents" },
];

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
];

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function createProfessorWelcome() {
  return {
    id: `prof-welcome-${Date.now()}`,
    role: "assistant",
    content:
      "Hi! I'm your **GMU Rate My Professor** assistant. Ask about a professor or course, **compare professors**, or share your **learning preferences** for personalized recommendations.",
    timestamp: formatTime(new Date()),
    sources: [],
    followUps: INITIAL_PROF_FOLLOWUPS,
    insufficientData: false,
  };
}

function createCourseWelcome(course) {
  const now = formatTime(new Date());
  if (!course) {
    return {
      id: `course-empty-${Date.now()}`,
      role: "assistant",
      content:
        "Welcome to **Course Assistant**! Tap **Manage** above to add a course and upload your syllabus PDFs.",
      timestamp: now,
      sources: [],
      followUps: [],
      insufficientData: false,
      responseType: "text",
      professorRatings: [],
      professorData: null,
      comparisonData: null,
      recommendationsData: null,
    };
  }

  return {
    id: `course-welcome-${course.id}-${Date.now()}`,
    role: "assistant",
    content: `You are chatting with **${course.number} - ${course.name}** (${course.professor}, ${course.semester}, Sec ${course.section}). Ask questions based strictly on your uploaded PDFs.`,
    timestamp: now,
    sources: [],
    followUps: INITIAL_COURSE_FOLLOWUPS,
    insufficientData: false,
  };
}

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

function InlineBoldText({ text, style }) {
  const segments = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={style}>
      {segments.map((part, idx) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <Text key={idx} style={styles.boldText}>
            {part.slice(2, -2)}
          </Text>
        ) : (
          <Text key={idx}>{part}</Text>
        )
      )}
    </Text>
  );
}

function FormattedMessageText({ text, isUser }) {
  const blocks = parseMessageBlocks(text);
  const baseStyle = [styles.bubbleText, isUser ? styles.userText : styles.assistantText];

  return (
    <View style={styles.formattedWrap}>
      {blocks.map((block, idx) => {
        if (block.type === "table") {
          return (
            <ScrollView
              key={`table-${idx}`}
              horizontal
              showsHorizontalScrollIndicator
              style={styles.tableScroll}
            >
              <View style={styles.table}>
                <View style={[styles.tableRow, styles.tableHeaderRow]}>
                  {block.headers.map((header, hIdx) => (
                    <View key={hIdx} style={styles.tableCell}>
                      <Text style={styles.tableHeaderText}>{header}</Text>
                    </View>
                  ))}
                </View>
                {block.rows.map((row, rIdx) => (
                  <View key={rIdx} style={styles.tableRow}>
                    {block.headers.map((_, cIdx) => (
                      <View key={cIdx} style={styles.tableCell}>
                        <InlineBoldText text={row[cIdx] ?? ""} style={styles.tableCellText} />
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        }

        const trimmed = block.text.trim();
        if (!trimmed) {
          return <View key={`gap-${idx}`} style={styles.paragraphGap} />;
        }

        const bulletMatch = trimmed.match(/^([*-])\s+(.*)$/);
        const displayLine = bulletMatch ? `•  ${bulletMatch[2]}` : block.text;

        return (
          <InlineBoldText
            key={`line-${idx}`}
            text={displayLine}
            style={[...baseStyle, bulletMatch && styles.bulletLine]}
          />
        );
      })}
    </View>
  );
}

export default function ChatScreen() {
  const { getToken, signOut } = useAuth();
  const { user } = useUser();

  const [mode, setMode] = useState("professor"); // "professor" | "course"
  const [courseTab, setCourseTab] = useState("overview"); // "overview" | "chat" | "calendar" | "assignments" | "grades" | "documents"
  const [professorMessages, setProfessorMessages] = useState([createProfessorWelcome()]);

  const [courses, setCourses] = useState([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [courseConversations, setCourseConversations] = useState({});
  const [courseModalOpen, setCourseModalOpen] = useState(false);

  const [expandedSources, setExpandedSources] = useState({});
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef(null);
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;
  const activeMessages = useMemo(() => {
    if (mode === "professor") return professorMessages;
    if (!selectedCourse) return [createCourseWelcome(null)];
    return courseConversations[selectedCourse.id] || [createCourseWelcome(selectedCourse)];
  }, [mode, professorMessages, selectedCourse, courseConversations]);

  const refreshCourses = useCallback(async () => {
    setLoadingCourses(true);
    try {
      const token = await getTokenRef.current();
      const loaded = await fetchCourses(token);
      setCourses(loaded);
      if (loaded.length > 0) {
        setSelectedCourseId((prev) =>
          prev && loaded.some((c) => c.id === prev) ? prev : loaded[0].id
        );
      } else {
        setSelectedCourseId("");
      }
    } catch (err) {
      setError(err?.message || "Failed to load courses from server.");
    } finally {
      setLoadingCourses(false);
    }
  }, []);

  useEffect(() => {
    refreshCourses();
  }, [refreshCourses]);

  function toggleSources(msgId) {
    setExpandedSources((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  }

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

  async function handleSend(overrideText) {
    const text = (typeof overrideText === "string" ? overrideText : input).trim();
    if (!text || sending) return;
    if (mode === "course" && !selectedCourse) {
      setCourseModalOpen(true);
      return;
    }

    setError("");
    if (typeof overrideText !== "string") {
      setInput("");
    }

    const targetMode = mode;
    const targetCourseId = selectedCourse?.id || "";
    const currentHistory =
      targetMode === "professor"
        ? professorMessages
        : courseConversations[targetCourseId] || [createCourseWelcome(selectedCourse)];

    const now = formatTime(new Date());
    const userMsg = { id: `user-${Date.now()}`, role: "user", content: text, timestamp: now };
    const assistantId = `assistant-${Date.now() + 1}`;
    const placeholderAssistant = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: now,
      sources: [],
      followUps: [],
      insufficientData: false,
      responseType: "text",
      professorRatings: [],
      professorData: null,
      comparisonData: null,
      recommendationsData: null,
    };

    const historyForApi = [...currentHistory, userMsg];
    setMessagesForTarget(targetMode, targetCourseId, () => [
      ...historyForApi,
      placeholderAssistant,
    ]);
    setSending(true);

    try {
      const token = await getToken();
      const result = await sendChatMessage({
        mode: targetMode,
        courseId: targetMode === "course" ? targetCourseId : undefined,
        messages: historyForApi,
        token,
      });

      setMessagesForTarget(targetMode, targetCourseId, (msgs) =>
        msgs.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: result.message,
                sources: result.sources,
                followUps: result.followUps,
                insufficientData: result.insufficientData,
                responseType: result.responseType || "text",
                professorRatings: Array.isArray(result.professorRatings)
                  ? result.professorRatings
                  : [],
                professorData: result.professorData || null,
                comparisonData: result.comparisonData || null,
                recommendationsData: result.recommendationsData || null,
              }
            : m
        )
      );
    } catch (err) {
      setError(err?.message || "Failed to reach the server.");
      setMessagesForTarget(targetMode, targetCourseId, (msgs) =>
        msgs.filter((m) => m.id !== assistantId)
      );
    } finally {
      setSending(false);
    }
  }

  function handleResetChat() {
    if (sending) return;
    setError("");
    setExpandedSources({});
    if (mode === "professor") {
      setProfessorMessages([createProfessorWelcome()]);
    } else if (selectedCourse) {
      setCourseConversations((prev) => ({
        ...prev,
        [selectedCourse.id]: [createCourseWelcome(selectedCourse)],
      }));
    }
  }

  function handleCourseCreated(course) {
    setCourses((prev) => [course, ...prev]);
    setSelectedCourseId(course.id);
    setCourseConversations((prev) => ({
      ...prev,
      [course.id]: [createCourseWelcome(course)],
    }));
  }

  function handleCourseUpdated(updated) {
    setCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  }

  function handleCourseDeleted(deletedId) {
    setCourses((prev) => {
      const remaining = prev.filter((c) => c.id !== deletedId);
      setSelectedCourseId((cur) => (cur === deletedId ? remaining[0]?.id || "" : cur));
      return remaining;
    });
    setCourseConversations((prev) => {
      const copy = { ...prev };
      delete copy[deletedId];
      return copy;
    });
  }

  function handleKeyPress(e) {
    if (Platform.OS === "web" && e.nativeEvent?.key === "Enter" && !e.nativeEvent?.shiftKey) {
      e.preventDefault?.();
      handleSend();
    }
  }

  const latestAssistantId = [...activeMessages]
    .reverse()
    .find((m) => m.role === "assistant")?.id;
  const chatDisabled = mode === "course" && !selectedCourse;

  function renderMessage({ item }) {
    const isUser = item.role === "user";
    const sourcesOpen = Boolean(expandedSources[item.id]);
    const showFollowUps =
      !isUser &&
      item.id === latestAssistantId &&
      !sending &&
      Array.isArray(item.followUps) &&
      item.followUps.length > 0;

    return (
      <View style={styles.messageGroup}>
        <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
          {!isUser && (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>GMU</Text>
            </View>
          )}

          <View style={styles.bubbleColumn}>
            {!isUser && (
              <Text style={styles.senderLabel}>
                {mode === "course" ? "Course Assistant" : "Mason Advisor"}
              </Text>
            )}
            <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
              {!isUser && item.insufficientData && (
                <View style={styles.insufficientBadge}>
                  <Text style={styles.insufficientBadgeText}>
                    {mode === "course"
                      ? "Not found in uploaded course PDFs"
                      : "Limited dataset coverage — verified records only"}
                  </Text>
                </View>
              )}

              {!isUser && !item.content ? (
                <View style={styles.thinkingRow}>
                  <ActivityIndicator size="small" color="#006633" />
                  <Text style={styles.thinkingText}>
                    {mode === "course"
                      ? "Searching your course PDFs..."
                      : "Searching Pinecone records..."}
                  </Text>
                </View>
              ) : (
                <>
                  <FormattedMessageText text={item.content} isUser={isUser} />
                  {!isUser &&
                    (!item.responseType || item.responseType === "text") &&
                    Array.isArray(item.professorRatings) &&
                    item.professorRatings.length > 0 && (
                      <View style={styles.avgRatingsBox}>
                        <Text style={styles.avgRatingsTitle}>
                          OVERALL AVERAGE RATINGS (APART FROM STUDENT REVIEWS)
                        </Text>
                        {item.professorRatings.map((pr) => (
                          <Text
                            key={pr.professorId || pr.professorName}
                            style={styles.avgRatingsItem}
                          >
                            • {pr.professorName} ({pr.courseNumber}): ★{" "}
                            {Number(pr.averageRating || 0).toFixed(2).replace(/\.00$/, ".0")} / 5 (
                            {pr.totalReviews} reviews)
                          </Text>
                        ))}
                      </View>
                    )}
                  {!isUser && item.responseType === "professor" && item.professorData && (
                    <MobileProfessorReviewCard professorData={item.professorData} />
                  )}
                  {!isUser &&
                    item.responseType === "professor_comparison" &&
                    item.comparisonData && (
                      <MobileProfessorComparisonCard comparisonData={item.comparisonData} />
                    )}
                  {!isUser &&
                    item.responseType === "professor_recommendations" &&
                    Array.isArray(item.recommendationsData) && (
                      <MobileProfessorRecommendationsList
                        recommendations={item.recommendationsData}
                      />
                    )}
                </>
              )}

              {!isUser && Array.isArray(item.sources) && item.sources.length > 0 && (
                <View style={styles.sourcesWrap}>
                  <Pressable
                    style={styles.sourcesToggle}
                    onPress={() => toggleSources(item.id)}
                  >
                    <Text style={styles.sourcesToggleText}>
                      {sourcesOpen
                        ? `Hide Sources (${item.sources.length}) ▲`
                        : `View Sources (${item.sources.length}) ▼`}
                    </Text>
                  </Pressable>

                  {sourcesOpen && (
                    <View style={styles.sourcesList}>
                      {item.sources.map((src) => {
                        const isCourseSrc = Boolean(src.filename || src.pageNumber);
                        return (
                          <View key={src.id} style={styles.sourceCard}>
                            {isCourseSrc ? (
                              <>
                                <View style={styles.sourceHeader}>
                                  <Text style={styles.sourceProfessor}>{src.filename}</Text>
                                  <Text style={styles.sourceStars}>
                                    Page {src.pageNumber ?? "?"}
                                  </Text>
                                </View>
                                <Text style={styles.sourceSubject}>
                                  {src.courseNumber} · {src.semester} · Sec {src.section}
                                </Text>
                                {!!src.text && (
                                  <Text style={styles.sourceReview}>{src.text}</Text>
                                )}
                              </>
                            ) : (
                              <>
                                <View style={styles.sourceHeader}>
                                  <Text style={styles.sourceProfessor}>{src.professor}</Text>
                                  <Text style={styles.sourceStars}>
                                    Student ★ {src.stars ?? "N/A"}
                                  </Text>
                                </View>
                                <Text style={styles.sourceSubject}>{src.subject}</Text>
                                {!!src.review && (
                                  <Text style={styles.sourceReview}>&ldquo;{src.review}&rdquo;</Text>
                                )}
                              </>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}
            </View>
            {!!item.timestamp && (
              <Text style={[styles.timestamp, isUser && styles.userTimestamp]}>
                {item.timestamp}
              </Text>
            )}
          </View>
        </View>

        {showFollowUps && (
          <View style={styles.followUpsWrap}>
            <Text style={styles.followUpsLabel}>FOLLOW-UP QUESTIONS</Text>
            {item.followUps.map((q) => (
              <Pressable
                key={q}
                style={({ pressed }) => [
                  styles.followUpChip,
                  pressed && styles.followUpChipPressed,
                ]}
                onPress={() => handleSend(q)}
              >
                <Text style={styles.followUpText}>{q}</Text>
                <Text style={styles.followUpArrow}>→</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>M</Text>
          </View>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle}>GMU Assistant</Text>
            <View style={styles.statusRow}>
              <View style={styles.onlineDot} />
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {user?.primaryEmailAddress?.emailAddress || "Signed in"}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.headerActions}>
          {activeMessages.length > 1 && (
            <Pressable
              style={[styles.headerButton, sending && styles.headerButtonDisabled]}
              onPress={handleResetChat}
              disabled={sending}
            >
              <Text style={styles.headerButtonText}>New</Text>
            </Pressable>
          )}
          <Pressable style={styles.headerButton} onPress={() => signOut()}>
            <Text style={styles.headerButtonText}>Sign Out</Text>
          </Pressable>
        </View>
      </View>

      {/* Mode Selector Bar */}
      <View style={styles.modeBar}>
        <Pressable
          style={[styles.modeTab, mode === "professor" && styles.modeTabActive]}
          onPress={() => {
            if (!sending) {
              setError("");
              setMode("professor");
            }
          }}
        >
          <Text style={[styles.modeTabText, mode === "professor" && styles.modeTabTextActive]}>
            Professor Assistant
          </Text>
        </Pressable>
        <Pressable
          style={[styles.modeTab, mode === "course" && styles.modeTabActive]}
          onPress={() => {
            if (!sending) {
              setError("");
              setMode("course");
              refreshCourses();
            }
          }}
        >
          <Text style={[styles.modeTabText, mode === "course" && styles.modeTabTextActive]}>
            Course Assistant
          </Text>
        </Pressable>
      </View>

      {/* Course Selector & PDF Manager Bar */}
      {mode === "course" && (
        <View style={styles.courseBar}>
          <View style={styles.courseBarInfo}>
            {loadingCourses ? (
              <Text style={styles.courseBarMeta}>Loading courses...</Text>
            ) : selectedCourse ? (
              <>
                <Text style={styles.courseBarTitle} numberOfLines={1}>
                  {selectedCourse.number}: {selectedCourse.name}
                </Text>
                <Text style={styles.courseBarMeta} numberOfLines={1}>
                  {selectedCourse.documents?.length || 0} PDF
                  {(selectedCourse.documents?.length || 0) === 1 ? "" : "s"} ·{" "}
                  {selectedCourse.semester} · Sec {selectedCourse.section}
                </Text>
              </>
            ) : (
              <Text style={styles.courseBarTitle}>No course selected yet</Text>
            )}
          </View>
          <Pressable
            style={styles.manageCourseBtn}
            onPress={() => {
              setCourseModalOpen(true);
              refreshCourses();
            }}
            disabled={sending}
          >
            <Text style={styles.manageCourseBtnText}>
              {selectedCourse ? "Courses & PDFs" : "+ Add Course"}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Course Assistant 6-Tab Strip */}
      {mode === "course" && selectedCourse && (
        <View style={styles.courseTabsBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.courseTabsScroll}>
            {COURSE_TABS.map((t) => {
              const active = courseTab === t.key;
              return (
                <Pressable
                  key={t.key}
                  style={[styles.courseTabPill, active && styles.courseTabPillActive]}
                  onPress={() => setCourseTab(t.key)}
                >
                  <Text style={[styles.courseTabText, active && styles.courseTabTextActive]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {mode === "course" && selectedCourse && courseTab !== "chat" ? (
        <MobileCourseDashboard
          activeTab={courseTab}
          course={selectedCourse}
          getToken={getToken}
          onCourseUpdated={handleCourseUpdated}
        />
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 4 : 0}
        >
          <FlatList
            ref={listRef}
            data={activeMessages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.listContent}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          />

          {!!error && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{error}</Text>
              <Pressable onPress={() => setError("")} hitSlop={8}>
                <Text style={styles.errorDismiss}>Dismiss</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.composerOuter}>
            <View style={styles.composerCard}>
              <TextInput
                style={styles.input}
                placeholder={
                  chatDisabled
                    ? "Tap '+ Add Course' above to get started..."
                    : mode === "course"
                    ? `Ask about ${selectedCourse?.number} PDFs...`
                    : "Ask, compare professors, or share preferences..."
                }
                placeholderTextColor="#94A3B8"
                value={input}
                onChangeText={setInput}
                multiline
                maxLength={500}
                editable={!sending && !chatDisabled}
                returnKeyType="send"
                enterKeyHint="send"
                submitBehavior="submit"
                enablesReturnKeyAutomatically
                onSubmitEditing={() => handleSend()}
                onKeyPress={handleKeyPress}
              />
              <Pressable
                style={({ pressed }) => [
                  styles.sendButton,
                  (!input.trim() || sending || chatDisabled) && styles.sendButtonDisabled,
                  pressed && input.trim() && !sending && !chatDisabled && styles.sendButtonPressed,
                ]}
                onPress={() => handleSend()}
                disabled={!input.trim() || sending || chatDisabled}
                accessibilityLabel="Send message"
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.sendButtonIcon}>↑</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      <CourseManagerModal
        visible={courseModalOpen}
        onClose={() => setCourseModalOpen(false)}
        getToken={getToken}
        courses={courses}
        selectedCourseId={selectedCourseId}
        onSelectCourse={(id) => setSelectedCourseId(id)}
        onCourseCreated={handleCourseCreated}
        onCourseUpdated={handleCourseUpdated}
        onCourseDeleted={handleCourseDeleted}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#EEF3F0",
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#005A2B",
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#00401E",
    borderWidth: 1.5,
    borderColor: "#FFCC33",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  brandMarkText: {
    color: "#FFCC33",
    fontSize: 16,
    fontWeight: "800",
  },
  headerTitles: {
    flex: 1,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#4ADE80",
    marginRight: 6,
  },
  headerSubtitle: {
    color: "#D1FAE5",
    fontSize: 12,
    flex: 1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerButton: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  headerButtonDisabled: {
    opacity: 0.5,
  },
  headerButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  modeBar: {
    flexDirection: "row",
    backgroundColor: "#00401E",
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
    borderBottomWidth: 2,
    borderBottomColor: "#FFCC33",
  },
  modeTab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  modeTabActive: {
    backgroundColor: "#FFCC33",
  },
  modeTabText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "700",
  },
  modeTabTextActive: {
    color: "#0B1310",
  },
  courseBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: "#D1DDD6",
    gap: 10,
  },
  courseBarInfo: {
    flex: 1,
  },
  courseBarTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  courseBarMeta: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  manageCourseBtn: {
    backgroundColor: "#006633",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  manageCourseBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  courseTabsBar: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#D1DDD6",
  },
  courseTabsScroll: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  courseTabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  courseTabPillActive: {
    backgroundColor: "#006633",
    borderColor: "#006633",
  },
  courseTabText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  courseTabTextActive: {
    color: "#FFFFFF",
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 20,
  },
  messageGroup: {
    marginBottom: 14,
  },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  userRow: {
    justifyContent: "flex-end",
  },
  assistantRow: {
    justifyContent: "flex-start",
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#005A2B",
    borderWidth: 1,
    borderColor: "#FFCC33",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
    marginBottom: 18,
  },
  avatarText: {
    color: "#FFCC33",
    fontSize: 9,
    fontWeight: "800",
  },
  bubbleColumn: {
    maxWidth: "85%",
  },
  senderLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 4,
    marginLeft: 4,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  userBubble: {
    backgroundColor: "#006633",
    borderBottomRightRadius: 4,
    shadowColor: "#004D26",
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  assistantBubble: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DCE4DF",
    borderBottomLeftRadius: 4,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  insufficientBadge: {
    backgroundColor: "#FEF3C7",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginBottom: 8,
  },
  insufficientBadgeText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "600",
  },
  formattedWrap: {
    gap: 3,
  },
  paragraphGap: {
    height: 6,
  },
  bulletLine: {
    paddingLeft: 4,
  },
  boldText: {
    fontWeight: "700",
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 22,
  },
  userText: {
    color: "#FFFFFF",
  },
  assistantText: {
    color: "#0F172A",
  },
  tableScroll: {
    marginVertical: 6,
  },
  table: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 8,
    overflow: "hidden",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  tableHeaderRow: {
    backgroundColor: "#005A2B",
  },
  tableCell: {
    width: 120,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
  },
  tableHeaderText: {
    color: "#FFCC33",
    fontSize: 12,
    fontWeight: "700",
  },
  tableCellText: {
    color: "#0F172A",
    fontSize: 12,
    lineHeight: 16,
  },
  thinkingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  thinkingText: {
    color: "#64748B",
    fontSize: 13,
    fontStyle: "italic",
  },
  sourcesWrap: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  sourcesToggle: {
    paddingVertical: 2,
  },
  sourcesToggleText: {
    color: "#006633",
    fontSize: 12,
    fontWeight: "700",
  },
  sourcesList: {
    marginTop: 8,
    gap: 8,
  },
  sourceCard: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    padding: 10,
  },
  sourceHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  sourceProfessor: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    flex: 1,
  },
  sourceStars: {
    fontSize: 12,
    fontWeight: "700",
    color: "#B45309",
  },
  sourceSubject: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  sourceReview: {
    fontSize: 12,
    color: "#334155",
    marginTop: 4,
    lineHeight: 17,
  },
  timestamp: {
    fontSize: 10,
    color: "#94A3B8",
    marginTop: 4,
    marginLeft: 4,
  },
  userTimestamp: {
    textAlign: "right",
    marginRight: 4,
  },
  followUpsWrap: {
    marginTop: 10,
    marginLeft: 38,
    gap: 7,
  },
  followUpsLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
    color: "#64748B",
  },
  followUpChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  followUpChipPressed: {
    backgroundColor: "#F0FDF4",
    borderColor: "#006633",
  },
  followUpText: {
    color: "#0F172A",
    fontSize: 13,
    fontWeight: "500",
    flex: 1,
    paddingRight: 8,
  },
  followUpArrow: {
    color: "#006633",
    fontSize: 14,
    fontWeight: "700",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FEF2F2",
    borderTopWidth: 1,
    borderTopColor: "#FECACA",
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 10,
  },
  errorBannerText: {
    color: "#B91C1C",
    fontSize: 13,
    flex: 1,
  },
  errorDismiss: {
    color: "#991B1B",
    fontSize: 12,
    fontWeight: "700",
  },
  composerOuter: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  composerCard: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 24,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 110,
    paddingTop: Platform.OS === "ios" ? 8 : 6,
    paddingBottom: Platform.OS === "ios" ? 8 : 6,
    fontSize: 15,
    color: "#0F172A",
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#006633",
    justifyContent: "center",
    alignItems: "center",
  },
  sendButtonDisabled: {
    backgroundColor: "#CBD5E1",
  },
  sendButtonPressed: {
    backgroundColor: "#004D26",
  },
  sendButtonIcon: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 18,
    lineHeight: 20,
  },
  avgRatingsBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  avgRatingsTitle: {
    fontSize: 10,
    fontWeight: "800",
    color: "#166534",
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  avgRatingsItem: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F172A",
    lineHeight: 18,
  },
});
