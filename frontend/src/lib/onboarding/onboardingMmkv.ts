import { createMMKV } from "react-native-mmkv";

/**
 * The device-level onboarding store (`dime-onboarding`): tour progress, checklist, goal,
 * permission prompts and celebrations. One instance shared by those modules; the id, and so the
 * data already on devices, is unchanged. Keys are namespaced per module and, where needed, per user.
 */
export const onboardingMmkv = createMMKV({ id: "dime-onboarding" });
