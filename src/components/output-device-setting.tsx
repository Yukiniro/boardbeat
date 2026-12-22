import { useEffect, useState } from "react";

import { SelectSetting } from "@/components/settings-sheet";
import { boardbeat, type OutputDevice } from "@/lib/boardbeat";
import { t, type Locale } from "@/lib/i18n";

/** Device ids look like `host:device`, so this never names a device. */
const SYSTEM = "system";
const REFRESH_MS = 1000;

export function OutputDeviceSetting({
  locale,
  selected,
  onChange,
  onError,
}: {
  locale: Locale;
  selected: OutputDevice | null;
  onChange: (device: OutputDevice | null) => void;
  onError: (error: string) => void;
}) {
  const [devices, setDevices] = useState<OutputDevice[] | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const refresh = () =>
      boardbeat
        .outputDevices()
        .then(
          (list) => !stopped && setDevices(list),
          (e) => !stopped && onError(String(e)),
        )
        .finally(() => {
          if (!stopped) timer = window.setTimeout(refresh, REFRESH_MS);
        });
    refresh();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [onError]);

  const options = [
    { value: SYSTEM, label: t(locale, "outputDeviceSystem") },
    ...(devices ?? []).map((device) => ({ value: device.id, label: device.name })),
  ];
  if (selected && !devices?.some((device) => device.id === selected.id)) {
    options.push({
      value: selected.id,
      label: devices
        ? t(locale, "outputDeviceMissing").replace("{name}", selected.name)
        : selected.name,
    });
  }

  return (
    <SelectSetting
      label={t(locale, "outputDevice")}
      value={selected?.id ?? SYSTEM}
      options={options}
      onChange={(value) =>
        onChange(
          value === SYSTEM ? null : (devices?.find((device) => device.id === value) ?? selected),
        )
      }
    />
  );
}
