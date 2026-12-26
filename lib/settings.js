import fs from "fs";

const SETTINGS_FILE_PATH = "./lib/settings.json";

export const DEFAULT_SETTINGS = Object.freeze({
  public: false,
  autoread: true,
});

const normalizeSettings = (parsed = {}) => ({
  public:
    typeof parsed.public === "boolean" ? parsed.public : DEFAULT_SETTINGS.public,
  autoread:
    typeof parsed.autoread === "boolean"
      ? parsed.autoread
      : DEFAULT_SETTINGS.autoread,
});

export const loadSettings = () => {
  if (!fs.existsSync(SETTINGS_FILE_PATH)) {
    const initial = { ...DEFAULT_SETTINGS };
    saveSettings(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE_PATH, "utf8"));
    return normalizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
};

export const saveSettings = (next) => {
  const normalized = normalizeSettings(next);
  fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(normalized, null, 2));
  return normalized;
};

export const updateSettings = (patch = {}) => {
  const current = loadSettings();
  return saveSettings({ ...current, ...patch });
};
