import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card mx-auto my-16 max-w-lg space-y-4 p-8 text-center">
      <div className="font-mono text-4xl font-extrabold text-ink-500 dark:text-ink-400">404</div>
      <h2 className="text-xl font-bold text-fg">Page not found</h2>
      <p className="text-sm text-fg-muted">The page or token you are looking for does not exist on Inktus.</p>
      <div className="pt-2">
        <Link href="/" className="btn-primary">
          Back to explore
        </Link>
      </div>
    </div>
  );
}
