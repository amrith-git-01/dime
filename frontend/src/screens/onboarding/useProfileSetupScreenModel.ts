import { useFocusEffect } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { BackHandler } from "react-native";

import { upsertBudget } from "@/features/budgets/api/budgetsApi";
import { invalidateBudgetAlertQueries } from "@/features/budgets/cache/invalidateBudgetQueries";
import { budgetQueryKeys } from "@/features/budgets/queryKeys";
import type { OnboardingGoal } from "@/features/onboarding/types";
import {
  resolveGoalSubmission,
  sanitizeBudgetInput,
} from "@/features/onboarding/utils/goalInput";
import { useConfirmSignOut } from "@/features/auth/hooks/useConfirmSignOut";
import { uploadProfileAvatarFromUrl } from "@/features/profile/api/avatarApi";
import { useSaveProfileMutation } from "@/features/profile/hooks/useSaveProfileMutation";
import { classifyProfileSaveError } from "@/features/profile/utils/profileSaveError";
import { useToast } from "@/features/toast/useToast";
import { useProfileSetup } from "@/hooks/useProfileSetup";
import { clearStoredGoal, setStoredGoal } from "@/lib/onboarding/goalStorage";
import { reportError } from "@/lib/reportError";
import { useSessionUserId } from "@/hooks/useSessionUserId";

/** `profile`: avatar and username. `goal`: "What do you want from Dime?" (saved together with the profile). */
export type ProfileSetupStep = "profile" | "goal";

export function useProfileSetupScreenModel() {
  const { avatarUrl, refreshAvatarSeed, username, setUsername, validation } =
    useProfileSetup();
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  /** A problem that is not about the username (shown on the goal step, where the save is made). */
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The server refused the username: shown on the username field, on the step that has it. */
  const [usernameError, setUsernameError] = useState<string | null>(null);

  const [step, setStep] = useState<ProfileSetupStep>("profile");
  const [goal, setGoal] = useState<OnboardingGoal | null>(null);
  const [budgetText, setBudgetText] = useState("");
  const queryClient = useQueryClient();
  const { userId } = useSessionUserId();
  const { showToast } = useToast();

  const saveProfileMutation = useSaveProfileMutation();
  const { confirmSignOut, signOutLoading, signOutConfirmModalProps } =
    useConfirmSignOut();

  /** A save is running: a second tap must not start another one. */
  const savingRef = useRef(false);
  /** The avatar already uploaded for this picked image, so a retry does not upload it again. */
  const uploadedAvatarRef = useRef<{ source: string; url: string } | null>(
    null,
  );

  const saving = saveProfileMutation.isPending || uploadingAvatar;
  const busy = saving || signOutLoading;

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          // While saving or signing out Back does nothing: it would start a sign-out mid-save.
          if (busy) {
            return true;
          }
          if (step === "goal") {
            setStep("profile");
          } else {
            confirmSignOut();
          }
          return true;
        },
      );
      return () => subscription.remove();
    }, [busy, confirmSignOut, step]),
  );

  const handleUsernameChange = useCallback(
    (text: string) => {
      setUsername(text);
      setUsernameError(null);
      setSaveError(null);
    },
    [setUsername],
  );

  // Saving the profile is what moves the app on to Home, so the goal (and its budget) are saved first.
  const handleFinish = useCallback(
    async (skip: boolean) => {
      if (savingRef.current) {
        return;
      }
      savingRef.current = true;
      setSaveError(null);
      setUsernameError(null);
      setUploadingAvatar(true);
      let budgetSaveFailed = false;
      try {
        // Once per picked image: a retry after a failed save reuses the stored copy.
        let uploadedAvatarUrl: string;
        if (uploadedAvatarRef.current?.source === avatarUrl) {
          uploadedAvatarUrl = uploadedAvatarRef.current.url;
        } else {
          uploadedAvatarUrl = (await uploadProfileAvatarFromUrl(avatarUrl))
            .avatar_url;
          uploadedAvatarRef.current = {
            source: avatarUrl,
            url: uploadedAvatarUrl,
          };
        }

        const { stored, budgetAmount } = resolveGoalSubmission(
          goal,
          budgetText,
          skip,
        );
        if (userId) {
          if (stored) {
            setStoredGoal(userId, stored);
          } else if (skip) {
            // Skip after a failed Continue must not keep the goal that attempt stored.
            clearStoredGoal(userId);
          }
        }
        if (budgetAmount) {
          // Straight to the API (not the mutation hook, which would ask for notifications mid-setup).
          // A failure is not fatal: the amount stays stored and the budget screens offer it.
          try {
            await upsertBudget({ monthlyAmount: budgetAmount });
            void queryClient.invalidateQueries({
              queryKey: budgetQueryKeys.all,
            });
            invalidateBudgetAlertQueries(queryClient);
          } catch (budgetError) {
            budgetSaveFailed = true;
            reportError(budgetError, "profile setup budget save failed");
          }
        }
        await saveProfileMutation.mutateAsync({
          username: username.trim(),
          currency: "INR",
          avatarUrl: uploadedAvatarUrl,
        });
        if (budgetSaveFailed) {
          showToast({
            variant: "warning",
            message:
              "We couldn't save your budget yet. You can set it from the Budgets tab.",
          });
        }
      } catch (error) {
        const failure = classifyProfileSaveError(error);
        if (failure.field === "username") {
          // The message belongs to the username field, which is on the first step.
          setUsernameError(failure.message);
          setStep("profile");
        } else {
          setSaveError(failure.message);
        }
      } finally {
        savingRef.current = false;
        setUploadingAvatar(false);
      }
    },
    [
      avatarUrl,
      budgetText,
      goal,
      queryClient,
      saveProfileMutation,
      showToast,
      userId,
      username,
    ],
  );

  const handleGoalChange = useCallback((next: OnboardingGoal) => {
    setGoal(next);
    setSaveError(null);
  }, []);

  return {
    step,
    goal,
    budgetText,
    avatarUrl,
    username,
    validation,
    /** Shown on the username field. */
    usernameError,
    /** Shown on the goal step. */
    fieldError: saveError,
    disabled: busy,
    continueLoading: saving,
    continueDisabled: busy || !validation.isValid,
    onGoalChange: handleGoalChange,
    onBudgetTextChange: (text: string) =>
      setBudgetText(sanitizeBudgetInput(text)),
    onProfileContinue: () => setStep("goal"),
    onGoalBack: () => setStep("profile"),
    onGoalContinue: () => void handleFinish(false),
    onGoalSkip: () => void handleFinish(true),
    signOutLoading,
    signOutDisabled: saving,
    signOutConfirmModalProps,
    onUsernameChange: handleUsernameChange,
    onRefreshRandom: refreshAvatarSeed,
    onSignOut: confirmSignOut,
  };
}
