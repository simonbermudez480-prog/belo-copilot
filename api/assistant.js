import { runWebAssistantTurn } from "../server/copilot-backend.mjs";

export async function POST(request) {
  try {
    const body = await request.json();
    const message = String(body?.message || "").trim();
    if (!message || message.length > 800) {
      return Response.json({ error: "Mensaje vacío o demasiado largo." }, { status: 400 });
    }
    const resTurn = await runWebAssistantTurn({
      message,
      history: Array.isArray(body?.history) ? body.history : [],
      snapshot: body?.snapshot || {},
      isVoice: Boolean(body?.isVoice),
    });
    if (!resTurn) {
      return Response.json({ ok: false, fallbackOffline: true }, { status: 503 });
    }
    return Response.json({ ok: true, ...resTurn }, { status: 200 });
  } catch (err) {
    console.error("assistant error", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Error de asistente." },
      { status: 400 }
    );
  }
}
