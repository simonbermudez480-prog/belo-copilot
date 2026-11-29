import { getCapabilitiesPayload } from "../server/copilot-backend.mjs";

export async function GET() {
  try {
    return Response.json(getCapabilitiesPayload(), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("capabilities error", err);
    return Response.json({ backend: false, assistantReady: false, voiceReady: false }, { status: 200 });
  }
}
