import { Pencil } from "lucide-react-native";
import { Pressable } from "react-native";

import { radius } from "@/constants";
import { useTheme } from "@/theme";

export type ReminderEditHeaderButtonProps = {
  onPress: () => void;
};

/** The pencil at the right of the reminder detail's top bar: opens the editor. */
export function ReminderEditHeaderButton({ onPress }: ReminderEditHeaderButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Edit reminder"
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: 44,
          height: 44,
          borderRadius: radius.full,
          alignItems: "center",
          justifyContent: "center",
        },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Pencil size={20} color={colors.ink} strokeWidth={1.75} />
    </Pressable>
  );
}
