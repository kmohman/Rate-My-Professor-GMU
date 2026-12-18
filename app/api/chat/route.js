import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pinecone } from "@pinecone-database/pinecone";
import OpenAI from "openai";

const systemPrompt = `
You are a helpful and knowledgeable assistant designed to help George Mason University (GMU) students find professors based on their specific needs...
`; // keep yours as-is

const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";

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

  // Support both web array payload ([{role, content}, ...]) and mobile object payload ({messages, stream})
  const data = Array.isArray(body) ? body : body?.messages;
  if (!Array.isArray(data) || data.length === 0) {
    return jsonResponse({ error: "Messages array is required." }, 400);
  }

  const url = new URL(req.url);
  const streamParam = url.searchParams.get("stream");
  const shouldStream =
    streamParam !== "false" && (Array.isArray(body) || body?.stream !== false);

  const last = data[data.length - 1];
  const rawText = (last?.content ?? "").trim();

  if (!rawText) {
    return jsonResponse({ error: "Empty message." }, 400);
  }

  // Better greeting detection (handles "hello!" "hi there" etc.)
  const isGreeting = /^(hi|hello|hey|greetings)\b/i.test(rawText);
  if (isGreeting) {
    return jsonResponse({
      message:
        "Hello! Please provide more specific details (course, professor name, or what you care about: workload, exams, teaching style).",
    });
  }

  try {
    // Init clients
    const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
    const index = pc.index("rag").namespace("ns1");

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    // IMPORTANT: do NOT lowercase the full query for embeddings; it can hurt meaning/names
    const embeddingResp = await openai.embeddings.create({
      // text-embedding-ada-002 is old; use a newer embeddings model if available in your account
      // model: "text-embedding-3-small",
      model: "text-embedding-ada-002",
      input: rawText,
    });

    const vector = embeddingResp.data?.[0]?.embedding;
    if (!vector) {
      return jsonResponse({ error: "Failed to generate embedding." }, 500);
    }

    const results = await index.query({
      topK: 3,
      includeMetadata: true,
      vector,
    });

    // If Pinecone returns nothing, respond gracefully (don’t stream nothing)
    if (!results?.matches?.length) {
      return jsonResponse({
        message:
          "I couldn’t find matching professors in the dataset. Try a professor name, or add criteria like 'easy exams' / 'clear lectures' for CS 112.",
      });
    }

    let resultString = "\n\nReturned results from vector db:\n";
    results.matches.forEach((match) => {
      resultString += `Professor: ${match.id}\nSubject: ${match.metadata?.subject ?? "N/A"}\nStars: ${match.metadata?.stars ?? "N/A"}\n\n`;
    });

    const lastMessageContent = rawText + resultString;
    const lastDataWithoutLastMessage = data.slice(0, data.length - 1);
    const messages = [
      { role: "system", content: systemPrompt },
      ...lastDataWithoutLastMessage,
      { role: "user", content: lastMessageContent },
    ];

    const completion = await openai.chat.completions.create({
      model: CHAT_MODEL,
      messages,
      stream: shouldStream,
    });

    if (!shouldStream) {
      const message =
        completion.choices?.[0]?.message?.content?.trim() ||
        "Sorry, I couldn't generate a response.";
      return jsonResponse({ message });
    }

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        try {
          for await (const chunk of completion) {
            const content = chunk.choices?.[0]?.delta?.content;
            if (content) controller.enqueue(encoder.encode(content));
          }
        } catch (err) {
          // If something fails mid-stream, still close cleanly
          controller.enqueue(
            encoder.encode("\n\n(Assistant error: response stream interrupted.)")
          );
        } finally {
          controller.close();
        }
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
    // ✅ This is the missing piece: quota + API errors become a real response (no infinite loading)
    const status = err?.status || err?.response?.status;

    // OpenAI quota exceeded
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
