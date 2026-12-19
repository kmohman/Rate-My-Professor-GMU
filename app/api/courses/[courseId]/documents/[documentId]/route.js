import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pinecone } from "@pinecone-database/pinecone";
import { getUserCourse, removeCourseDocument } from "../../../../../../lib/courseStore";
import { COURSE_NAMESPACE, deleteDocumentVectors } from "../../../../../../lib/courseRag";
import { rebuildCourseDashboard } from "../../../../../../lib/courseAnalyzer";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function DELETE(_req, { params }) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { courseId, documentId } = await params;
  const course = await getUserCourse(userId, courseId);
  if (!course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const doc = course.documents?.find((d) => d.id === documentId);
  if (!doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  try {
    if (process.env.PINECONE_API_KEY) {
      const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
      const index = pc.index("rag").namespace(COURSE_NAMESPACE);
      await deleteDocumentVectors(index, userId, courseId, documentId, doc.chunkCount);
    }

    await removeCourseDocument(userId, courseId, documentId, rebuildCourseDashboard);
    const updatedCourse = await getUserCourse(userId, courseId);

    return NextResponse.json({
      deleted: true,
      documentId,
      course: updatedCourse,
    });
  } catch (err) {
    console.error("Failed to delete document:", err);
    return NextResponse.json({ error: "Failed to delete document." }, { status: 500 });
  }
}
