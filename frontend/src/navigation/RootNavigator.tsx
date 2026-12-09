import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { useSplashReveal } from "@/components/app/SplashRevealContext";
import { Button } from "@/components/ui";
import { fontFamilies, spacing } from "@/constants";
import { useSignOut } from "@/features/auth/hooks/useSignOut";
import { useCategoriesRealtimeSync } from "@/features/categories/hooks/useCategoriesRealtimeSync";
import { useCurrentUserProfileQuery } from "@/features/profile/hooks/useCurrentUserProfileQuery";
import { useNotificationsRealtimeSync } from "@/features/notifications/hooks/useNotificationsRealtimeSync";
import { useTransactionsRealtimeSync } from "@/features/transactions/hooks/useTransactionsRealtimeSync";
import AuthScreen from "@/screens/auth/AuthScreen";
import ProfileSetupScreen from "@/screens/onboarding/ProfileSetupScreen";
import RegionPickerScreen, { REGION_PICKER_TITLES } from "@/screens/region/RegionPickerScreen";
import { useAuthSessionStore } from "@/stores/authSessionStore";
import { useCurrentUserStore } from "@/stores/currentUserStore";
import { useGoogleAuthGate } from "@/stores/googleAuthGate";
import { useSignInHintStore } from "@/stores/signInHintStore";

import MainStackNavigator from "./MainStackNavigator";
import type { RootStackParamList } from "./types";
import {
  resolveRootAppRoute,
  type ProfileKnowledge,
  type SignInKnowledge,
} from "./resolveRootAppRoute";
import { stackScreenOptions } from "./stackScreenOptions";
import { createThemedStyles, useTheme } from "@/theme";

const Stack = createNativeStackNavigator<RootStackParamList>();

const rootStackScreenOptions = {
  headerShown: false,
  animation: "fade" as const,
};

function hasEstablishedUsername(
  profile: { username?: string | null } | null | undefined,
): boolean {
  return Boolean(profile?.username?.trim());
}

/** Shown while the profile check runs: neutral, so a signed-in user never sees the sign-in screen. */
function BootstrapLoader() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.loader} accessibilityLabel="Loading">
      <ActivityIndicator color={colors.inkFaint} />
    </View>
  );
}

/**
 * A user who just signed in on a server that does not say whether they are onboarded, and whose
 * first profile request failed: nothing is known, so ask them to retry instead of guessing.
 */
function BootstrapRetry() {
  const styles = useStyles();
  const profileUserId = useAuthSessionStore((s) => s.userId);
  const meQuery = useCurrentUserProfileQuery(profileUserId);
  const { signOut, loading: signingOut } = useSignOut();
  return (
    <View style={styles.loader}>
      <View style={styles.retryBody}>
        <Text accessibilityRole="header" style={styles.retryTitle}>
          We couldn&apos;t load your account
        </Text>
        <Text style={styles.retryText}>
          Check your connection and try again.
        </Text>
        <Button
          title="Try again"
          busyLabel="Loading"
          loading={meQuery.isFetching}
          disabled={meQuery.isFetching || signingOut}
          onPress={() => void meQuery.refetch()}
        />
        <Button
          title="Sign out"
          variant="ghost"
          loading={signingOut}
          disabled={signingOut}
          onPress={() => void signOut()}
        />
      </View>
    </View>
  );
}

/** What the sign-in that started this run said about the user, if it is about this user. */
function useSignInKnowledge(userId: string | undefined): SignInKnowledge {
  const hint = useSignInHintStore((s) => s.hint);
  if (!hint || hint.userId !== userId) {
    return "none";
  }
  if (hint.onboarded === null) {
    return "unknown";
  }
  return hint.onboarded ? "onboarded" : "not-onboarded";
}

export default function RootNavigator() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { setContentReady, markShellReady } = useSplashReveal();
  const profileUserId = useAuthSessionStore((s) => s.userId);
  const signedIn = profileUserId !== undefined;

  const googleAuthPending = useGoogleAuthGate((s) => s.isPending);

  useCategoriesRealtimeSync(profileUserId ?? null);
  useTransactionsRealtimeSync(profileUserId ?? null);
  useNotificationsRealtimeSync(profileUserId ?? null);
  const cachedProfile = useCurrentUserStore((s) => s.profile);
  const meQuery = useCurrentUserProfileQuery(
    googleAuthPending ? undefined : profileUserId,
  );

  // A profile left on disk by another account must never decide this user's route.
  const ownCachedProfile =
    cachedProfile && cachedProfile.id === profileUserId ? cachedProfile : null;
  const resolvedProfile = meQuery.data ?? ownCachedProfile;
  const profile: ProfileKnowledge = !resolvedProfile
    ? "unknown"
    : hasEstablishedUsername(resolvedProfile)
      ? "has-username"
      : "no-username";
  const me = meQuery.isError ? "failed" : meQuery.isFetched ? "success" : "pending";
  const signIn = useSignInKnowledge(profileUserId);

  // The hint only covers the gap until a real answer from /me arrives.
  const meAnswered = Boolean(meQuery.data) && !meQuery.isPlaceholderData;
  const clearSignInHint = useSignInHintStore((s) => s.clearHint);
  useEffect(() => {
    if (meAnswered) {
      clearSignInHint();
    }
  }, [meAnswered, clearSignInHint]);

  const route = useMemo(
    () =>
      googleAuthPending
        ? "auth"
        : resolveRootAppRoute({ signedIn, profile, me, signIn }),
    [googleAuthPending, me, profile, signIn, signedIn],
  );

  useEffect(() => {
    setContentReady(route !== "bootstrapping");
  }, [route, setContentReady]);

  // Auth / onboarding screens have no shell to wait for; the main tabs mark it themselves.
  useEffect(() => {
    if (route !== "bootstrapping" && route !== "main") {
      markShellReady();
    }
  }, [route, markShellReady]);

  return (
    <View style={styles.root}>
      <Stack.Navigator screenOptions={rootStackScreenOptions}>
        {route === "bootstrapping" ? (
          <Stack.Screen name="Bootstrapping" component={BootstrapLoader} />
        ) : route === "retry" ? (
          <Stack.Screen name="BootstrapRetry" component={BootstrapRetry} />
        ) : route === "auth" ? (
          <Stack.Screen name="Auth" component={AuthScreen} />
        ) : route === "setup" ? (
          <>
            <Stack.Screen
              name="ProfileSetup"
              component={ProfileSetupScreen}
              options={{ gestureEnabled: false }}
            />
            {/* The Country / Currency / Time zone pages: pushed over the form with the app's
                standard slide and header (the root's fade is for switching between roots). */}
            <Stack.Screen
              name="RegionPicker"
              component={RegionPickerScreen}
              options={({ route: pickerRoute }) => ({
                ...stackScreenOptions,
                animation: "default",
                title: REGION_PICKER_TITLES[pickerRoute.params.kind],
                contentStyle: { backgroundColor: colors.paper },
              })}
            />
          </>
        ) : (
          <Stack.Screen name="Main" component={MainStackNavigator} />
        )}
      </Stack.Navigator>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  root: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  loader: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.paper,
  },
  retryBody: {
    alignSelf: "stretch",
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  retryTitle: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 20,
    lineHeight: 26,
    color: colors.ink,
    textAlign: "center",
  },
  retryText: {
    fontFamily: fontFamilies.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.inkSoft,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
}));
