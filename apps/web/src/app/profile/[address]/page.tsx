import { Suspense } from "react";
import { PublicProfileView } from "@/components/PublicProfileView";

export default async function ProfilePage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <Suspense fallback={<div className="card h-96 animate-pulse" />}>
      <PublicProfileView address={address} />
    </Suspense>
  );
}
