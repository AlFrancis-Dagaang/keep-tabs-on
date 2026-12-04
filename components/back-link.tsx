import Link from "next/link";

/** The "← List" link at the top of a detail page; 44px tall so it is easy to tap. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">← {children}</Link>
  );
}
