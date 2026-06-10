/**
 * Returns the date in YYYY-MM-DD format using the local timezone.
 * `toISOString()` returns the UTC date, which is off by one for users
 * west of UTC in the evening (and east of UTC in the morning), so all
 * "today" comparisons in the plugin go through this helper instead.
 */
export function localDateString(date: Date = new Date()): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}
