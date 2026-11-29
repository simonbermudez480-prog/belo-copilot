import { speakBuildSolText } from "../../server/copilot-backend.mjs";

export async function POST(request) {
  try {
    const body = await request.json();
    const text = String(body?.text || "").trim();
    if (!text) {
      return Response.json({ error: "Texto vacío." }, { status: 400 });
    }
    const result = await speakBuildSolText({ text });
    return Response.json(result, { status: 200 });
  } catch (err) {
    console.error("voice speak error", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Error generando audio." },
      { status: err?.status || 500 }
    );
  }
}
