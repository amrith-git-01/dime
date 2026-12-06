import { Image } from "expo-image";
import { memo, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { fontFamilies } from "@/constants/fonts";
import {
  AVATAR_INITIALS_COLOR,
  avatarColorFor,
  avatarInitials,
} from "@/lib/avatar/avatarFallback";

export type AvatarImageProps = {
  /** The picture, or null / empty for none: the initials show instead (also when it fails to load). */
  uri: string | null | undefined;
  /** Whose avatar it is: gives the initials and their colour. */
  name: string;
  size: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * A round avatar: the initials on a colour sit underneath and the picture is drawn over them, so
 * a missing, slow or broken picture never leaves an empty circle.
 */
export const AvatarImage = memo(function AvatarImage({
  uri,
  name,
  size,
  accessibilityLabel = "Profile photo",
  style,
}: AvatarImageProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const picture = uri?.trim() ? uri.trim() : null;
  const showPicture = picture !== null && failedUri !== picture;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: avatarColorFor(name),
        },
        style,
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.initials, { fontSize: Math.round(size * 0.4) }]}
      >
        {avatarInitials(name)}
      </Text>
      {showPicture ? (
        <Image
          source={{ uri: picture }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          onError={() => setFailedUri(picture)}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  circle: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    fontFamily: fontFamilies.semiBold,
    color: AVATAR_INITIALS_COLOR,
  },
});
