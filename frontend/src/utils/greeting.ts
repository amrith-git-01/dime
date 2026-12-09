/** "Good morning" / "Good afternoon" / "Good evening" for an hour of the day (0-23). */
export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour <= 11) return "Good morning";
  if (hour >= 12 && hour <= 17) return "Good afternoon";
  return "Good evening";
}

/** The greeting for the device's local time now. */
export function currentGreeting(now: Date = new Date()): string {
  return greetingForHour(now.getHours());
}
