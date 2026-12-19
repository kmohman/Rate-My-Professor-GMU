import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pinecone } from "@pinecone-database/pinecone";
import OpenAI from "openai";
import {
  analyzeConversationQuery,
  DEFAULT_STARTER_FOLLOWUPS,
  generateGroundedReply,
  retrieveFromPinecone,
} from "../../../lib/rag";
import { getUserCourse } from "../../../lib/courseStore";
import { answerCourseQuestion, COURSE_NAMESPACE } from "../../../lib/courseRag";

export const runtime = "nodejs";
export const maxDuration = 60;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(body, status = 200) {
  return NextResponse.json(body, { status, headers: corsHeaders });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function POST(req) {
  const { userId } = await auth();
  if (!userId) {
    return jsonResponse({ error: "Unauthorized. Please sign in to continue." }, 401);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const data = Array.isArray(body) ? body : body?.messages;
  if (!Array.isArray(data) || data.length === 0) {
    return jsonResponse({ error: "Messages array is required." }, 400);
  }

  const mode = !Array.isArray(body) && body?.mode === "course" ? "course" : "professor";
  const courseId = !Array.isArray(body) ? String(body?.courseId || "").trim() : "";

  const url = new URL(req.url);
  const streamParam = url.searchParams.get("stream");
  const wantsStructured = Boolean(!Array.isArray(body) && body?.structured);
  const shouldStream =
    !wantsStructured &&
    streamParam !== "false" &&
    (Array.isArray(body) || body?.stream === true);

  const last = data[data.length - 1];
  const rawText = (last?.content ?? "").trim();
  if (!rawText) {
    return jsonResponse({ error: "Empty message." }, 400);
  }

  try {
    const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    let reply;

    if (mode === "course") {
      if (!courseId) {
        return jsonResponse({ error: "Please select a course first." }, 400);
      }

      const course = await getUserCourse(userId, courseId);
      if (!course) {
        return jsonResponse(
          { error: "Course not found or you do not have access to it." },
          404
        );
      }

      const courseIndex = pc.index("rag").namespace(COURSE_NAMESPACE);
      reply = await answerCourseQuestion({
        openai,
        index: courseIndex,
        userId,
        course,
        messages: data,
      });
    } else {
      const profIndex = pc.index("rag").namespace("ns1");
      const analysis = await analyzeConversationQuery(openai, data);

      if (analysis.isGreeting) {
        reply = {
          message:
            "Hello! Ask me about GMU Computer Science professors, compare two professors, or describe your learning preferences for a recommendation.",
          sources: [],
          followUps: DEFAULT_STARTER_FOLLOWUPS,
          insufficientData: false,
        };
      } else {
        const retrieval = await retrieveFromPinecone({
          openai,
          index: profIndex,
          analysis,
        });
        reply = await generateGroundedReply({
          openai,
          messages: data,
          analysis,
          retrieval,
        });
      }
    }

    if (!shouldStream) {
      return jsonResponse(reply);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(reply.message));
        controller.close();
      },
    });

    return new NextResponse(stream, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (err) {
    const status = err?.status || err?.response?.status;

    if (status === 429 || err?.code === "insufficient_quota") {
      return jsonResponse(
        {
          error:
            "The AI service is unavailable because the OpenAI API quota/billing for this key is exhausted. Update billing or use a new API key.",
        },
        429
      );
    }

    console.error("API error:", err);
    return jsonResponse({ error: "Server error while generating response." }, 500);
  }
}
