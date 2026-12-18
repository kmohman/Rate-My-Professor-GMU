import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  createCourse,
  deleteCourse,
  deleteCourseDocument,
  updateCourse,
  uploadCoursePdfs,
} from "../services/chatApi";

const MAX_PDF_MB = 10;

const EMPTY_FORM = {
  number: "",
  name: "",
  professor: "",
  semester: "",
  section: "",
};

function formatFileSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CourseManagerModal({
  visible,
  onClose,
  getToken,
  courses,
  selectedCourseId,
  onSelectCourse,
  onCourseCreated,
  onCourseUpdated,
  onCourseDeleted,
}) {
  const [formMode, setFormMode] = useState(null); // null | "add" | "edit"
  const [formValues, setFormValues] = useState(EMPTY_FORM);
  const [savingCourse, setSavingCourse] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState("");
  const [deletingCourse, setDeletingCourse] = useState(false);
  const [status, setStatus] = useState({ type: "", text: "" });

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;

  function openAddForm() {
    setStatus({ type: "", text: "" });
    setFormValues(EMPTY_FORM);
    setFormMode("add");
  }

  function openEditForm() {
    if (!selectedCourse) return;
    setStatus({ type: "", text: "" });
    setFormValues({
      number: selectedCourse.number || "",
      name: selectedCourse.name || "",
      professor: selectedCourse.professor || "",
      semester: selectedCourse.semester || "",
      section: selectedCourse.section || "",
    });
    setFormMode("edit");
  }

  async function handleSaveCourse() {
    if (savingCourse) return;
    setStatus({ type: "", text: "" });
    setSavingCourse(true);

    try {
      const token = await getToken();
      if (formMode === "edit" && selectedCourse) {
        const updated = await updateCourse(token, selectedCourse.id, formValues);
        onCourseUpdated(updated);
        setStatus({ type: "success", text: "Course updated." });
      } else {
        const created = await createCourse(token, formValues);
        onCourseCreated(created);
        setStatus({ type: "success", text: "Course created. Now upload your syllabus PDFs." });
      }
      setFormMode(null);
    } catch (err) {
      setStatus({ type: "error", text: err?.message || "Failed to save course." });
    } finally {
      setSavingCourse(false);
    }
  }

  function confirmDeleteCourse() {
    if (!selectedCourse || deletingCourse) return;
    Alert.alert(
      "Delete Course?",
      `Deleting ${selectedCourse.number} — ${selectedCourse.name} will also permanently delete its uploaded PDFs and Pinecone embeddings.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingCourse(true);
            setStatus({ type: "", text: "" });
            try {
              const token = await getToken();
              await deleteCourse(token, selectedCourse.id);
              onCourseDeleted(selectedCourse.id);
              setStatus({ type: "success", text: "Course and PDFs deleted." });
            } catch (err) {
              setStatus({ type: "error", text: err?.message || "Failed to delete course." });
            } finally {
              setDeletingCourse(false);
            }
          },
        },
      ]
    );
  }

  async function handlePickAndUpload(replaceDocId = "") {
    if (!selectedCourse || uploading) return;
    setStatus({ type: "", text: "" });

    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        multiple: !replaceDocId,
        copyToCacheDirectory: true,
      });

      if (picked.canceled || !picked.assets?.length) return;

      for (const asset of picked.assets) {
        const name = String(asset.name || "");
        if (!name.toLowerCase().endsWith(".pdf")) {
          setStatus({ type: "error", text: `"${name}" is not a .pdf file.` });
          return;
        }
        if (typeof asset.size === "number" && asset.size > MAX_PDF_MB * 1024 * 1024) {
          setStatus({
            type: "error",
            text: `"${name}" exceeds the ${MAX_PDF_MB} MB file size limit.`,
          });
          return;
        }
      }

      setUploading(true);
      const token = await getToken();
      const result = await uploadCoursePdfs(token, selectedCourse.id, picked.assets, replaceDocId);
      if (result?.course) {
        onCourseUpdated(result.course);
      }

      const count = result?.uploaded?.length || 0;
      const errDetail =
        result?.errors?.length > 0
          ? ` (${result.errors.map((e) => `${e.filename}: ${e.error}`).join("; ")})`
          : "";

      setStatus({
        type: result?.errors?.length ? "error" : "success",
        text: `${replaceDocId ? "Replaced" : "Indexed"} ${count} PDF${count === 1 ? "" : "s"} into Pinecone.${errDetail}`,
      });
    } catch (err) {
      setStatus({ type: "error", text: err?.message || "PDF upload failed." });
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteDoc(docId) {
    if (!selectedCourse || deletingDocId) return;
    setDeletingDocId(docId);
    setStatus({ type: "", text: "" });

    try {
      const token = await getToken();
      const res = await deleteCourseDocument(token, selectedCourse.id, docId);
      if (res?.course) {
        onCourseUpdated(res.course);
      }
      setStatus({ type: "success", text: "Document and Pinecone vectors deleted." });
    } catch (err) {
      setStatus({ type: "error", text: err?.message || "Failed to delete document." });
    } finally {
      setDeletingDocId("");
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Courses &amp; Syllabus PDFs</Text>
          <Pressable style={styles.doneButton} onPress={onClose}>
            <Text style={styles.doneButtonText}>Done</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!!status.text && (
            <View
              style={[
                styles.statusBanner,
                status.type === "error" ? styles.statusError : styles.statusSuccess,
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  status.type === "error" ? styles.statusErrorText : styles.statusSuccessText,
                ]}
              >
                {status.text}
              </Text>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>MY COURSES</Text>
            <Pressable style={styles.addBtn} onPress={openAddForm}>
              <Text style={styles.addBtnText}>+ Add Course</Text>
            </Pressable>
          </View>

          {formMode ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {formMode === "edit" ? "Edit Course" : "Add New Course"}
              </Text>
              <TextInput
                style={styles.input}
                placeholder="Course Number (e.g., CS 471)"
                placeholderTextColor="#94A3B8"
                value={formValues.number}
                onChangeText={(v) => setFormValues((p) => ({ ...p, number: v }))}
              />
              <TextInput
                style={styles.input}
                placeholder="Course Name (e.g., Operating Systems)"
                placeholderTextColor="#94A3B8"
                value={formValues.name}
                onChangeText={(v) => setFormValues((p) => ({ ...p, name: v }))}
              />
              <TextInput
                style={styles.input}
                placeholder="Professor (e.g., Dr. Emily Walker)"
                placeholderTextColor="#94A3B8"
                value={formValues.professor}
                onChangeText={(v) => setFormValues((p) => ({ ...p, professor: v }))}
              />
              <TextInput
                style={styles.input}
                placeholder="Semester (e.g., Spring 2027)"
                placeholderTextColor="#94A3B8"
                value={formValues.semester}
                onChangeText={(v) => setFormValues((p) => ({ ...p, semester: v }))}
              />
              <TextInput
                style={styles.input}
                placeholder="Section (e.g., 001)"
                placeholderTextColor="#94A3B8"
                value={formValues.section}
                onChangeText={(v) => setFormValues((p) => ({ ...p, section: v }))}
              />

              <View style={styles.formActions}>
                <Pressable
                  style={styles.cancelBtn}
                  onPress={() => setFormMode(null)}
                  disabled={savingCourse}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.saveBtn, savingCourse && styles.disabled]}
                  onPress={handleSaveCourse}
                  disabled={savingCourse}
                >
                  {savingCourse ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.saveBtnText}>
                      {formMode === "edit" ? "Save Changes" : "Create Course"}
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : courses.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.emptyText}>
                No courses yet. Tap &ldquo;+ Add Course&rdquo; to create your first course and upload syllabus PDFs.
              </Text>
            </View>
          ) : (
            <View style={styles.courseList}>
              {courses.map((course) => {
                const isSelected = course.id === selectedCourseId;
                return (
                  <Pressable
                    key={course.id}
                    style={[styles.courseItem, isSelected && styles.courseItemSelected]}
                    onPress={() => onSelectCourse(course.id)}
                  >
                    <View style={styles.courseItemTop}>
                      <Text style={styles.courseItemTitle}>
                        {course.number}: {course.name}
                      </Text>
                      <Text style={styles.docCountBadge}>
                        {course.documents?.length || 0} PDF
                        {(course.documents?.length || 0) === 1 ? "" : "s"}
                      </Text>
                    </View>
                    <Text style={styles.courseItemMeta}>
                      {course.professor} · {course.semester} · Sec {course.section}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {selectedCourse && !formMode && (
            <View style={styles.selectedSection}>
              <View style={styles.courseActionsRow}>
                <Pressable style={styles.editBtn} onPress={openEditForm}>
                  <Text style={styles.editBtnText}>Edit Course</Text>
                </Pressable>
                <Pressable
                  style={[styles.deleteBtn, deletingCourse && styles.disabled]}
                  onPress={confirmDeleteCourse}
                  disabled={deletingCourse}
                >
                  <Text style={styles.deleteBtnText}>
                    {deletingCourse ? "Deleting..." : "Delete Course"}
                  </Text>
                </Pressable>
              </View>

              <Text style={[styles.sectionTitle, { marginTop: 18, marginBottom: 8 }]}>
                COURSE PDFS ({selectedCourse.number})
              </Text>

              <Pressable
                style={[styles.uploadBox, uploading && styles.disabled]}
                onPress={() => handlePickAndUpload("")}
                disabled={uploading}
              >
                {uploading ? (
                  <View style={styles.uploadingRow}>
                    <ActivityIndicator size="small" color="#006633" />
                    <Text style={styles.uploadTitle}>Extracting &amp; indexing PDF...</Text>
                  </View>
                ) : (
                  <>
                    <Text style={styles.uploadTitle}>+ Upload Syllabus / Course PDFs</Text>
                    <Text style={styles.uploadSub}>
                      Select one or more .pdf files from your device (max {MAX_PDF_MB} MB each)
                    </Text>
                  </>
                )}
              </Pressable>

              {(selectedCourse.documents || []).length === 0 ? (
                <Text style={styles.emptyDocsText}>No PDFs uploaded for this course yet.</Text>
              ) : (
                <View style={styles.docsList}>
                  {selectedCourse.documents.map((doc) => (
                    <View key={doc.id} style={styles.docCard}>
                      <View style={styles.docHeader}>
                        <Text style={styles.docName} numberOfLines={1}>
                          {doc.filename}
                        </Text>
                        <View style={styles.readyPill}>
                          <Text style={styles.readyPillText}>
                            {doc.status === "ready" ? "Ready" : doc.status}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.docMeta}>
                        {doc.pageCount} page{doc.pageCount === 1 ? "" : "s"} · {doc.chunkCount} chunks
                        {doc.sizeBytes ? ` · ${formatFileSize(doc.sizeBytes)}` : ""}
                      </Text>
                      <View style={styles.docActions}>
                        <Pressable
                          style={styles.replaceDocBtn}
                          disabled={uploading || deletingDocId === doc.id}
                          onPress={() => handlePickAndUpload(doc.id)}
                        >
                          <Text style={styles.replaceDocText}>Replace</Text>
                        </Pressable>
                        <Pressable
                          style={styles.deleteDocBtn}
                          disabled={uploading || deletingDocId === doc.id}
                          onPress={() => handleDeleteDoc(doc.id)}
                        >
                          <Text style={styles.deleteDocText}>
                            {deletingDocId === doc.id ? "Deleting..." : "Delete"}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#EEF3F0",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#005A2B",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 2,
    borderBottomColor: "#FFCC33",
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "700",
  },
  doneButton: {
    backgroundColor: "#FFCC33",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  doneButtonText: {
    color: "#0B1310",
    fontWeight: "700",
    fontSize: 13,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  statusBanner: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  statusSuccess: {
    backgroundColor: "#ECFDF5",
    borderColor: "#6EE7B7",
  },
  statusError: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
  },
  statusText: {
    fontSize: 13,
    lineHeight: 18,
  },
  statusSuccessText: {
    color: "#065F46",
  },
  statusErrorText: {
    color: "#991B1B",
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: "#475569",
  },
  addBtn: {
    backgroundColor: "#006633",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  addBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    gap: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  formActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#E2E8F0",
  },
  cancelBtnText: {
    color: "#334155",
    fontWeight: "600",
    fontSize: 14,
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#006633",
    minWidth: 110,
    alignItems: "center",
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  disabled: {
    opacity: 0.6,
  },
  emptyText: {
    color: "#475569",
    fontSize: 14,
    lineHeight: 20,
  },
  courseList: {
    gap: 8,
  },
  courseItem: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 13,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  courseItemSelected: {
    borderColor: "#006633",
    borderWidth: 2,
    backgroundColor: "#F0FDF4",
  },
  courseItemTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  courseItemTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    flex: 1,
  },
  docCountBadge: {
    fontSize: 11,
    fontWeight: "700",
    color: "#006633",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  courseItemMeta: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
  },
  selectedSection: {
    marginTop: 12,
  },
  courseActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  editBtn: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#006633",
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: "center",
  },
  editBtnText: {
    color: "#006633",
    fontWeight: "700",
    fontSize: 13,
  },
  deleteBtn: {
    flex: 1,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: "center",
  },
  deleteBtnText: {
    color: "#B91C1C",
    fontWeight: "700",
    fontSize: 13,
  },
  uploadBox: {
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#006633",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
  },
  uploadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  uploadTitle: {
    color: "#006633",
    fontWeight: "700",
    fontSize: 14,
  },
  uploadSub: {
    color: "#64748B",
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
  },
  emptyDocsText: {
    color: "#64748B",
    fontSize: 13,
    marginTop: 10,
  },
  docsList: {
    marginTop: 12,
    gap: 8,
  },
  docCard: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    padding: 12,
  },
  docHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  docName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
    flex: 1,
  },
  readyPill: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  readyPillText: {
    color: "#065F46",
    fontSize: 11,
    fontWeight: "700",
  },
  docMeta: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
  },
  docActions: {
    flexDirection: "row",
    gap: 14,
    marginTop: 8,
  },
  replaceDocBtn: {
    paddingVertical: 2,
  },
  replaceDocText: {
    color: "#006633",
    fontWeight: "700",
    fontSize: 12,
  },
  deleteDocBtn: {
    paddingVertical: 2,
  },
  deleteDocText: {
    color: "#DC2626",
    fontWeight: "700",
    fontSize: 12,
  },
});
