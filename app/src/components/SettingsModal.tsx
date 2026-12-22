import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "./common";
import { PixelIcon } from "./PixelIcons";
import { getAudioSettings, setAudioSettings, sfx, subscribeAudioSettings } from "../sfx";

export function SettingsModal({
  open,
  onClose,
  showHaptics = false,
  onOpenMore,
}: {
  open: boolean;
  onClose: () => void;
  showHaptics?: boolean;
  onOpenMore?: () => void;
}) {
  const { t } = useTranslation("common");
  const settings = useSyncExternalStore(subscribeAudioSettings, getAudioSettings);

  const sfxPct = Math.round(settings.sfxVolume * 100);
  const musicPct = Math.round(settings.musicVolume * 100);

  return (
    <Modal open={open} title={t("settings.title")} onClose={onClose}>
      <div className="stack">
        {/* Master-Ton An / Stumm */}
        <div className="settings-row">
          <div className="row" style={{ gap: 8 }}>
            <PixelIcon name={settings.muted ? "soundOff" : "soundOn"} size={18} />
            <strong className="small">{t("settings.sound")}</strong>
          </div>
          <button
            type="button"
            className={`btn small ${settings.muted ? "ghost" : "primary"}`}
            onClick={() => {
              const nextMuted = !settings.muted;
              setAudioSettings({ muted: nextMuted });
              if (!nextMuted) sfx.tap();
            }}
          >
            {settings.muted ? t("settings.soundOff") : t("settings.soundOn")}
          </button>
        </div>

        {/* Effekte-Lautstaerke */}
        <div className={`settings-slider-block ${settings.muted ? "dim" : ""}`}>
          <div className="row between">
            <label htmlFor="bdl-sfx-vol" className="small">
              {t("settings.sfxVolume")}
            </label>
            <div className="row" style={{ gap: 8 }}>
              <span className="pixel-font xs muted">{sfxPct}%</span>
              <button
                type="button"
                className="btn ghost small"
                disabled={settings.muted || sfxPct === 0}
                onClick={() => sfx.coin()}
              >
                {t("settings.testSound")}
              </button>
            </div>
          </div>
          <input
            id="bdl-sfx-vol"
            type="range"
            className="settings-range"
            min={0}
            max={100}
            step={5}
            value={sfxPct}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setAudioSettings({ sfxVolume: v, muted: v > 0 ? false : settings.muted });
            }}
            onPointerUp={() => {
              if (!settings.muted && settings.sfxVolume > 0) sfx.tap();
            }}
          />
        </div>

        {/* Musik-Lautstaerke */}
        <div className={`settings-slider-block ${settings.muted ? "dim" : ""}`}>
          <div className="row between">
            <label htmlFor="bdl-music-vol" className="small">
              {t("settings.musicVolume")}
            </label>
            <span className="pixel-font xs muted">{musicPct}%</span>
          </div>
          <input
            id="bdl-music-vol"
            type="range"
            className="settings-range"
            min={0}
            max={100}
            step={5}
            value={musicPct}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setAudioSettings({ musicVolume: v, muted: v > 0 ? false : settings.muted });
            }}
          />
        </div>

        {/* Vibration (Haptik) auf dem Handy */}
        {showHaptics && (
          <div className="settings-row">
            <strong className="small">{t("settings.haptics")}</strong>
            <button
              type="button"
              className={`btn small ${settings.haptics ? "primary" : "ghost"}`}
              onClick={() => {
                const next = !settings.haptics;
                setAudioSettings({ haptics: next });
                sfx.tap();
                if (next) {
                  try {
                    navigator.vibrate?.(16);
                  } catch {
                    /* nicht unterstuetzt */
                  }
                }
              }}
            >
              {settings.haptics ? t("settings.hapticsOn") : t("settings.hapticsOff")}
            </button>
          </div>
        )}

        {onOpenMore && (
          <button
            type="button"
            className="btn secondary full small"
            onClick={() => {
              sfx.tap();
              onOpenMore();
            }}
          >
            <PixelIcon name="gear" size={14} /> {t("settings.moreDevice")}
          </button>
        )}

        <button
          type="button"
          className="btn primary full"
          onClick={() => {
            sfx.tap();
            onClose();
          }}
        >
          {t("settings.done")}
        </button>
      </div>
    </Modal>
  );
}
