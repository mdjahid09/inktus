import { Suspense } from "react";
import { TokenView } from "@/components/TokenView";

export default async function TokenPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <Suspense fallback={<div className="card h-96 animate-pulse" />}>
      <TokenView address={address} />
    </Suspense>
  );
}
