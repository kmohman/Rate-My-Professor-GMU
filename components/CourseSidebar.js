'use client';
import { useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

const MAX_PDF_MB = 10;

const EMPTY_COURSE_FORM = {
  name: "",
  number: "",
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

export default function CourseSidebar({
  courses,
  selectedCourseId,
  loadingCourses,
  onSelectCourse,
  onCourseCreated,
  onCourseUpdated,
  onCourseDeleted,
}) {
  const fileInputRef = useRef(null);
  const replaceInputRef = useRef(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [formValues, setFormValues] = useState(EMPTY_COURSE_FORM);
  const [savingCourse, setSavingCourse] = useState(false);
  const [courseError, setCourseError] = useState("");

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingCourse, setDeletingCourse] = useState(false);

  const [dragging, setDragging] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState([]);
  const [replacingDocId, setReplacingDocId] = useState("");
  const [deletingDocId, setDeletingDocId] = useState("");
  const [docStatus, setDocStatus] = useState({ type: "", message: "" });

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;

  function openAddDialog() {
    setEditingCourse(null);
    setFormValues(EMPTY_COURSE_FORM);
    setCourseError("");
    setDialogOpen(true);
  }

  function openEditDialog() {
    if (!selectedCourse) return;
    setEditingCourse(selectedCourse);
    setFormValues({
      name: selectedCourse.name || "",
      number: selectedCourse.number || "",
      professor: selectedCourse.professor || "",
      semester: selectedCourse.semester || "",
      section: selectedCourse.section || "",
    });
    setCourseError("");
    setDialogOpen(true);
  }

  async function handleSaveCourse() {
    setCourseError("");
    setSavingCourse(true);
    try {
      const url = editingCourse
        ? `/api/courses/${editingCourse.id}`
        : "/api/courses";
      const method = editingCourse ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formValues),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to save course.");
      }

      if (editingCourse) {
        onCourseUpdated(data.course);
      } else {
        onCourseCreated(data.course);
      }
      setDialogOpen(false);
    } catch (err) {
      setCourseError(err?.message || "Failed to save course.");
    } finally {
      setSavingCourse(false);
    }
  }

  async function handleConfirmDeleteCourse() {
    if (!selectedCourse) return;
    setDeletingCourse(true);
    setDocStatus({ type: "", message: "" });
    try {
      const res = await fetch(`/api/courses/${selectedCourse.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to delete course.");
      }
      onCourseDeleted(selectedCourse.id);
      setDeleteDialogOpen(false);
    } catch (err) {
      setDocStatus({
        type: "error",
        message: err?.message || "Failed to delete course.",
      });
      setDeleteDialogOpen(false);
    } finally {
      setDeletingCourse(false);
    }
  }

  async function uploadPdfFiles(fileList, replaceDocId = "") {
    if (!selectedCourse) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    for (const f of files) {
      if (!f.name.toLowerCase().endsWith(".pdf")) {
        setDocStatus({
          type: "error",
          message: `"${f.name}" is not a PDF. Only .pdf files are supported.`,
        });
        return;
      }
      if (f.size > MAX_PDF_MB * 1024 * 1024) {
        setDocStatus({
          type: "error",
          message: `"${f.name}" exceeds the ${MAX_PDF_MB} MB limit.`,
        });
        return;
      }
    }

    setDocStatus({ type: "", message: "" });
    setUploadingFiles(files.map((f) => f.name));

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append("files", f));
      if (replaceDocId) {
        formData.append("replaceDocumentId", replaceDocId);
      }

      const res = await fetch(`/api/courses/${selectedCourse.id}/documents`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (data?.course) {
        onCourseUpdated(data.course);
      }

      if (!res.ok) {
        throw new Error(data?.error || "Failed to process PDF.");
      }

      const uploadedCount = data.uploaded?.length || 0;
      const errMsg =
        data.errors?.length > 0
          ? ` (${data.errors.map((e) => `${e.filename}: ${e.error}`).join("; ")})`
          : "";

      setDocStatus({
        type: data.errors?.length ? "warning" : "success",
        message: `${replaceDocId ? "Replaced" : "Processed"} ${uploadedCount} PDF${
          uploadedCount === 1 ? "" : "s"
        } and indexed into Pinecone.${errMsg}`,
      });
    } catch (err) {
      setDocStatus({
        type: "error",
        message: err?.message || "PDF upload failed.",
      });
    } finally {
      setUploadingFiles([]);
      setReplacingDocId("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  }

  async function handleDeleteDocument(documentId) {
    if (!selectedCourse) return;
    setDeletingDocId(documentId);
    setDocStatus({ type: "", message: "" });

    try {
      const res = await fetch(
        `/api/courses/${selectedCourse.id}/documents/${documentId}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to delete document.");
      }
      if (data?.course) {
        onCourseUpdated(data.course);
      }
      setDocStatus({
        type: "success",
        message: "Document and its Pinecone embeddings were deleted.",
      });
    } catch (err) {
      setDocStatus({
        type: "error",
        message: err?.message || "Failed to delete document.",
      });
    } finally {
      setDeletingDocId("");
    }
  }

  function triggerReplaceDocument(docId) {
    setReplacingDocId(docId);
    replaceInputRef.current?.click();
  }

  return (
    <Paper
      elevation={3}
      sx={{
        width: { xs: "100%", md: "330px" },
        flexShrink: 0,
        p: 2,
        bgcolor: "background.paper",
        borderRadius: 3,
        border: "1px solid rgba(255, 255, 255, 0.08)",
        display: "flex",
        flexDirection: "column",
        gap: 1.75,
        overflowY: "auto",
        maxHeight: { xs: "360px", md: "100%" },
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="subtitle1" fontWeight={700} color="#FFCC33">
          My Courses
        </Typography>
        <Button variant="contained" size="small" color="primary" onClick={openAddDialog}>
          + Add Course
        </Button>
      </Stack>

      {loadingCourses ? (
        <Stack direction="row" spacing={1} alignItems="center" py={1}>
          <CircularProgress size={16} color="secondary" />
          <Typography variant="body2" color="text.secondary">
            Loading courses...
          </Typography>
        </Stack>
      ) : courses.length === 0 ? (
        <Alert severity="info" variant="outlined" sx={{ fontSize: "0.82rem" }}>
          Add a course first (e.g., CS 471) to upload its syllabus PDFs and start chatting.
        </Alert>
      ) : (
        <>
          <FormControl fullWidth size="small">
            <InputLabel id="course-select-label">Selected Course</InputLabel>
            <Select
              labelId="course-select-label"
              value={selectedCourseId || ""}
              label="Selected Course"
              onChange={(e) => {
                setDocStatus({ type: "", message: "" });
                onSelectCourse(e.target.value);
              }}
              sx={{ bgcolor: "#0f172a" }}
            >
              {courses.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.number} — {c.name} ({c.semester})
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {selectedCourse && (
            <Box
              sx={{
                p: 1.25,
                borderRadius: 2,
                bgcolor: "#0f172a",
                border: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              <Typography variant="subtitle2" fontWeight={700}>
                {selectedCourse.number}: {selectedCourse.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block">
                {selectedCourse.professor} · {selectedCourse.semester} · Sec {selectedCourse.section}
              </Typography>
              <Stack direction="row" spacing={1} mt={1}>
                <Button size="small" variant="outlined" color="secondary" onClick={openEditDialog}>
                  Edit
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  onClick={() => setDeleteDialogOpen(true)}
                >
                  Delete
                </Button>
              </Stack>
            </Box>
          )}
        </>
      )}

      {selectedCourse && (
        <>
          <Divider sx={{ borderColor: "rgba(255,255,255,0.08)" }} />

          <Typography variant="subtitle2" fontWeight={700} color="#f8fafc">
            Course PDFs (Syllabi & Materials)
          </Typography>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            hidden
            onChange={(e) => uploadPdfFiles(e.target.files)}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => uploadPdfFiles(e.target.files, replacingDocId)}
          />

          <Box
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              uploadPdfFiles(e.dataTransfer.files);
            }}
            onClick={() => {
              if (uploadingFiles.length === 0) fileInputRef.current?.click();
            }}
            sx={{
              p: 2,
              borderRadius: 2,
              border: "2px dashed",
              borderColor: dragging ? "#FFCC33" : "rgba(255, 255, 255, 0.22)",
              bgcolor: dragging ? "rgba(255, 204, 51, 0.08)" : "#0f172a",
              textAlign: "center",
              cursor: uploadingFiles.length > 0 ? "wait" : "pointer",
              transition: "all 0.15s ease",
              "&:hover": { borderColor: "#FFCC33" },
            }}
          >
            {uploadingFiles.length > 0 ? (
              <Stack spacing={1} alignItems="center">
                <CircularProgress size={20} color="secondary" />
                <Typography variant="caption" color="#FFCC33">
                  Extracting &amp; indexing: {uploadingFiles.join(", ")}
                </Typography>
              </Stack>
            ) : (
              <>
                <Typography variant="body2" fontWeight={600} color="#f8fafc">
                  Drop PDFs here or click to upload
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Supports multiple PDFs (max {MAX_PDF_MB} MB each)
                </Typography>
              </>
            )}
          </Box>

          {!!docStatus.message && (
            <Alert
              severity={docStatus.type || "info"}
              onClose={() => setDocStatus({ type: "", message: "" })}
              sx={{ fontSize: "0.78rem", py: 0.25 }}
            >
              {docStatus.message}
            </Alert>
          )}

          <Stack spacing={1}>
            {(selectedCourse.documents || []).length === 0 ? (
              <Typography variant="caption" color="text.secondary">
                No PDFs uploaded for this course yet.
              </Typography>
            ) : (
              selectedCourse.documents.map((doc) => (
                <Box
                  key={doc.id}
                  sx={{
                    p: 1.25,
                    borderRadius: 2,
                    bgcolor: "#0f172a",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                    <Typography
                      variant="body2"
                      fontWeight={600}
                      noWrap
                      title={doc.filename}
                      sx={{ flex: 1 }}
                    >
                      {doc.filename}
                    </Typography>
                    <Chip
                      label={doc.status === "ready" ? "Ready" : doc.status}
                      size="small"
                      color="primary"
                      sx={{ height: 20, fontSize: "0.7rem" }}
                    />
                  </Stack>
                  <Typography variant="caption" color="text.secondary" display="block" mt={0.25}>
                    {doc.pageCount} page{doc.pageCount === 1 ? "" : "s"} · {doc.chunkCount} chunks ·{" "}
                    {formatFileSize(doc.sizeBytes)}
                  </Typography>
                  <Stack direction="row" spacing={1} mt={0.75}>
                    <Button
                      size="small"
                      color="secondary"
                      disabled={uploadingFiles.length > 0 || deletingDocId === doc.id}
                      onClick={() => triggerReplaceDocument(doc.id)}
                      sx={{ minWidth: 0, px: 1, py: 0.25, fontSize: "0.75rem" }}
                    >
                      Replace
                    </Button>
                    <Button
                      size="small"
                      color="error"
                      disabled={uploadingFiles.length > 0 || deletingDocId === doc.id}
                      onClick={() => handleDeleteDocument(doc.id)}
                      sx={{ minWidth: 0, px: 1, py: 0.25, fontSize: "0.75rem" }}
                    >
                      {deletingDocId === doc.id ? "Deleting..." : "Delete"}
                    </Button>
                  </Stack>
                </Box>
              ))
            )}
          </Stack>
        </>
      )}

      {/* Add / Edit Course Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{editingCourse ? "Edit Course" : "Add New Course"}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} mt={0.5}>
            <TextField
              label="Course Number (e.g., CS 471)"
              size="small"
              fullWidth
              value={formValues.number}
              onChange={(e) => setFormValues((p) => ({ ...p, number: e.target.value }))}
            />
            <TextField
              label="Course Name (e.g., Operating Systems)"
              size="small"
              fullWidth
              value={formValues.name}
              onChange={(e) => setFormValues((p) => ({ ...p, name: e.target.value }))}
            />
            <TextField
              label="Professor (e.g., Dr. Emily Walker)"
              size="small"
              fullWidth
              value={formValues.professor}
              onChange={(e) => setFormValues((p) => ({ ...p, professor: e.target.value }))}
            />
            <TextField
              label="Semester (e.g., Spring 2027)"
              size="small"
              fullWidth
              value={formValues.semester}
              onChange={(e) => setFormValues((p) => ({ ...p, semester: e.target.value }))}
            />
            <TextField
              label="Section (e.g., 001)"
              size="small"
              fullWidth
              value={formValues.section}
              onChange={(e) => setFormValues((p) => ({ ...p, section: e.target.value }))}
            />
            {!!courseError && <Alert severity="error">{courseError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={savingCourse}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={handleSaveCourse}
            disabled={savingCourse}
          >
            {savingCourse ? "Saving..." : editingCourse ? "Save Changes" : "Create Course"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Course Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)} maxWidth="xs">
        <DialogTitle>Delete Course?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Deleting <strong>{selectedCourse?.number} — {selectedCourse?.name}</strong> will also
            permanently remove all uploaded PDFs and Pinecone vectors for this course.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialogOpen(false)} disabled={deletingCourse}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmDeleteCourse}
            disabled={deletingCourse}
          >
            {deletingCourse ? "Deleting..." : "Delete Course"}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
