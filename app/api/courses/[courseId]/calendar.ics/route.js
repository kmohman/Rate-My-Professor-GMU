import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getUserCourse } from "../../../../../lib/courseStore";
import { generateCourseIcs } from "../../../../../lib/courseAnalyzer";

export const runtime = "nodejs";

export async function GET(_req, { params }) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { courseId } = await params;
  const course = await getUserCourse(userId, courseId);
  if (!course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const ics = generateCourseIcs(course);
  const safeCode = String(course.number || "course")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_|_$/g, "");

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeCode}_Deadlines.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
