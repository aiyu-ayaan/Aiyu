// A preset with an `addedAt` date (src/lib/themePresets.js) shows a "New" badge in the admin for this long.
const NEW_THEME_DAYS = 60;

export const isNewTheme = (theme, now = Date.now()) => {
    const added = Date.parse(theme?.addedAt ?? '');
    return Number.isFinite(added) && now - added < NEW_THEME_DAYS * 86400000;
};
