export function parseRaceNickname(value) {
    if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
    const nickname = value.trim().normalize('NFC');
    return nickname && nickname.length <= 15 ? nickname : null;
}
