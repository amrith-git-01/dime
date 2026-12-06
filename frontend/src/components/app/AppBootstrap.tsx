import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { prefetchSiblingTabQueries } from "@/lib/appBootstrap";
import { useAuthSessionStore } from "@/stores/authSessionStore";

import { SplashBrandedShell } from "./SplashBrandedShell";
import { useSplashReveal } from "./SplashRevealContext";

type AppBootstrapProps = {
  fontsReady: boolean;
  children: ReactNode;
};

/**
 * Shows branded splash while fonts load. Native splash stays up until
 * fonts, layout, and auth/profile gate are ready (see App.tsx).
 *
 * Also runs the signed-in user's start-up work (sibling-tab prefetch, device timezone, push token
 * and reminder schedule) once per signed-in user once the first layout is done: at launch with a
 * stored session, and again after a fresh sign-in (a first-time user, or a second account on the
 * same device) without waiting for a restart.
 */
export function AppBootstrap({ fontsReady, children }: AppBootstrapProps) {
  const queryClient = useQueryClient();
  const { layoutReady, setLayoutReady } = useSplashReveal();
  const userId = useAuthSessionStore((s) => s.userId);
  const bootstrappedUserRef = useRef<string | null>(null);

  const onFirstLayout = useCallback(() => {
    setLayoutReady(true);
  }, [setLayoutReady]);

  useEffect(() => {
    if (!userId) {
      // Signed out: the next sign-in (even the same account) starts the work again.
      bootstrappedUserRef.current = null;
      return;
    }
    if (!fontsReady || !layoutReady || bootstrappedUserRef.current === userId) {
      return;
    }
    bootstrappedUserRef.current = userId;
    prefetchSiblingTabQueries(queryClient, userId);
  }, [fontsReady, layoutReady, queryClient, userId]);

  if (!fontsReady) {
    return <SplashBrandedShell />;
  }

  return (
    <View style={styles.root} onLayout={onFirstLayout}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
