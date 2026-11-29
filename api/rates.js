import { fetchLiveBeloRates } from "../server/copilot-backend.mjs";

export async function GET() {
  try {
    const rates = await fetchLiveBeloRates();
    return Response.json(rates, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("rates error", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Error de cotizaciones" },
      { status: 502 }
    );
  }
}
