export function GET() {
  return Response.json(
    { release: process.env.NEXT_PUBLIC_CLINIC_RELEASE },
    { headers: { "Cache-Control": "no-store" } },
  )
}
