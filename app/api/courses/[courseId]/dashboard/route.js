import crypto from "crypto";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { mutateCourseDashboard } from "../../../../../lib/courseStore";

export const runtime = "nodejs";
export const maxDuration = 60;

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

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

  const action = String(body?.action || "");

  try {
    const updatedCourse = await mutateCourseDashboard(userId, courseId, (dashboard) => {
      const next = {
        ...dashboard,
        items: [...(dashboard.items || [])],
        gradingWeights: [...(dashboard.gradingWeights || [])],
        extractedCourseInfo: { ...(dashboard.extractedCourseInfo || {}) },
      };

      if (action === "toggleItem") {
        const itemId = String(body?.itemId || "");
        next.items = next.items.map((it) =>
          it.id === itemId
            ? { ...it, completed: Boolean(body?.completed), userModified: true }
            : it
        );
        return next;
      }

      if (action === "upsertItem") {
        const input = body?.item || {};
        const title = String(input.title || "").trim();
        if (!title) throw new Error("Item title is required.");

        const rawDate = String(input.dueDate || "").trim();
        const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
        const dateStatus = validDate
          ? "confirmed"
          : input.dateStatus === "needs_confirmation"
          ? "needs_confirmation"
          : "not_specified";
        const dueDateDisplay = validDate
          ? validDate
          : dateStatus === "needs_confirmation"
          ? "Needs confirmation"
          : "Not specified";

        const weight =
          input.weightPercent !== "" &&
          input.weightPercent !== null &&
          input.weightPercent !== undefined &&
          !Number.isNaN(Number(input.weightPercent))
            ? Number(input.weightPercent)
            : null;

        const existingIdx = input.id
          ? next.items.findIndex((it) => it.id === input.id)
          : -1;

        const record = {
          ...(existingIdx >= 0 ? next.items[existingIdx] : {}),
          id: existingIdx >= 0 ? next.items[existingIdx].id : makeId("itm"),
          title: title.slice(0, 140),
          category: ["assignment", "quiz", "project", "exam"].includes(input.category)
            ? input.category
            : "assignment",
          dueDate: validDate,
          dateStatus,
          dueDateDisplay,
          time: String(input.time || "").trim().slice(0, 40),
          weightPercent: weight,
          topics: Array.isArray(input.topics)
            ? input.topics.map((t) => String(t).trim()).filter(Boolean)
            : String(input.topicsText || "")
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean),
          notes: String(input.notes || "").trim().slice(0, 240),
          completed: Boolean(
            input.completed ?? (existingIdx >= 0 ? next.items[existingIdx].completed : false)
          ),
          sourceDocumentId:
            existingIdx >= 0 ? next.items[existingIdx].sourceDocumentId || "" : "",
          sourceFilename:
            existingIdx >= 0 ? next.items[existingIdx].sourceFilename || "Manual" : "Manual",
          pageNumber: existingIdx >= 0 ? next.items[existingIdx].pageNumber ?? null : null,
          userModified: true,
          userCreated: existingIdx === -1 ? true : Boolean(next.items[existingIdx].userCreated),
        };

        if (existingIdx >= 0) {
          next.items[existingIdx] = record;
        } else {
          next.items.push(record);
        }

        next.items.sort((a, b) => {
          if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
          if (a.dueDate) return -1;
          if (b.dueDate) return 1;
          return a.title.localeCompare(b.title);
        });
        return next;
      }

      if (action === "deleteItem") {
        const itemId = String(body?.itemId || "");
        next.items = next.items.filter((it) => it.id !== itemId);
        return next;
      }

      if (action === "updateGradeScores") {
        const scores = body?.scores || {};
        next.gradingWeights = next.gradingWeights.map((g) =>
          Object.prototype.hasOwnProperty.call(scores, g.id)
            ? { ...g, scoreEntered: scores[g.id] === "" ? "" : String(scores[g.id]) }
            : g
        );
        return next;
      }

      if (action === "upsertGrade") {
        const input = body?.grade || {};
        const category = String(input.category || "").trim();
        if (!category) throw new Error("Grading category is required.");
        const weight =
          input.weightPercent !== "" &&
          input.weightPercent !== null &&
          input.weightPercent !== undefined &&
          !Number.isNaN(Number(input.weightPercent))
            ? Number(input.weightPercent)
            : null;

        const existingIdx = input.id
          ? next.gradingWeights.findIndex((g) => g.id === input.id)
          : -1;

        const entry = {
          ...(existingIdx >= 0 ? next.gradingWeights[existingIdx] : {}),
          id: existingIdx >= 0 ? next.gradingWeights[existingIdx].id : makeId("grd"),
          category: category.slice(0, 80),
          weightPercent: weight,
          scoreEntered:
            input.scoreEntered !== undefined
              ? String(input.scoreEntered)
              : existingIdx >= 0
              ? next.gradingWeights[existingIdx].scoreEntered ?? ""
              : "",
          sourceDocumentId:
            existingIdx >= 0 ? next.gradingWeights[existingIdx].sourceDocumentId || "" : "",
          sourceFilename:
            existingIdx >= 0
              ? next.gradingWeights[existingIdx].sourceFilename || "Manual"
              : "Manual",
          pageNumber: existingIdx >= 0 ? next.gradingWeights[existingIdx].pageNumber ?? null : null,
          userModified: true,
          userCreated:
            existingIdx === -1 ? true : Boolean(next.gradingWeights[existingIdx].userCreated),
        };

        if (existingIdx >= 0) {
          next.gradingWeights[existingIdx] = entry;
        } else {
          next.gradingWeights.push(entry);
        }
        return next;
      }

      if (action === "deleteGrade") {
        const gradeId = String(body?.gradeId || "");
        next.gradingWeights = next.gradingWeights.filter((g) => g.id !== gradeId);
        return next;
      }

      if (action === "updatePolicies") {
        const policies = body?.policies || {};
        for (const key of ["officeHours", "attendancePolicy", "latePolicy"]) {
          if (typeof policies[key] === "string") {
            next.extractedCourseInfo[key] = {
              ...(next.extractedCourseInfo[key] || {}),
              value: policies[key].trim() || "Not specified",
              userModified: true,
            };
          }
        }
        return next;
      }

      throw new Error("Unsupported dashboard action.");
    });

    if (!updatedCourse) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    return NextResponse.json({ course: updatedCourse });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || "Failed to update dashboard." },
      { status: 400 }
    );
  }
}
