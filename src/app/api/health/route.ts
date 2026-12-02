export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    { status: "ok", service: "frontier-ai-app-factory" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
