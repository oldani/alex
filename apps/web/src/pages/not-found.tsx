import { Link } from "wouter";

export function NotFound({ message }: { message: string }) {
  return (
    <div className="safe-bottom flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-3 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
      <Link href="/" className="text-sm underline underline-offset-4">
        Start a new chat
      </Link>
    </div>
  );
}
