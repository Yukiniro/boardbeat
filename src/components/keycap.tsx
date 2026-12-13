import { cn } from "@/lib/utils";

type KeycapProps = {
  label: string;
  hint: string;
  wide?: boolean;
  onPress: () => void;
};

export function Keycap({ label, hint, wide, onPress }: KeycapProps) {
  return (
    <button
      type="button"
      onClick={onPress}
      className={cn(
        "group relative flex h-16 flex-col items-start justify-between rounded-lg border border-b-4 border-border bg-card px-3 py-2 text-left",
        "shadow-[0_1px_0_0_var(--border)] transition-[transform,border-width,box-shadow] duration-75",
        "hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        "active:translate-y-[3px] active:border-b active:shadow-none",
        wide ? "col-span-2" : "col-span-1",
      )}
    >
      <span className="text-sm font-medium text-foreground">{label}</span>
      <span className="text-[11px] text-muted-foreground">{hint}</span>
    </button>
  );
}
