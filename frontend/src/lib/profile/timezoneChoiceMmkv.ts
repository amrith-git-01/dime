import { createMMKV } from "react-native-mmkv";

const timezoneChoiceMmkv = createMMKV({ id: "timezone-choice" });

const keyFor = (userId: string) => `dime:timezone-manual:${userId}`;

/** True when this user picked a time zone that is not the device's (profile setup, Settings -> Account). */
export function isTimezoneChosenManually(userId: string): boolean {
  return timezoneChoiceMmkv.getBoolean(keyFor(userId)) === true;
}

export function setTimezoneChosenManually(userId: string, manual: boolean): void {
  if (manual) {
    timezoneChoiceMmkv.set(keyFor(userId), true);
  } else {
    timezoneChoiceMmkv.remove(keyFor(userId));
  }
}
