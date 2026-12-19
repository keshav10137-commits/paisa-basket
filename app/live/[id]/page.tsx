import LivePortal from "../portal";
export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  return <LivePortal sessionId={(await params).id} />;
}
