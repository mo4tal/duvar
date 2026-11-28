// EGO-compliant policy: never force-enable another extension (User Themes).
// Duvar loads its Shell stylesheet directly via St.Theme.load_stylesheet when
// User Themes is disabled, and integrates seamlessly when it is enabled.
export function requestUserTheme() {
    return false;
}

export const missingUserTheme =
    'User Themes etkin değil. Duvar doğrudan Shell stilini uygular; istersen User Themes’i Uzantılar uygulamasından kendin açabilirsin.';
