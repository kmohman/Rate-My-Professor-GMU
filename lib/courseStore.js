import fs from "fs/promises";
import os from "os";
import path from "path";
import crypto from "crypto";
import { Pinecone } from "@pinecone-database/pinecone";

const COURSE_META_NAMESPACE = "course-meta";
const META_VECTOR = [1, ...new Array(1535).fill(0)];

let writeQueue = Promise.resolve();
let pineconeIndexCache = null;

function withLock(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

function hashUserId(userId) {
  return crypto.createHash("sha256").update(String(userId)).digest("hex").slice(0, 16);
}

function userIndexVectorId(userId) {
  return `uidx_${hashUserId(userId)}`;
}

function courseVectorId(userId, courseId) {
  return `cmeta_${hashUserId(userId)}__${courseId}`;
}

function getMetaNamespace() {
  const apiKey = process.env.PINECONE_API_KEY;
  if (!apiKey) return null;
  if (!pineconeIndexCache) {
    const pc = new Pinecone({ apiKey });
    pineconeIndexCache = pc.index("rag").namespace(COURSE_META_NAMESPACE);
  }
  return pineconeIndexCache;
}

function getCacheFilePath() {
  const useTmp =
    process.env.VERCEL === "1" ||
    Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME) ||
    process.env.NODE_ENV === "production";
  const dir = useTmp
    ? path.join(os.tmpdir(), "gmu-course-store")
    : path.join(process.cwd(), ".data");
  return path.join(dir, "course-store.json");
}

function getFallbackTmpFilePath() {
  return path.join(os.tmpdir(), "gmu-course-store", "course-store.json");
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

async function readLocalStore() {
  for (const filePath of [getCacheFilePath(), getFallbackTmpFilePath()]) {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.users) {
        return parsed;
      }
    } catch (err) {
      if (err?.code !== "ENOENT") {
        console.error("Failed to read local store:", err);
      }
    }
  }
  return { users: {} };
}

async function writeLocalStore(store) {
  const candidates = [getCacheFilePath(), getFallbackTmpFilePath()];
  for (const filePath of candidates) {
    try {
      const dir = path.dirname(filePath);
      await fs.mkdir(dir, { recursive: true });
      const tempPath = `${filePath}.tmp`;
      await fs.writeFile(tempPath, JSON.stringify(store, null, 2), "utf8");
      await fs.rename(tempPath, filePath);
      return;
    } catch (err) {
      if (filePath === candidates[candidates.length - 1]) {
        console.error("Failed to write local store cache:", err);
      }
    }
  }
}

function ensureUserBucket(store, userId) {
  if (!store.users[userId]) {
    store.users[userId] = { courses: [], deletedIds: {} };
  }
  if (!Array.isArray(store.users[userId].courses)) {
    store.users[userId].courses = [];
  }
  if (!store.users[userId].deletedIds || typeof store.users[userId].deletedIds !== "object") {
    store.users[userId].deletedIds = {};
  }
  return store.users[userId];
}

async function syncUserToPinecone(userId, bucket) {
  const ns = getMetaNamespace();
  if (!ns) return;
  const courseIds = bucket.courses.map((c) => c.id);
  if (courseIds.length === 0) {
    try {
      await ns.deleteOne(userIndexVectorId(userId));
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
    return;
  }
  await ns.upsert([
    {
      id: userIndexVectorId(userId),
      values: META_VECTOR,
      metadata: {
        userId,
        courseIds,
        updatedAt: new Date().toISOString(),
      },
    },
  ]);
}

async function saveCourseToPinecone(userId, course, bucket) {
  const ns = getMetaNamespace();
  if (!ns) return;

  await ns.upsert([
    {
      id: courseVectorId(userId, course.id),
      values: META_VECTOR,
      metadata: {
        userId,
        courseId: course.id,
        updatedAt: course.updatedAt || new Date().toISOString(),
        payload: JSON.stringify(course),
      },
    },
  ]);
  await syncUserToPinecone(userId, bucket);
}

async function deleteCourseFromPinecone(userId, courseId, bucket) {
  const ns = getMetaNamespace();
  if (!ns) return;
  try {
    await ns.deleteOne(courseVectorId(userId, courseId));
  } catch (err) {
    if (err?.status !== 404) throw err;
  }
  await syncUserToPinecone(userId, bucket);
}

async function hydrateUserCoursesFromPinecone(userId, store) {
  const bucket = ensureUserBucket(store, userId);
  const ns = getMetaNamespace();
  if (!ns) {
    return bucket.courses.map(hydrateCourse);
  }

  const recordIds = new Set(bucket.courses.map((c) => courseVectorId(userId, c.id)));
  let indexCourseIds = null;

  try {
    const idxResp = await ns.fetch([userIndexVectorId(userId)]);
    const idxRec = idxResp?.records?.[userIndexVectorId(userId)];
    if (idxRec?.metadata?.userId === userId && Array.isArray(idxRec.metadata.courseIds)) {
      indexCourseIds = idxRec.metadata.courseIds;
      for (const cid of idxRec.metadata.courseIds) {
        recordIds.add(courseVectorId(userId, cid));
      }
    }
  } catch (err) {
    if (err?.status !== 404) {
      console.error("Pinecone user index fetch warning:", err);
    }
  }

  // Fallback listPaginated in case user index record is absent
  try {
    const listed = await ns.listPaginated({
      prefix: `cmeta_${hashUserId(userId)}__`,
      limit: 100,
    });
    for (const v of listed?.vectors || []) {
      if (v?.id) recordIds.add(v.id);
    }
  } catch (err) {
    if (err?.status !== 404) {
      console.error("Pinecone course-meta list warning:", err);
    }
  }

  const mergedById = new Map();
  for (const c of bucket.courses) {
    mergedById.set(c.id, hydrateCourse(c));
  }

  const idsToFetch = Array.from(recordIds).filter((vecId) => {
    const cid = vecId.split("__")[1];
    return cid && !bucket.deletedIds[cid];
  });

  if (idsToFetch.length > 0) {
    try {
      const fetched = await ns.fetch(idsToFetch);
      for (const rec of Object.values(fetched?.records || {})) {
        if (rec?.metadata?.userId !== userId || !rec?.metadata?.payload) continue;
        try {
          const parsed = hydrateCourse(JSON.parse(rec.metadata.payload));
          if (!parsed?.id || bucket.deletedIds[parsed.id]) continue;
          const local = mergedById.get(parsed.id);
          if (!local || String(parsed.updatedAt || "") >= String(local.updatedAt || "")) {
            mergedById.set(parsed.id, parsed);
          }
        } catch {
          // Skip malformed record
        }
      }
    } catch (err) {
      if (err?.status !== 404) {
        console.error("Pinecone course fetch warning:", err);
      }
    }
  }

  // Respect deletions persisted in indexCourseIds if local cache missed them
  if (Array.isArray(indexCourseIds)) {
    const remoteSet = new Set(indexCourseIds);
    for (const [cid, c] of Array.from(mergedById.entries())) {
      if (!remoteSet.has(cid) && Date.now() - Date.parse(c.updatedAt || 0) > 10000) {
        mergedById.delete(cid);
      }
    }
  }

  const merged = Array.from(mergedById.values()).sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
  );
  bucket.courses = merged;
  await writeLocalStore(store);
  return merged;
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

export async function listUserCourses(userId) {
  if (!userId) return [];
  return withLock(async () => {
    const store = await readLocalStore();
    return hydrateUserCoursesFromPinecone(userId, store);
  });
}

export async function getUserCourse(userId, courseId) {
  if (!userId || !courseId) return null;
  return withLock(async () => {
    const store = await readLocalStore();
    const courses = await hydrateUserCoursesFromPinecone(userId, store);
    return courses.find((c) => c.id === courseId) || null;
  });
}

export async function createUserCourse(userId, input) {
  if (!userId) throw new Error("Unauthorized");
  const fields = sanitizeCourseInput(input);
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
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
    delete bucket.deletedIds[course.id];
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
    return course;
  });
}

export async function updateUserCourse(userId, courseId, input) {
  if (!userId) throw new Error("Unauthorized");
  const fields = sanitizeCourseInput(input);
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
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
    await saveCourseToPinecone(userId, updated, bucket);
    await writeLocalStore(store);
    return updated;
  });
}

export async function deleteUserCourse(userId, courseId) {
  if (!userId) throw new Error("Unauthorized");
  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const [removed] = bucket.courses.splice(idx, 1);
    bucket.deletedIds[courseId] = Date.now();
    await deleteCourseFromPinecone(userId, courseId, bucket);
    await writeLocalStore(store);
    return hydrateCourse(removed);
  });
}

export async function upsertCourseDocument(userId, courseId, docRecord) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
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
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
    return entry;
  });
}

export async function removeCourseDocument(userId, courseId, documentId, rebuildFn = null) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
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
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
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
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    course.documentExtractions[documentId] = extraction;
    course.dashboard = rebuildFn(course);
    course.dashboard.lastAnalyzedAt = now;
    course.updatedAt = now;

    bucket.courses[idx] = course;
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
    return course;
  });
}

export async function saveProcessedDocument(
  userId,
  courseId,
  docRecord,
  extraction,
  rebuildFn
) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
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

    if (extraction) {
      course.documentExtractions[docRecord.id] = extraction;
    }
    if (typeof rebuildFn === "function") {
      course.dashboard = rebuildFn(course);
      course.dashboard.lastAnalyzedAt = now;
    }
    course.updatedAt = now;

    bucket.courses[idx] = course;
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
    return { document: entry, course };
  });
}

export async function mutateCourseDashboard(userId, courseId, updaterFn) {
  if (!userId) throw new Error("Unauthorized");
  const now = new Date().toISOString();

  return withLock(async () => {
    const store = await readLocalStore();
    await hydrateUserCoursesFromPinecone(userId, store);
    const bucket = ensureUserBucket(store, userId);
    const idx = bucket.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return null;

    const course = hydrateCourse(bucket.courses[idx]);
    course.dashboard = updaterFn(course.dashboard, course);
    course.updatedAt = now;

    bucket.courses[idx] = course;
    await saveCourseToPinecone(userId, course, bucket);
    await writeLocalStore(store);
    return course;
  });
}

export function generateDocumentId() {
  return `doc_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}
