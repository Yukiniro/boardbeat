import { useState } from "react";

import { Button } from "@/components/ui/button";
import { boardbeat, type Status, type UpdateState } from "@/lib/boardbeat";
import { t, type Locale, type MessageId } from "@/lib/i18n";

const failedCopy = {
  check: "updateFailedCheck",
  manifest: "updateFailedManifest",
  download: "updateFailedDownload",
  signature: "updateFailedSignature",
  install: "updateFailedInstall",
  restore: "updateFailedRestore",
  interrupted: "updateFailedInterrupted",
} as const satisfies Record<Extract<UpdateState, { state: "failed" }>["reason"], MessageId>;

export function AboutUpdate({
  locale,
  status,
  onStatus,
  onLater,
  sectionRef,
}: {
  locale: Locale;
  status: Status;
  onStatus: (status: Status) => void;
  onLater: () => void;
  sectionRef?: (node: HTMLDivElement | null) => void;
}) {
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<MessageId | null>(null);
  const { update, version } = status;
  const busy =
    pending ||
    update.state === "checking" ||
    update.state === "downloading" ||
    update.state === "verifying" ||
    update.state === "installing";

  const refresh = async (
    action: () => Promise<void>,
    failure: MessageId = "updateActionFailed",
  ) => {
    setPending(true);
    setActionError(null);
    try {
      await action();
      onStatus(await boardbeat.status());
    } catch {
      setActionError(failure);
    } finally {
      setPending(false);
    }
  };

  const check = () => refresh(() => boardbeat.checkUpdate());
  const openPage = () => refresh(boardbeat.openUpdate, "updatePageFailed");

  return (
    <div
      id="settings-about"
      ref={sectionRef}
      tabIndex={-1}
      className="space-y-3 px-3.5 py-3 outline-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {t(locale, "appVersion").replace("{version}", version)}
          </p>
          <p role="status" className="mt-0.5 text-xs text-muted-foreground">
            {statusLine(locale, update)}
          </p>
        </div>
        {(update.state === "idle" || update.state === "current" || update.state === "checking") && (
          <Button size="sm" variant="outline" disabled={busy} onClick={check}>
            {update.state === "checking" || pending
              ? t(locale, "checkingUpdate")
              : t(locale, "checkUpdate")}
          </Button>
        )}
      </div>

      {update.state === "available" && (
        <div className="space-y-2">
          {update.notes.trim() && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                {t(locale, "updateNotes")}
              </p>
              <p className="mt-1 max-h-28 overflow-y-auto text-xs wrap-anywhere whitespace-pre-wrap">
                {update.notes}
              </p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {update.canInstall ? t(locale, "updateRestartHint") : t(locale, "updateManualOnly")}
          </p>
          <div className="flex flex-wrap gap-2">
            {update.canInstall && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => refresh(() => boardbeat.installUpdate(update.version))}
              >
                {t(locale, "updateAndRestart")}
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={busy} onClick={onLater}>
              {t(locale, "updateLater")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={openPage}>
              {t(locale, update.canInstall ? "viewUpdateNotes" : "openReleasePage")}
            </Button>
          </div>
        </div>
      )}

      {update.state === "downloading" && <DownloadProgress locale={locale} update={update} />}

      {(update.state === "downloading" || update.state === "verifying") && (
        <p className="text-xs text-muted-foreground">{t(locale, "updateKeepGoing")}</p>
      )}
      {update.state === "installing" && (
        <p className="text-xs text-muted-foreground">{t(locale, "updateInstallingHint")}</p>
      )}

      {update.state === "failed" && (
        <div className="space-y-2">
          <p className="text-xs">{t(locale, "updateStillOn").replace("{version}", version)}</p>
          <div className="flex flex-wrap gap-2">
            {update.reason !== "restore" && (
              <Button size="sm" disabled={busy} onClick={check}>
                {t(locale, "updateRetry")}
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={busy} onClick={openPage}>
              {t(locale, "openReleasePage")}
            </Button>
          </div>
        </div>
      )}

      {actionError && (
        <p role="alert" className="text-xs text-destructive">
          {t(locale, actionError)}
        </p>
      )}
    </div>
  );
}

function statusLine(locale: Locale, update: UpdateState) {
  switch (update.state) {
    case "idle":
      return t(locale, "checkUpdate");
    case "checking":
      return t(locale, "checkingUpdate");
    case "current":
      return t(locale, "upToDate");
    case "available":
      return t(locale, "updateAvailable").replace("{version}", update.version);
    case "downloading":
      return t(locale, "downloadingUpdate");
    case "verifying":
      return t(locale, "verifyingUpdate");
    case "installing":
      return t(locale, "installingUpdate");
    case "failed":
      return t(locale, failedCopy[update.reason]);
  }
}

function DownloadProgress({
  locale,
  update,
}: {
  locale: Locale;
  update: Extract<UpdateState, { state: "downloading" }>;
}) {
  const known = update.total !== null && update.total > 0;
  const percent = known
    ? Math.min(100, Math.round((update.downloaded / update.total!) * 100))
    : null;
  const label = known
    ? t(locale, "updatePercent").replace("{percent}", String(percent))
    : t(locale, "updateBytes").replace("{size}", formatBytes(update.downloaded));
  return (
    <div className="space-y-1.5">
      <div
        role="progressbar"
        aria-label={t(locale, "downloadingUpdate")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={label}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={
            known
              ? "h-full rounded-full bg-primary"
              : "h-full w-1/3 animate-pulse rounded-full bg-primary"
          }
          style={known ? { width: `${percent}%` } : undefined}
        />
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">{label}</p>
    </div>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
