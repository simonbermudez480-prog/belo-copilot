import { transcribeBuildSolAudio } from "../../server/copilot-backend.mjs";

export async function POST(request) {
  try {
    const body = await request.json();
    const audioBase64 = String(body?.audioBase64 || "").trim();
    if (!audioBase64 || audioBase64.length > 4_400_000) {
      return Response.json({ error: "Audio vacío o supera el máximo permitido." }, { status: 400 });
    }
    const result = await transcribeBuildSolAudio({
      audioBase64,
      mimeType: body?.mimeType,
    });
    return Response.json(result, { status: 200 });
  } catch (err) {
    console.error("voice transcribe error", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Error de transcripción." },
      { status: err?.status || 500 }
    );
  }
}
