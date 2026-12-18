import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createUserCourse, listUserCourses } from "../../../lib/courseStore";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const courses = await listUserCourses(userId);
    return NextResponse.json({ courses });
  } catch (err) {
    console.error("Failed to list courses:", err);
    return NextResponse.json({ error: "Failed to load courses." }, { status: 500 });
  }
}

export async function POST(req) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const course = await createUserCourse(userId, body);
    return NextResponse.json({ course }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || "Failed to create course." },
      { status: 400 }
    );
  }
}
