import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pinecone } from "@pinecone-database/pinecone";
import OpenAI from "openai";
import {
  generateDocumentId,
  getUserCourse,
  saveProcessedDocument,
} from "../../../../../lib/courseStore";
import {
  COURSE_NAMESPACE,
  extractPdfPages,
  ingestCoursePdf,
  validatePdfBuffer,
} from "../../../../../lib/courseRag";
import {
  analyzeSyllabusPages,
  rebuildCourseDashboard,
} from "../../../../../lib/courseAnalyzer";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req, { params }) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { courseId } = await params;
  const course = await getUserCourse(userId, courseId);
  if (!course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  let formData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data." }, { status: 400 });
  }

  const files = formData
    .getAll("files")
    .filter((entry) => entry && typeof entry.arrayBuffer === "function");

  const singleFile = formData.get("file");
  if (files.length === 0 && singleFile && typeof singleFile.arrayBuffer === "function") {
    files.push(singleFile);
  }

  if (files.length === 0) {
    return NextResponse.json({ error: "Please attach at least one PDF file." }, { status: 400 });
  }

  const replaceDocumentId = String(formData.get("replaceDocumentId") || "").trim();
  if (replaceDocumentId && files.length > 1) {
    return NextResponse.json(
      { error: "Replace mode supports uploading one PDF at a time." },
      { status: 400 }
    );
  }

  if (replaceDocumentId) {
    const ownsDoc = course.documents?.some((d) => d.id === replaceDocumentId);
    if (!ownsDoc) {
      return NextResponse.json(
        { error: "Target document to replace was not found in this course." },
        { status: 404 }
      );
    }
  }

  const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
  const index = pc.index("rag").namespace(COURSE_NAMESPACE);
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const uploaded = [];
  const errors = [];

  for (const file of files) {
    const filename = String(file.name || "document.pdf").trim();
    try {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      validatePdfBuffer(buffer, filename, file.type);

      // Reuse existing documentId when replacing or re-uploading the same filename
      const existingByName = course.documents?.find(
        (d) => d.filename.toLowerCase() === filename.toLowerCase()
      );
      const documentId =
        replaceDocumentId || existingByName?.id || generateDocumentId();

      const previousDoc =
        course.documents?.find((d) => d.id === documentId) || existingByName;

      const extracted = await extractPdfPages(buffer);

      // Run Pinecone embedding/upsert and AI syllabus extraction in parallel to stay well under serverless timeouts
      const [ingestResult, analysisResult] = await Promise.all([
        ingestCoursePdf({
          openai,
          index,
          userId,
          course,
          documentId,
          filename,
          buffer,
          previousChunkCount: previousDoc?.chunkCount || 0,
          preExtracted: extracted,
        }),
        analyzeSyllabusPages({
          openai,
          course,
          documentId,
          filename,
          pages: extracted.pages,
        }).catch((analysisErr) => {
          console.error("Syllabus analysis warning:", analysisErr);
          return null;
        }),
      ]);

      const saved = await saveProcessedDocument(
        userId,
        courseId,
        {
          id: documentId,
          filename,
          sizeBytes: buffer.length,
          pageCount: ingestResult.pageCount,
          chunkCount: ingestResult.chunkCount,
          status: "ready",
        },
        analysisResult,
        analysisResult ? rebuildCourseDashboard : null
      );

      uploaded.push(saved?.document);
    } catch (err) {
      errors.push({
        filename,
        error: err?.message || "Failed to process PDF.",
      });
    }
  }

  const updatedCourse = await getUserCourse(userId, courseId);

  if (uploaded.length === 0) {
    return NextResponse.json(
      {
        error: errors[0]?.error || "Failed to process PDF upload(s).",
        errors,
        course: updatedCourse,
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    uploaded,
    errors,
    course: updatedCourse,
  });
}
