import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pinecone } from "@pinecone-database/pinecone";
import {
  deleteUserCourse,
  getUserCourse,
  updateUserCourse,
} from "../../../../lib/courseStore";
import {
  COURSE_NAMESPACE,
  deleteCourseVectors,
  syncCourseMetadataInPinecone,
} from "../../../../lib/courseRag";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function PATCH(req, { params }) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { courseId } = await params;
  if (!courseId) {
    return NextResponse.json({ error: "Course ID is required." }, { status: 400 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const updated = await updateUserCourse(userId, courseId, body);
    if (!updated) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    if (updated.documents?.length > 0 && process.env.PINECONE_API_KEY) {
      const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
      const index = pc.index("rag").namespace(COURSE_NAMESPACE);
      await syncCourseMetadataInPinecone(index, userId, updated);
    }

    return NextResponse.json({ course: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || "Failed to update course." },
      { status: 400 }
    );
  }
}

export async function DELETE(_req, { params }) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { courseId } = await params;
  if (!courseId) {
    return NextResponse.json({ error: "Course ID is required." }, { status: 400 });
  }

  try {
    const existing = await getUserCourse(userId, courseId);
    if (!existing) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    if (process.env.PINECONE_API_KEY) {
      const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
      const index = pc.index("rag").namespace(COURSE_NAMESPACE);
      await deleteCourseVectors(index, userId, courseId, existing.documents);
    }

    await deleteUserCourse(userId, courseId);
    return NextResponse.json({ deleted: true, courseId });
  } catch (err) {
    console.error("Failed to delete course:", err);
    return NextResponse.json({ error: "Failed to delete course." }, { status: 500 });
  }
}
