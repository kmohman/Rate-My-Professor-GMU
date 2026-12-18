import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_PATH = path.join(DATA_DIR, "course-store.json");

let writeQueue = Promise.resolve();

function withLock(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

export function createEmptyDashboard(course = {}) {
  return {
    lastAnalyzedAt: null,
    extractedCourseInfo: {
      title: course.name || "",
      code: course.number || "",
      instructor: course.professor || "",
      semester: course.semester || "",
      section: course.section || "",
      officeHours: { value: "Not specified", sourceFilename: "", pageNumber: null },
      attendancePolicy: { value: "Not specified", sourceFilename: "", pageNumber: null },
      latePolicy: { value: "Not specified", sourceFilename: "", pageNumber: null },
    },
    items: [],
    gradingWeights: [],
    weeklySchedule: [],
    conflicts: [],
  };
}

function hydrateCourse(course) {
  if (!course) return null;
  return {
    ...course,
    documents: Array.isArray(course.documents) ? course.documents : [],
    documentExtractions:
      course.documentExtractions && typeof course.documentExtractions === "object"
        ? course.documentExtractions
        : {},
    dashboard:
      course.dashboard && typeof course.dashboard === "object"
        ? { ...createEmptyDashboard(course), ...course.dashboard }
        : createEmptyDashboard(course),
  };
}

async function readStore() {
  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.users) {
      return parsed;
    }
  } catch (err) {
    if (err?.code !== "ENOENT") {
      console.error("Failed to read course store:", err);
    }
  }
  return { users: {} };
}

async function writeStore(store) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${STORE_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tempPath, STORE_PATH);
}

function sanitizeCourseInput(input) {
  const name = String(input?.name ?? "").trim();
  const number = String(input?.number ?? "").trim();
  const professor = String(input?.professor ?? "").trim();
  const semester = String(input?.semester ?? "").trim();
  const section = String(input?.section ?? "").trim();

  if (!name || !number || !professor || !semester || !section) {
    throw new Error("Course name, number, professor, semester, and section are all required.");
  }

  return {
    name: name.slice(0, 120),
    number: number.slice(0, 40),
    professor: professor.slice(0, 120),
    semester: semester.slice(0, 50),
    section: section.slice(0, 30),
  };
}

function ensureUserBucket(store, userId) {
  if (!store.users[userId]) {
    store.users[userId] = { courses: [] };
  }
  return store.users[userId];
}

export async function listUserCourses(userId) {
  if (!userId) return [];
  return withLock(async () => {
    const store = await readStore();
    const list = store.users[userId]?.courses || [];
    return list.map(hydrateCourse);
  });
}

export async function getUserCourse(userId, courseId) {
  if (!userId || !courseId) return null;
  return withLock(async () => {
    const store = await readStore();
    const courses = store.users[userId]?.courses || [];
    return hydrateCourse(courses.find((c) => c.id === courseId) || null);
  });
}

export async function createUserCourse(userId, input) {
  if (!userId) throw new Error("Unauthorized");
  const fields = sanitizeCourseInput(input);
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const course = hydrateCourse({
      id: `crs_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
      ...fields,
      documents: [],
      documentExtractions: {},
      dashboard: createEmptyDashboard(fields),
      createdAt: now,
      updatedAt: now,
    });
    bucket.courses.unshift(course);
    await writeStore(store);
    return course;
  });
}

export async function updateUserCourse(userId, courseId, input) {
  if (!userId) throw new Error("Unauthorized");
  const fields = sanitizeCourseInput(input);
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const current = hydrateCourse(bucket.courses[idx]);
    const updated = {
      ...current,
      ...fields,
      dashboard: {
        ...current.dashboard,
        extractedCourseInfo: {
          ...current.dashboard.extractedCourseInfo,
          title: fields.name,
          code: fields.number,
          instructor: fields.professor,
          semester: fields.semester,
          section: fields.section,
        },
      },
      updatedAt: now,
    };

    bucket.courses[idx] = updated;
    await writeStore(store);
    return updated;
  });
}

export async function deleteUserCourse(userId, courseId) {
  if (!userId) throw new Error("Unauthorized");
  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const [removed] = bucket.courses.splice(idx, 1);
    await writeStore(store);
    return hydrateCourse(removed);
  });
}

export async function upsertCourseDocument(userId, courseId, docRecord) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    const existingIdx = course.documents.findIndex((d) => d.id === docRecord.id);
    const entry = {
      id: docRecord.id,
      filename: docRecord.filename,
      sizeBytes: docRecord.sizeBytes,
      pageCount: docRecord.pageCount,
      chunkCount: docRecord.chunkCount,
      status: docRecord.status || "ready",
      uploadedAt: existingIdx >= 0 ? course.documents[existingIdx].uploadedAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      course.documents[existingIdx] = entry;
    } else {
      course.documents.unshift(entry);
    }

    course.updatedAt = now;
    bucket.courses[idx] = course;
    await writeStore(store);
    return entry;
  });
}

export async function removeCourseDocument(userId, courseId, documentId, rebuildFn = null) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    const docIdx = course.documents.findIndex((d) => d.id === documentId);
    if (docIdx === -1) return null;

    const [removed] = course.documents.splice(docIdx, 1);
    if (course.documentExtractions?.[documentId]) {
      delete course.documentExtractions[documentId];
    }

    if (typeof rebuildFn === "function") {
      course.dashboard = rebuildFn(course);
    }

    course.updatedAt = now;
    bucket.courses[idx] = course;
    await writeStore(store);
    return removed;
  });
}

export async function saveDocumentExtraction(
  userId,
  courseId,
  documentId,
  extraction,
  rebuildFn
) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    course.documentExtractions[documentId] = extraction;
    course.dashboard = rebuildFn(course);
    course.dashboard.lastAnalyzedAt = now;
    course.updatedAt = now;

    bucket.courses[idx] = course;
    await writeStore(store);
    return course;
  });
}

export async function mutateCourseDashboard(userId, courseId, updaterFn) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readStore();
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    course.dashboard = updaterFn(course.dashboard, course);
    course.updatedAt = now;

    bucket.courses[idx] = course;
    await writeStore(store);
    return course;
  });
}

export function generateDocumentId() {
  return `doc_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}
